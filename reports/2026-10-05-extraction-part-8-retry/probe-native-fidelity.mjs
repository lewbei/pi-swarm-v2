// Diagnostic wire probe only: does not execute a native tool or commit memory.
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
const here=path.resolve('reports/2026-10-05-extraction-part-8-retry');
const source=JSON.parse(await readFile(path.join(here,'live-2/trace/T1-A-A2-worker-010.json'),'utf8'));
const original=source.requests[0].payload;
const envText=await readFile('.env','utf8');
const match=envText.split(/\r?\n/).map(line=>line.match(/^\s*(?:export\s+)?NVIDIA_API_KEY\s*=\s*(.*?)\s*$/)).find(Boolean);
assert.ok(match);
let key=match[1];if ((key.startsWith('"')&&key.endsWith('"'))||(key.startsWith("'")&&key.endsWith("'")))key=key.slice(1,-1);else key=key.replace(/\s+#.*$/,'').trim();
assert.ok(key.length>8);
const variants=[['fields-temperature-06',false],['fields-temperature-1',false],['spaced-tag-first',false],['escaped-space-field',false]];
for(const [name,reorder] of variants){
 const payload=structuredClone(original);payload.max_tokens=512;
 if(name==='fields-temperature-06')payload.temperature=0.6;
 if(name==='fields-temperature-1')payload.temperature=1;
 if(name==='spaced-tag-first')payload.messages=[{role:'user',content:'Call memory_remember once with content equal to probe. Its tags array must have exactly two strings. Build the first by concatenating one ASCII space, boundary label, and one ASCII space (16 characters total). The second is the string Part8TagOnlyProbe. Then stop.'}];
 if(name==='escaped-space-field')payload.messages=[{role:'user',content:'Call memory_remember once. The content is exactly: This unverified private note exists only to exercise native save, recall and retirement. The tags array has exactly two strings. The first is Part8TagOnlyProbe. For the second, emit the JSON string argument with Unicode escapes at both ends: "\\u0020boundary label\\u0020". Those two escapes decode to literal ASCII spaces. Then stop.'}];
 if(reorder){const p=payload.tools[0].function.parameters;p.properties={tags:p.properties.tags,content:p.properties.content};
  payload.messages.at(-1).content[0].text+='\nIn the memory_remember argument object, emit the tags field before the content field.';}
 const chunks=[];let buffer='',error=null,status=null;
 const startedAt=new Date().toISOString(),start=Date.now();
 try{
  const response=await fetch('https://integrate.api.nvidia.com/v1/chat/completions',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+key},body:JSON.stringify(payload),signal:AbortSignal.timeout(60000)});
  status=response.status;assert.equal(status,200);
  for await(const bytes of response.body){buffer+=new TextDecoder().decode(bytes,{stream:true});let split;
   while((split=buffer.indexOf('\n'))>=0){const line=buffer.slice(0,split).trim();buffer=buffer.slice(split+1);
    if(line.startsWith('data: ')&&line!=='data: [DONE]')chunks.push(JSON.parse(line.slice(6)));}}
 }catch(e){error=e.name+': '+e.message;}
 const calls=new Map();for(const chunk of chunks)for(const choice of chunk.choices||[])for(const part of choice.delta?.tool_calls||[]){const c=calls.get(part.index)||{id:'',name:'',arguments:''};if(part.id)c.id=part.id;c.name+=part.function?.name||'';c.arguments+=part.function?.arguments||'';calls.set(part.index,c);}
 const nativeCalls=[...calls.values()].map(c=>{try{return {...c,parsed:JSON.parse(c.arguments)}}catch{return c}});
 const exact=nativeCalls.some(c=>c.name==='memory_remember'&&c.parsed?.content==='This unverified private note exists only to exercise native save, recall and retirement.'&&JSON.stringify(c.parsed.tags)===JSON.stringify(['Part8TagOnlyProbe',' boundary label ']));
 const evidence={scope:'Upstream argument generation probe only; no native execution or memory/solution authority',name,startedAt,elapsedMs:Date.now()-start,status,error,payload,chunks,nativeCalls,exact};
 await writeFile(path.join(here,'probe-'+name+'.json'),JSON.stringify(evidence,null,2)+'\n',{mode:0o600});
 console.log(JSON.stringify({name,status,error,elapsedMs:evidence.elapsedMs,exact,calls:nativeCalls.map(c=>c.parsed||c.arguments)}));
}
