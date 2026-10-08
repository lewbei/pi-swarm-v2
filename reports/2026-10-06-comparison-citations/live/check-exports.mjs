// Independent executable checks of saved public exports; no provider calls.
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {readFile,writeFile,readdir,lstat} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const execute=promisify(execFile),evidence=path.dirname(fileURLToPath(import.meta.url));
const report=JSON.parse(await readFile(path.join(evidence,'run/run.json'),'utf8'));
async function fingerprint(directory){
 const hash=createHash('sha256');
 async function visit(current){for(const name of (await readdir(current)).sort()){
  const file=path.join(current,name),info=await lstat(file);
  hash.update(JSON.stringify([path.relative(directory,file),info.mode&0o777,info.isDirectory()?'dir':'file',info.isFile()?info.size:0])+'\n');
  if(info.isDirectory())await visit(file);else {assert.ok(info.isFile());hash.update(await readFile(file));}
 }}
 await visit(directory);return hash.digest('hex');
}
const targets=report.champion?[report.champion]:report.verifiedCandidates||[],results=[];
for(const target of targets){
 for(const suite of [{name:'visible',directory:report.check.files,cases:14},{name:'withheld',directory:path.join(evidence,'withheld'),cases:5476}]){
  const beforeSha256=await fingerprint(target.workspace);assert.equal(beforeSha256,target.sha256);
  const args=['run','--rm','--pull','never','--network','none','--read-only','--pids-limit','32','--memory','256m','--cpus','1',
   '--user',process.getuid()+':'+process.getgid(),'--security-opt','no-new-privileges','--cap-drop','ALL','--tmpfs','/tmp:rw,noexec,nosuid,size=16m',
   '--env','PYTHONDONTWRITEBYTECODE=1','--mount','type=bind,src='+target.workspace+',dst=/work,readonly',
   '--mount','type=bind,src='+suite.directory+',dst=/checks,readonly','--workdir','/work',report.check.imageId,'python','/checks/check.py'];
  const started=Date.now();let outcome;
  try{outcome={code:0,...await execute('docker',args,{env:{PATH:process.env.PATH,HOME:process.env.HOME},timeout:30000,maxBuffer:1048576})};}
  catch(error){outcome={code:error.code??null,signal:error.signal??null,stdout:error.stdout??'',stderr:error.stderr??'',error:error.message};}
  const afterSha256=await fingerprint(target.workspace);
  const result={target:target.revisionUid,treeId:target.treeId,revisionUid:target.revisionUid,workspace:target.workspace,artifactSha256:target.sha256,
   beforeSha256,afterSha256,suite:suite.name,expectedCases:suite.cases,elapsedMs:Date.now()-started,command:['docker',...args],...outcome};
  results.push(result);console.log(JSON.stringify({target:result.target,suite:result.suite,code:result.code,stdout:result.stdout.trim()}));
 }
}
const status=results.length&&results.every(result=>result.code===0&&result.beforeSha256===result.artifactSha256&&result.afterSha256===result.artifactSha256)?'PASS':targets.length?'FAIL':'NO_PUBLIC_EXPORTS';
await writeFile(path.join(evidence,'export-checks.json'),JSON.stringify({schemaVersion:1,status,scope:'Saved public exports; independent visible and pre-frozen withheld checks; no model calls',results},null,2)+'\n',{flag:'wx'});
if(status!=='PASS')process.exitCode=1;
