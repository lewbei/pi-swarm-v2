// Saved-evidence inspector guard; no runtime, SDK, provider, Docker or task execution.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import test from 'node:test';

const evidence=new URL('../reports/2026-10-06-comparison-citations/live/',import.meta.url);
const fixture=JSON.parse(await readFile(new URL('fixtures/inspection-verifier-recovery.json',import.meta.url),'utf8'));
const inspector=await readFile(new URL('inspect-live.mjs',evidence),'utf8');
const start=inspector.indexOf('function verifyVerifierTexts('),end=inspector.indexOf('\nasync function inspect(',start);
assert.ok(start>=0&&end>start,'new independent inspector must expose its pure assertion guard');
const verify=new Function('assert',inspector.slice(start,end)+'\nreturn verifyVerifierTexts;')(assert);
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');

test('preserved real initial and final verifier texts are exact trace evidence',async()=>{
  assert.equal(sha(await readFile(fixture.provenance.sourceRunReport)),fixture.provenance.sourceRunReportSha256);
  for(const [kind,digestKey]of [['initialTrace','initialTraceSha256'],['finalTrace','finalTraceSha256']]){
    const bytes=await readFile(fixture.provenance[kind]);assert.equal(sha(bytes),fixture.provenance[digestKey]);
    const trace=JSON.parse(bytes),message=trace.events.filter(event=>event.type==='message_end').at(-1).message;
    const raw=message.content.filter(item=>item.type==='text').map(item=>item.text).join('').trim();
    assert.equal(raw,fixture[kind==='initialTrace'?'initialRaw':'finalRaw']);
  }
});

test('malformed initial text and exact final ACCEPT remain eligible to independent inspection',()=>{
  assert.equal(fixture.initialRaw,fixture.revision.verifier);assert.notEqual(fixture.initialRaw,fixture.finalRaw);
  assert.throws(()=>assert.equal(fixture.finalRaw,fixture.revision.verifier),'old final-equals-initial inspector assumption must fail');
  assert.doesNotThrow(()=>verify(fixture.revision,fixture.identity,fixture.initialRaw,fixture.finalRaw));
});

test('stale final revision identity cannot pass independent inspection',()=>{
  assert.throws(()=>verify(fixture.revision,fixture.identity,fixture.initialRaw,fixture.finalRaw.replace('REVISION: D1','REVISION: D0')),
    {code:'ERR_ASSERTION'});
});

test('foreign final artifact cannot pass independent inspection',()=>{
  const wrong=fixture.finalRaw.replace(fixture.revision.artifactSha256,'0'.repeat(64));
  assert.throws(()=>verify(fixture.revision,fixture.identity,fixture.initialRaw,wrong),{code:'ERR_ASSERTION'});
});

test('changed initial raw response cannot pass independent inspection',()=>{
  assert.throws(()=>verify(fixture.revision,fixture.identity,fixture.initialRaw+'changed',fixture.finalRaw),{code:'ERR_ASSERTION'});
});

test('invented final evidence cannot pass independent inspection',()=>{
  assert.throws(()=>verify(fixture.revision,fixture.identity,fixture.initialRaw,fixture.finalRaw.replace('EVIDENCE: PASS 14/14','EVIDENCE: invented execution')),
    {code:'ERR_ASSERTION'});
});
