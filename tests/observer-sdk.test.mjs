import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';
import { findPiSdkEntry } from '../pi_swarm.mjs';

const entry = process.env.PI_SWARM_REAL_SDK_MODULE || await findPiSdkEntry();
process.env.PI_SWARM_REAL_SDK_MODULE = entry;
const sdk = await import(pathToFileURL(path.resolve(entry)).href);
const traceRoot = await mkdtemp(path.join(os.tmpdir(), 'pi-observer-trace-'));
process.env.PI_SWARM_TRACE_DIR = traceRoot;
const adapter = await import(pathToFileURL(path.resolve(process.env.PI_SWARM_OBSERVATION_SDK_MODULE
  || 'tests/diagnostics/observe-sdk.mjs')).href);
const prompt = 'You are an independent coding worker.\nTREE ID: T1\nBRANCH ID: A\nREVISION ID: A1\nImplement the task.';
const originalSource = 'def merge_intervals(intervals):\n    return []  # unchanged fixture\n';
const newSource = 'def merge_intervals(intervals):\n    return [(1, 4)]  # offline native fixture\n';

function response(delta, finishReason) {
  const chunks = [{ id: 'offline-observer', choices: [{ index: 0, delta, finish_reason: finishReason }] },
    { id: 'offline-observer', choices: [], usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } }];
  return new Response(chunks.map(chunk => 'data: ' + JSON.stringify(chunk) + '\n\n').join('') + 'data: [DONE]\n\n',
    { status: 200, headers: { 'content-type': 'text/event-stream' } });
}

async function replay(writeNative = false) {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'pi-observer-sdk-'));
  let session;
  try {
    await writeFile(path.join(temp, 'solution.py'), originalSource);
    const modelsPath = path.join(temp, 'models.json');
    await writeFile(modelsPath, JSON.stringify({ providers: { replay: {
      baseUrl: 'https://offline.invalid/v1', api: 'openai-completions', apiKey: 'offline-fixture',
      models: [{ id: 'replay', name: 'Offline observer', reasoning: false, input: ['text'], contextWindow: 32000, maxTokens: 1000 }] } } }));
    const runtime = await sdk.ModelRuntime.create({ modelsPath, authPath: path.join(temp, 'auth.json'), refreshOnCreate: false });
    const stream = runtime.streamSimple.bind(runtime), requests = [];
    runtime.streamSimple = (model, context, options) => stream(model, context, { ...options,
      fetch: async (url, init) => {
        assert.equal(new URL(String(url)).hostname, 'offline.invalid');
        requests.push(JSON.parse(init.body));
        if (writeNative && requests.length === 1) return response({ tool_calls: [{ index: 0, id: 'native-write', type: 'function',
          function: { name: 'write', arguments: JSON.stringify({ path: 'solution.py', content: newSource }) } }] }, 'tool_calls');
        return response({ content: 'Ordinary response.' }, 'stop');
      } });
    const settingsManager = sdk.SettingsManager.create(temp, temp, { projectTrusted: true });
    const resourceLoader = new sdk.DefaultResourceLoader({ cwd: temp, agentDir: temp, settingsManager,
      noExtensions: true, noSkills: true, noPromptTemplates: true, noThemes: true, noContextFiles: true });
    ({ session } = await adapter.createAgentSession({ cwd: temp, agentDir: temp, modelRuntime: runtime,
      model: runtime.getModel('replay', 'replay'), tools: ['read', 'write', 'edit'], settingsManager, resourceLoader,
      sessionManager: sdk.SessionManager.inMemory(temp) }));
    session.agent.onPayload = payload => ({ ...payload, temperature: 0.25 });
    const events = [];
    session.subscribe(event => { if (event.type === 'tool_execution_end') events.push(event); });
    await session.prompt(prompt);
    const source = await readFile(path.join(temp, 'solution.py'), 'utf8');
    const traces = await Promise.all((await readdir(traceRoot)).filter(name => name.endsWith('.json'))
      .map(async name => JSON.parse(await readFile(path.join(traceRoot, name), 'utf8'))));
    const trace = traces.find(item => item.requests[0]?.payload.messages.some(message => message.role === 'user'
      && JSON.stringify(message.content).includes(prompt.split('\n')[0])) && item.requests.length === requests.length);
    return { source, reply: session.getLastAssistantText(), requests, trace, events };
  } finally { session?.dispose(); await rm(temp, { recursive: true, force: true }); }
}

test('observing the ordinary A1 SDK session does not modify its workspace or answer', async () => {
  const r = await replay();
  assert.equal(r.source, originalSource, 'observation must not impose the old A1 failure');
  assert.equal(r.reply, 'Ordinary response.');
  assert.equal(r.requests.length, 1);
  assert.equal(r.trace.intervention, null);
  assert.deepEqual(r.trace.requests.map(request => request.payload), r.requests);
  assert.ok(r.requests.every(request => request.tool_choice === undefined && request.temperature === 0.25));
});

test('observing real native SDK write preserves file bytes and subsequent tool result delivery', async () => {
  const r = await replay(true);
  assert.equal(r.source, newSource);
  assert.equal(r.reply, 'Ordinary response.');
  assert.equal(r.requests.length, 2);
  assert.deepEqual(r.trace.requests.map(request => request.payload), r.requests);
  assert.equal(r.events.length, 1);
  assert.equal(r.events[0].isError, false);
  assert.equal(r.requests[1].messages.at(-1).role, 'tool');
  assert.equal(r.requests[1].messages.at(-1).content, r.events[0].result.content.map(item => item.text || '').join(''));
  assert.equal(r.trace.intervention, null);
});

test.after(async () => { await rm(traceRoot, { recursive: true, force: true }); });
