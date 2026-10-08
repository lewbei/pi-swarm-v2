// Response-only investigation. No SDK, memory callback, or solution authority.
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
// Fresh, invented input only: no saved trace, project task, run ID or local path.
const original = { model: 'google/diffusiongemma-26b-a4b-it', stream: true,
  stream_options: { include_usage: true }, max_tokens: 512,
  messages: [{ role: 'user', content: 'Call the native memory_forget tool once with memoryId diagnostic/T1/A2/remember/1. This is an invented ID for a response-only probe. Do not describe the call as text.' }],
  tools: [{ type: 'function', function: { name: 'memory_forget',
    description: 'Retire an unverified private note by its memory ID.',
    parameters: { type: 'object', properties: { memoryId: { type: 'string', minLength: 1 },
      reason: { type: 'string', maxLength: 1024 } }, required: ['memoryId'], additionalProperties: false } } }] };
const env = await readFile(path.join(root, '.env'), 'utf8');
const line = env.split(/\r?\n/).map(value => value.match(/^\s*(?:export\s+)?NVIDIA_API_KEY\s*=\s*(.*?)\s*$/)).find(Boolean);
assert.ok(line, 'NVIDIA_API_KEY must be configured');
let key = line[1];
if ((key.startsWith('"') && key.endsWith('"')) || (key.startsWith("'") && key.endsWith("'"))) key = key.slice(1, -1);
else key = key.replace(/\s+#.*$/, '').trim();
assert.ok(key.length > 8);

for (const choice of ['auto', 'named']) {
  const output = path.join(here, 'probe-' + choice + '.json');
  const payload = structuredClone(original);
  if (choice === 'named') payload.tool_choice = { type: 'function', function: { name: 'memory_forget' } };
  const evidence = { scope: 'Fresh invented input only; response-only probe, no saved context, SDK callback, memory action or solution authority',
    choice, payload, startedAt: new Date().toISOString(), status: null, chunks: [], error: null,
    elapsedMs: null, costUsd: 0, costSource: 'user-confirmed free NVIDIA NIM access' };
  const started = Date.now();
  try {
    const response = await fetch('https://integrate.api.nvidia.com/v1/chat/completions', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
      body: JSON.stringify(payload), signal: AbortSignal.timeout(60000),
    });
    evidence.status = response.status;
    if (!response.ok) evidence.errorBody = await response.text();
    else {
      const decoder = new TextDecoder();
      let buffer = '';
      for await (const bytes of response.body) {
        buffer += decoder.decode(bytes, { stream: true });
        let end;
        while ((end = buffer.indexOf('\n')) >= 0) {
          const line = buffer.slice(0, end).trim();
          buffer = buffer.slice(end + 1);
          if (line.startsWith('data: ') && line !== 'data: [DONE]') evidence.chunks.push(JSON.parse(line.slice(6)));
        }
      }
    }
  } catch (error) { evidence.error = error.name + ': ' + error.message; }
  evidence.elapsedMs = Date.now() - started;
  const calls = new Map();
  for (const chunk of evidence.chunks) for (const item of chunk.choices || []) for (const part of item.delta?.tool_calls || []) {
    const call = calls.get(part.index) || { id: '', name: '', arguments: '' };
    if (part.id) call.id = part.id;
    call.name += part.function?.name || '';
    call.arguments += part.function?.arguments || '';
    calls.set(part.index, call);
  }
  evidence.nativeCalls = [...calls.values()].map(call => {
    try { return { ...call, parsed: JSON.parse(call.arguments) }; } catch { return call; }
  });
  evidence.text = evidence.chunks.flatMap(chunk => (chunk.choices || []).map(item => item.delta?.content || '')).join('');
  await writeFile(output, JSON.stringify(evidence, null, 2).split(key).join('[REDACTED_SECRET]') + '\n', { flag: 'wx', mode: 0o600 });
  console.log(JSON.stringify({ choice, status: evidence.status, error: evidence.error,
    elapsedMs: evidence.elapsedMs, nativeCalls: evidence.nativeCalls, text: evidence.text }));
}
