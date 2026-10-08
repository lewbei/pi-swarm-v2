// Supporting acceptance launcher; playback uses the unchanged public runtime CLI.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {readFile,writeFile,mkdir,readdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const evidence=path.dirname(fileURLToPath(import.meta.url)),root=path.resolve(evidence,'../../..');
const sha=value=>createHash('sha256').update(value).digest('hex');
const canonical=value=>JSON.stringify(order(value));
function order(value){return Array.isArray(value)?value.map(order):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(key=>[key,order(value[key])])):value;}
const reportPath=path.join(evidence,'run/run.json'),report=JSON.parse(await readFile(reportPath,'utf8'));
assert.ok(report.finishedAt,'live run must finish before replay');
const invocation=JSON.parse(await readFile(path.join(evidence,'invocation.json'),'utf8'));
const traces=[];
for(const name of (await readdir(path.join(evidence,'trace'))).sort()) traces.push({file:path.join(evidence,'trace',name),...JSON.parse(await readFile(path.join(evidence,'trace',name),'utf8'))});
const firstUser=trace=>{
 const message=trace.requests[0]?.payload?.messages?.find(message=>message.role==='user');
 return typeof message?.content==='string'?message.content:message?.content?.filter(part=>part.type==='text').map(part=>part.text).join('\n');
};
const watched=[path.join(root,'pi_swarm.mjs'),path.join(root,'.env'),path.join(evidence,'runtime-executed.mjs'),reportPath,
 path.join(evidence,'run/events.jsonl'),path.join(evidence,'invocation.json'),...traces.map(trace=>trace.file),
 ...report.trees.flatMap(tree=>tree.worldReceipt?[tree.worldReceipt.path]:[])];
