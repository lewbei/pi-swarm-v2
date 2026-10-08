// Supporting one-run diagnostic launcher, not an additional swarm runtime.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFile,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const evidence=path.dirname(fileURLToPath(import.meta.url));
const root=path.resolve(evidence,'../../..');
const digest=value=>createHash('sha256').update(value).digest('hex');
const before=JSON.parse(await readFile(path.join(evidence,'before.json'),'utf8'));
for(const [name,sha] of Object.entries(before.files)) assert.equal(digest(await readFile(path.join(root,name))),sha);
const task=await readFile(path.join(evidence,'workspace/task.md'),'utf8');
assert.equal(digest(task),before.taskSha256);
const env={...process.env};
for(const name of Object.keys(env)) if(name.startsWith('PI_') || name.startsWith('SWARM_TEST_')) delete env[name];
delete env.NODE_TEST_CONTEXT;
const settings={
  PI_SWARM_SDK_MODULE:path.join(root,'tests/diagnostics/observe-sdk.mjs'),
  PI_SWARM_REAL_SDK_MODULE:before.sdkEntry,
  PI_SWARM_TRACE_DIR:path.join(evidence,'trace'),
  PI_SWARM_CHECK:path.join(evidence,'check.json'),
  PI_SWARM_MAX_TREES:'2',PI_SWARM_MAX_EXPANSIONS:'3',PI_SWARM_MAX_STAGNANT_EXPANSIONS:'1',
  PI_SWARM_POLICY_IMPROVEMENT:'0',PI_SWARM_NVIDIA_NIM_FREE:'1',PI_THINKING:'medium',
};
Object.assign(env,settings);
const args=[path.join(root,'pi_swarm.mjs'),path.join(evidence,'workspace'),path.join(evidence,'run'),task];
const inputs={};
for(const name of ['CONTRACT.md','workspace/task.md','checks/check.py','check.json','withheld/check.py','run-live.mjs']) {
  inputs[name]=digest(await readFile(path.join(evidence,name)));
}
const packageFile=path.resolve(before.sdkEntry,'../../package.json');
const pkg=JSON.parse(await readFile(packageFile,'utf8'));
await writeFile(path.join(evidence,'invocation.json'),JSON.stringify({startedAt:new Date().toISOString(),node:process.version,
  executable:process.execPath,args,cwd:root,settings,inputs,sdk:{name:pkg.name,version:pkg.version,entry:before.sdkEntry,
  entrySha256:digest(await readFile(before.sdkEntry))},interventions:[]},null,2)+'\n',{flag:'wx'});
const secrets=[...Object.entries(env).filter(([name,value])=>/(?:API_KEY|TOKEN|PASSWORD|SECRET)/i.test(name)&&value?.length>=8).map(([,v])=>v)];
for(const line of (await readFile(path.join(root,'.env'),'utf8')).split(/\r?\n/)) {
  const match=line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
  if(match && /(?:API_KEY|TOKEN|PASSWORD|SECRET)/i.test(match[1])) {
    const value=match[2].replace(/^(["'])(.*)\1$/,'$2'); if(value.length>=8) secrets.push(value);
  }
}
const redact=text=>secrets.reduce((out,secret)=>out.split(secret).join('[REDACTED_SECRET]'),text);
const started=Date.now(); let output='';
const child=spawn(process.execPath,args,{cwd:root,env,stdio:['ignore','pipe','pipe']});
for(const stream of [child.stdout,child.stderr]) stream.on('data',chunk=>{
  const text=redact(chunk.toString());output+=text;process.stdout.write(text);
});
const result=await new Promise((resolve,reject)=>{child.once('error',reject);child.once('close',(code,signal)=>resolve({code,signal}));});
await writeFile(path.join(evidence,'console.log'),output,{flag:'wx'});
await writeFile(path.join(evidence,'completion.json'),JSON.stringify({...result,finishedAt:new Date().toISOString(),wallMs:Date.now()-started},null,2)+'\n',{flag:'wx'});
process.exitCode=result.code??1;
