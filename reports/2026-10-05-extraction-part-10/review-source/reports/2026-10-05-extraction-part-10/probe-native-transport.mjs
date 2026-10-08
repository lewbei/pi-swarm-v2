// Upstream wire probe only: no SDK callbacks, tool execution, or memory authority.
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const here = path.resolve('reports/2026-10-05-extraction-part-10');
const trace = JSON.parse(await readFile('reports/2026-10-05-extraction-part-8-retry/live-2/trace/T1-A-A2-worker-010.json', 'utf8'));
const original = trace.requests[0].payload;
const expected = {
  content: 'This unverified private note exists only to exercise native save, recall and retirement.',
  tags: ['Part8TagOnlyProbe', ' boundary label '],
};
assert.equal(expected.tags[1].length, 16);
const envText = await readFile('.env', 'utf8');
const match = envText.split(/\r?\n/).map(line => line.match(/^\s*(?:export\s+)?NVIDIA_API_KEY\s*=\s*(.*?)\s*$/)).find(Boolean);
assert.ok(match, 'NVIDIA_API_KEY must be configured');
let key = match[1];
if ((key.startsWith('"') && key.endsWith('"')) || (key.startsWith("'") && key.endsWith("'"))) key = key.slice(1, -1);
else key = key.replace(/\s+#.*$/, '').trim();
assert.ok(key.length > 8);

async function probe(stream, forced, format = false) {
  const name = (format ? 'gemma-native-' + format + '-' : '') + (stream ? 'stream' : 'nonstream') + (forced ? '-named-choice' : '-auto');
  const payload = structuredClone(original);
  payload.max_tokens = 512;
  payload.stream = stream;
  if (!stream) delete payload.stream_options;
  if (forced) payload.tool_choice = { type: 'function', function: { name: 'memory_remember' } };
  if (format) {
    let argumentBlock = '{content:<|"|>' + expected.content + '<|"|>,tags:[<|"|>Part8TagOnlyProbe<|"|>,<|"|> boundary label <|"|>]}';
    if (format === 'tags-first') argumentBlock = '{tags:[<|"|>Part8TagOnlyProbe<|"|>,<|"|> boundary label <|"|>],content:<|"|>' + expected.content + '<|"|>}';
    if (format === 'newlines') argumentBlock = '{\ncontent:<|"|>' + expected.content + '<|"|>,\ntags:[\n<|"|>Part8TagOnlyProbe<|"|>,\n<|"|> boundary label <|"|>\n]\n}';
    if (format === 'complete-call') payload.messages.at(-1).content[0].text = payload.messages.at(-1).content[0].text.split('\nSTEP 1:')[0];
    payload.messages.at(-1).content[0].text += '\n'
    + 'Use Gemma native function-call encoding for the actual call, not plain JSON or Python syntax. '
    + 'Its string delimiter is <|"|>. The delimiter is syntax, not part of the string value. '
    + 'Do not insert ordinary quotation marks or backslashes into either tag. '
    + 'The exact native argument block is:\n'
    + (format === 'complete-call' ? '<|tool_call>call:memory_remember' + argumentBlock + '<tool_call|>' : argumentBlock) + '\n'
    + 'Execute the native memory_remember call once; do not return this block as ordinary prose. Then stop.';
  }
  const chunks = [];
  let responseBody = null, status = null, error = null;
  const start = Date.now(), startedAt = new Date().toISOString();
  try {
    const response = await fetch('https://integrate.api.nvidia.com/v1/chat/completions', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
      body: JSON.stringify(payload), signal: AbortSignal.timeout(60000),
    });
    status = response.status;
    if (!response.ok || !stream) {
      responseBody = await response.json();
      assert.equal(status, 200);
    } else {
      const decoder = new TextDecoder();
      let buffer = '';
      for await (const bytes of response.body) {
        buffer += decoder.decode(bytes, { stream: true });
        let split;
        while ((split = buffer.indexOf('\n')) >= 0) {
          const line = buffer.slice(0, split).trim();
          buffer = buffer.slice(split + 1);
          if (line.startsWith('data: ') && line !== 'data: [DONE]') chunks.push(JSON.parse(line.slice(6)));
        }
      }
    }
  } catch (caught) { error = caught.name + ': ' + caught.message; }
  const calls = new Map();
  if (stream) {
    for (const chunk of chunks) for (const choice of chunk.choices || []) for (const part of choice.delta?.tool_calls || []) {
      const call = calls.get(part.index) || { id: '', name: '', arguments: '' };
      if (part.id) call.id = part.id;
      call.name += part.function?.name || '';
      call.arguments += part.function?.arguments || '';
      calls.set(part.index, call);
    }
  } else {
    for (const choice of responseBody?.choices || []) for (const call of choice.message?.tool_calls || []) {
      calls.set(calls.size, { id: call.id, name: call.function?.name, arguments: call.function?.arguments });
    }
  }
  const nativeCalls = [...calls.values()].map(call => {
    try { return { ...call, parsed: JSON.parse(call.arguments) }; } catch { return call; }
  });
  const exact = !error && nativeCalls.length === 1 && nativeCalls[0].name === 'memory_remember'
    && nativeCalls[0].parsed?.content === expected.content
    && JSON.stringify(nativeCalls[0].parsed?.tags) === JSON.stringify(expected.tags);
  const evidence = {
    scope: 'Direct NVIDIA response only. No SDK execution, memory, repair, review, or champion authority.',
    name, startedAt, elapsedMs: Date.now() - start, status, error, expected, payload, chunks, responseBody, nativeCalls, exact,
    boundaryCodepoints: nativeCalls[0]?.parsed?.tags?.[1] && [...nativeCalls[0].parsed.tags[1]].map(char => char.codePointAt(0)),
  };
  await writeFile(path.join(here, 'probe-' + name + '.json'), JSON.stringify(evidence, null, 2) + '\n', { mode: 0o600 });
  console.log(JSON.stringify({ name, status, error, elapsedMs: evidence.elapsedMs, exact, calls: nativeCalls.map(call => call.parsed || call.arguments) }));
  return evidence;
}

// Pair independent transport requests, then test named native selection separately.
if (process.argv[2] === 'call') {
  await probe(true, false, 'complete-call');
} else if (process.argv[2] === 'layout') {
  const results = await Promise.allSettled([probe(true, false, 'tags-first'), probe(true, false, 'newlines')]);
  for (const result of results) if (result.status === 'rejected') throw result.reason;
} else for (const forced of (process.argv[2] === 'format' ? [false] : [false, true])) {
  const results = await Promise.allSettled([probe(true, forced, process.argv[2] === 'format' ? 'format' : false), probe(false, forced, process.argv[2] === 'format' ? 'format' : false)]);
  for (const result of results) if (result.status === 'rejected') throw result.reason;
}