const hashes=async()=>Object.fromEntries(await Promise.all(watched.map(async file=>[file,sha(await readFile(file))])));
const before=await hashes(),traceCountBefore=traces.length;
const directory=path.join(evidence,'historical');await mkdir(directory,{recursive:true});
const guardLog=path.join(directory,'guard.jsonl');await writeFile(guardLog,'',{flag:'wx'});
const results=[];
for(const tree of report.trees.filter(tree=>tree.worldReceipt)) {
 const context={schemaVersion:1,runId:report.runId,treeId:tree.id,taskSha256:report.taskSha256,runtimeSha256:report.runtimeSha256,
  policySha256:tree.policySha256,baselineSha256:report.baselineSha256,checksSha256:report.check?.sha256||null};
 const witnessEvidence=[];
 const steps=tree.explorationActions.map(action=>({request:action.request,initialRequestHashes:(action.request.targets||[]).map(target=>{
  const branch=tree.branches.find(branch=>branch.id===target.branchId),revisionUid=tree.id+'/'+target.branchId+target.nextRevisionIndex;
  const revision=branch.revisions.find(revision=>revision.uid===revisionUid),request=revision.workerAttempts[0].request;
  const matches=traces.filter(trace=>trace.identity.role==='worker'&&trace.identity.tree===tree.id&&trace.identity.branch===branch.id
   &&trace.identity.revision===revision.id&&sha(firstUser(trace)||'')===request.promptSha256);
  assert.equal(matches.length,1,'independent actual initial prompt trace must be unique: '+revisionUid);
  const trace=matches[0],prompt=firstUser(trace),observed={scope:'session.prompt input',promptSha256:sha(prompt),promptBytes:Buffer.byteLength(prompt),
   cwd:path.join(evidence,'run','trees',tree.id,'branches',branch.id,'revisions',revision.id,'workspace'),tools:trace.configuredTools,
   configuredProvider:trace.requests[0].provider,configuredModel:trace.requests[0].model,configuredThinking:invocation.settings.PI_THINKING||null};
  for(const [key,value] of Object.entries(observed)) assert.equal(canonical(request[key]),canonical(value),'captured request field: '+key);
  assert.equal(request.promptSubmitted,true);
  const hash=sha(canonical(observed));witnessEvidence.push({revisionUid,tracePath:trace.file,initialRequest:observed,sha256:hash});
  return {revisionUid,sha256:hash};
 })}));
 const input={schemaVersion:1,receipt:tree.worldReceipt,context,steps},inputPath=path.join(directory,tree.id+'-input.json'),outputPath=path.join(directory,tree.id+'-replay.json');
 await writeFile(inputPath,JSON.stringify(input,null,2)+'\n',{flag:'wx'});
 await writeFile(path.join(directory,tree.id+'-witnesses.json'),JSON.stringify(witnessEvidence,null,2)+'\n',{flag:'wx'});
 const env={...process.env,PI_SWARM_SDK_MODULE:path.join(evidence,'forbidden-sdk.mjs'),REPLAY_GUARD_LOG:guardLog};
 delete env.NODE_OPTIONS;
 const args=['--import',path.join(evidence,'guard-replay.mjs'),path.join(root,'pi_swarm.mjs'),'--replay',tree.worldReceipt.path,inputPath,outputPath];
 const child=spawn(process.execPath,args,{cwd:root,env});let stdout='',stderr='';
 child.stdout.on('data',chunk=>stdout+=chunk);child.stderr.on('data',chunk=>stderr+=chunk);
 const processResult=await new Promise((resolve,reject)=>{child.once('error',reject);child.once('close',(code,signal)=>resolve({code,signal}));});
 const result={treeId:tree.id,worldReceipt:tree.worldReceipt,context,inputPath,outputPath,...processResult,stdout,stderr,steps:steps.length,
  observedSteps:null,completed:false,sourceOutcomesMatch:false,selectionMatches:false,verifiedCandidatesMatch:false,usageMatches:false,error:null};
 try {
  assert.equal(processResult.code,0,stderr);
  const replay=JSON.parse(await readFile(outputPath,'utf8')),view=replay.finalView,completion=view.completion;
  result.observedSteps=replay.transitions.filter(transition=>transition.status==='OBSERVED_EXACT').length;
  result.completed=view.status==='COMPLETED'&&view.acceptedActions===steps.length&&result.observedSteps===steps.length;
  const outcomes=tree.branches.map(branch=>{const revision=branch.revisions.at(-1);return {branchId:branch.id,status:branch.status,
   terminalRevisionUid:revision?.uid||branch.seed.uid,checkStatus:revision?.checks?.status||null,decision:revision?.verdict?.decision||null,artifactSha256:revision?.artifactSha256||null};});
  result.sourceOutcomesMatch=canonical(completion.outcomes)===canonical(outcomes);
  result.selectionMatches=canonical(completion.recordedSelection)===canonical(tree.selection);
  result.verifiedCandidatesMatch=canonical(completion.recordedVerifiedCandidates||[])===canonical(tree.verifiedCandidates||[]);
  const champion=tree.champion?Object.fromEntries(['branchId','revisionId','revisionUid','sha256','selectionKind','selectionSha256'].map(key=>[key,tree.champion[key]])):null;
  result.championMatches=canonical(completion.recordedChampion)===canonical(champion);
  const world=JSON.parse(await readFile(tree.worldReceipt.path,'utf8'));
  result.usageMatches=canonical(completion.usage)===canonical(world.payload.usage);
  assert.equal(completion.historicalOnly,true);
  for(const name of ['completed','sourceOutcomesMatch','selectionMatches','verifiedCandidatesMatch','championMatches','usageMatches']) assert.equal(result[name],true,name);
 } catch(error){result.error=error.message;}
 results.push(result);console.log(JSON.stringify({treeId:tree.id,code:result.code,completed:result.completed,steps:result.steps,error:result.error}));
}
const after=await hashes(),traceCountAfter=(await readdir(path.join(evidence,'trace'))).length;
const guardEvents=(await readFile(guardLog,'utf8')).trim().split(/\r?\n/).filter(Boolean).map(JSON.parse);
const filesUnchanged=canonical(before)===canonical(after),integrity={schemaVersion:1,status:filesUnchanged&&!guardEvents.length&&traceCountBefore===traceCountAfter?'PASS':'FAIL',before,after,filesUnchanged,traceCountBefore,traceCountAfter,guardEvents,newProviderRequests:guardEvents.length?null:0};
await writeFile(path.join(evidence,'replay-before-after.json'),JSON.stringify(integrity,null,2)+'\n',{flag:'wx'});
const status=results.length&&results.every(result=>result.completed&&!result.error)&&integrity.status==='PASS'?'PASS':'FAIL';
await writeFile(path.join(evidence,'action-replay.json'),JSON.stringify({schemaVersion:1,status,mode:'HISTORICAL_ACTION_REPLAY',results},null,2)+'\n',{flag:'wx'});
if(status!=='PASS')process.exitCode=1;
