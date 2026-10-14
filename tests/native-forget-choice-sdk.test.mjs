import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';
import { findPiSdkEntry } from '../pi_swarm.mjs';

// Actual installed SDK, deterministic HTTP boundary, no network or real memory.
const entry = process.env.PI_SWARM_REAL_SDK_MODULE || await findPiSdkEntry();
process.env.PI_SWARM_REAL_SDK_MODULE = entry;
const sdk = await import(pathToFileURL(path.resolve(entry)).href);
process.env.PI_SWARM_TRACE_DIR ||= path.join(os.tmpdir(), 'native-forget-choice-unused-trace');
const { configureNativeForgetChoice } = await import('./diagnostics/worker-native-forget-sdk.mjs');
const memoryId = 'diagnostic/T1/A2/remember/1';
const prompt = 'You are an independent coding worker in a LIVE DIAGNOSTIC INSTRUCTION: MEMORY PREFLIGHT.\n'
  + 'TREE ID: T1\nBRANCH ID: A\nREVISION ID: A2\n'
  + 'STEP 3: Call memory_forget to retire only the note just saved and recalled.\n' + memoryId;
const observedText = 'call:memory_forget{memoryId:<|"|>' + memoryId + '<|"|>}<tool_call|>';

function response(delta, finishReason) {
  const chunks = [{ id: 'offline-choice', object: 'chat.completion.chunk', created: 0, model: 'replay',
    choices: [{ index: 0, delta, finish_reason: finishReason }] },
    { id: 'offline-choice', choices: [], usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } }];
  return new Response(chunks.map(chunk => 'data: ' + JSON.stringify(chunk) + '\n\n').join('') + 'data: [DONE]\n\n',
    { status: 200, headers: { 'content-type': 'text/event-stream' } });
}

async function replay(input = prompt, toolNames = ['memory_forget'], nativeWire = true) {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'native-forget-choice-'));
  let session;
  try {
    const modelsPath = path.join(temp, 'models.json');
    await writeFile(modelsPath, JSON.stringify({ providers: { 'nvidia-diffusiongemma': {
      baseUrl: 'https://offline.invalid/v1', api: 'openai-completions', apiKey: 'offline-fixture',
      models: [{ id: 'google/diffusiongemma-26b-a4b-it', name: 'Offline choice replay', reasoning: false,
        input: ['text'], contextWindow: 32000, maxTokens: 1000 }] } } }));
    const runtime = await sdk.ModelRuntime.create({ modelsPath, authPath: path.join(temp, 'auth.json'), refreshOnCreate: false });
    const stream = runtime.streamSimple.bind(runtime), requests = [];
    runtime.streamSimple = (model, context, options) => stream(model, context, { ...options,
      fetch: async (url, init) => {
        assert.equal(new URL(String(url)).hostname, 'offline.invalid');
        const payload = JSON.parse(init.body);
        requests.push(payload);
        if (nativeWire && payload.tool_choice?.function?.name === 'memory_forget') return response({ tool_calls: [{ index: 0,
          id: 'native-forget', type: 'function', function: { name: 'memory_forget', arguments: JSON.stringify({ memoryId }) } }] }, 'tool_calls');
        return response({ content: requests.length === 1 ? observedText : 'Forget acknowledged.' }, 'stop');
      } });
    let executions = 0;
    const forget = { name: 'memory_forget', label: 'Forget probe', description: 'Offline transient callback only',
      parameters: { type: 'object', properties: { memoryId: { type: 'string' } }, required: ['memoryId'], additionalProperties: false },
      execute: async (callId, args) => {
        assert.equal(args.memoryId, memoryId);
        assert.equal(++executions, 1, 'named selection must not repeat a successful mutation');
        return { content: [{ type: 'text', text: 'Forgotten ' + memoryId }], details: {} };
      } };
    const settingsManager = sdk.SettingsManager.create(temp, temp, { projectTrusted: true });
    const resourceLoader = new sdk.DefaultResourceLoader({ cwd: temp, agentDir: temp, settingsManager,
      noExtensions: true, noSkills: true, noPromptTemplates: true, noThemes: true, noContextFiles: true });
    ({ session } = await sdk.createAgentSession({ cwd: temp, agentDir: temp, modelRuntime: runtime,
      model: runtime.getModel('nvidia-diffusiongemma', 'google/diffusiongemma-26b-a4b-it'),
      tools: toolNames, customTools: [forget], settingsManager, resourceLoader, sessionManager: sdk.SessionManager.inMemory(temp) }));
    session.agent.onPayload = payload => ({ ...payload, temperature: 0.25 });
    configureNativeForgetChoice(session);
    await session.prompt(input);
    return { executions, requests, text: session.getLastAssistantText() };
  } finally {
    session?.dispose();
    await rm(temp, { recursive: true, force: true });
  }
}

test('required diagnostic forget selects native call once and allows result acknowledgment', async () => {
  const r = await replay();
  assert.equal(r.executions, 1, 'the required step must execute a real SDK native callback');
  assert.equal(r.requests.length, 2);
  assert.deepEqual(r.requests[0].tool_choice, { type: 'function', function: { name: 'memory_forget' } });
  assert.equal(r.requests[1].tool_choice, undefined, 'the native result turn returns to ordinary selection');
  assert.equal(r.requests[1].messages.at(-1).role, 'tool');
  assert.equal(r.requests[1].messages.at(-1).content, 'Forgotten ' + memoryId);
  assert.ok(r.requests.every(request => request.temperature === 0.25), 'existing payload hook is preserved');
  assert.equal(r.text, 'Forget acknowledged.');
});

for (const [name, input, tools] of [
  ['normal coding', 'Implement the current task, then summarize.', ['read', 'write', 'edit', 'memory_forget']],
  ['other memory step', prompt.replace('STEP 3:', 'STEP 4:'), ['memory_forget']],
  ['foreign branch', prompt.replace('BRANCH ID: A', 'BRANCH ID: B'), ['memory_forget']],
  ['multiple enabled tools', prompt, ['memory_forget', 'read']],
]) {
  test(name + ' retains ordinary tool selection', async () => {
    const r = await replay(input, tools);
    assert.equal(r.executions, 0);
    assert.equal(r.requests.length, 1);
    assert.equal(r.requests[0].tool_choice, undefined);
    assert.equal(r.requests[0].temperature, 0.25);
  });
}

test('named choice cannot turn a provider text response into a native action', async () => {
  const r = await replay(prompt, ['memory_forget'], false);
  assert.equal(r.requests[0].tool_choice.function.name, 'memory_forget');
  assert.equal(r.executions, 0);
  assert.equal(r.requests.length, 1);
  assert.equal(r.text, observedText);
});
