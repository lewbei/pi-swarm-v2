// Independent saved-evidence inspection. No SDK/runtime imports or model/check execution.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile,readdir,lstat,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const evidence=path.dirname(fileURLToPath(import.meta.url)),root=path.resolve(evidence,'../../..');
const sha=value=>createHash('sha256').update(value).digest('hex');
const sorted=value=>Array.isArray(value)?value.map(sorted):value&&typeof value==='object'
  ?Object.fromEntries(Object.keys(value).sort().map(key=>[key,sorted(value[key])])):value;
const canonical=value=>JSON.stringify(sorted(value));
const json=async file=>JSON.parse(await readFile(path.join(evidence,file),'utf8'));
const [report,before,invocation,completion,actionReplay,exportChecks,replayEvidence]=await Promise.all([
  json('run/run.json'),json('before.json'),json('invocation.json'),json('completion.json'),
  json('action-replay.json'),json('export-checks.json'),json('replay-before-after.json')]);
const events=(await readFile(path.join(evidence,'run/events.jsonl'),'utf8')).trim().split('\n').map(JSON.parse);
const traceNames=(await readdir(path.join(evidence,'trace'))).filter(name=>name.endsWith('.json')).sort();
const traces=(await Promise.all(traceNames.map(async name=>({file:'trace/'+name,...await json('trace/'+name)}))))
  .sort((a,b)=>a.sequence-b.sequence);
const attempts=report.trees.flatMap(tree=>[...(tree.plannerAttempts||[]),...(tree.plannerRepairAttempts||[]),
  ...tree.branches.flatMap(branch=>branch.revisions.flatMap(revision=>[...(revision.workerAttempts||[]),...(revision.verifierAttempts||[])])),
  ...(tree.comparisonAttempts||[])]);
const requests=traces.flatMap(trace=>trace.requests),checks=[],nonBlockingAnomalies=[],unverifiedObservations=[];
const qualified=new Map(),matched=new Map();
const firstUser=request=>{
  const message=request.payload?.messages.find(item=>item.role==='user');
  assert.ok(message,'provider payload has no initial user input');
  return typeof message.content==='string'?message.content:message.content.filter(item=>item.type==='text').map(item=>item.text).join('');
};
const lastText=trace=>{
  const message=trace.events.filter(event=>event.type==='message_end').at(-1)?.message;
  return message?.content.filter(item=>item.type==='text').map(item=>item.text).join('').trim()||'';
};
const responseObject=text=>JSON.parse(text.slice(text.indexOf('{'),text.lastIndexOf('}')+1));
const visible=input=>({...input,candidates:input.candidates.map(({revisionUid,...candidate})=>candidate)});
// Independent v2 resolver: preserve exact original line number/text, reject cross-candidate refs.
const sourceLines=candidate=>candidate.snapshot.split('\n').map((text,index)=>({sourceRef:candidate.candidateId+':L'+(index+1),text}))
  .filter(line=>line.text.trim()&&!line.text.startsWith('--- FILE:'));
const resolveSourceRef=(candidate,evidence)=>{
  if(!candidate||!evidence||Object.keys(evidence).length!==1||typeof evidence.sourceRef!=='string')return null;
  return sourceLines(candidate).find(line=>line.sourceRef===evidence.sourceRef)||null;
};
const validateV2Result=(result,input)=>{
  assert.equal(input.schemaVersion,2);assert.equal(result.inputSha256,sha(canonical(input)));
  assert.deepEqual(Object.keys(result).sort(),['assessments','inputSha256','outcome','reason','topCandidateIds']);
  assert.ok(['WINNER','TIE','UNKNOWN'].includes(result.outcome));assert.ok(typeof result.reason==='string'&&result.reason.trim()&&result.reason.length<=4000);
  assert.ok(Array.isArray(result.topCandidateIds));assert.equal(new Set(result.topCandidateIds).size,result.topCandidateIds.length);
  assert.ok(result.topCandidateIds.every(id=>input.candidates.some(candidate=>candidate.candidateId===id)));
  assert.ok(result.outcome==='WINNER'?result.topCandidateIds.length===1:result.outcome==='TIE'?result.topCandidateIds.length>=2:result.topCandidateIds.length===0);
  assert.equal(result.assessments.length,input.candidates.length);assert.equal(new Set(result.assessments.map(item=>item.candidateId)).size,input.candidates.length);
  for(const assessment of result.assessments){
    const candidate=input.candidates.find(item=>item.candidateId===assessment.candidateId);assert.ok(candidate);
    assert.deepEqual(Object.keys(assessment).sort(),['analysis','candidateId','evidence']);
    assert.ok(typeof assessment.analysis==='string'&&assessment.analysis.trim()&&assessment.analysis.length<=6000);
    assert.ok(Array.isArray(assessment.evidence)&&assessment.evidence.length>=1&&assessment.evidence.length<=8);
    assert.ok(assessment.evidence.every(item=>resolveSourceRef(candidate,item)),'absent or foreign exact source reference for '+candidate.candidateId);
  }
  return result;
};
// Pure assertion guard, also covered by the preserved real D1 recovery fixture.
function verifyVerifierTexts(revision,identity,initialRaw,finalRaw){
  assert.equal(initialRaw,revision.verifier.trim());
const finalBody=finalRaw.replace(/^<\|channel>thought\s*<channel\|>\s*(?=(?:DECISION|TREE):)/,'');
const verdictFields={};
for(const line of finalBody.split(/\r?\n/)){
  if(line==='END_REVIEW')continue;
  const field=line.match(/^(DECISION|TREE|BRANCH|REVISION|ARTIFACT_SHA256|EVIDENCE|BLOCKER):\s*(.*)$/);
  assert.ok(field,'unsupported final ACCEPT response line: '+line);
  assert.ok(!Object.hasOwn(verdictFields,field[1]),'duplicate final ACCEPT field: '+field[1]);verdictFields[field[1]]=field[2];
}
assert.ok(finalBody.endsWith('END_REVIEW'));assert.deepEqual(Object.keys(verdictFields).sort(),['ARTIFACT_SHA256','BLOCKER','BRANCH','DECISION','EVIDENCE','REVISION','TREE']);
assert.equal(verdictFields.DECISION,'ACCEPT');assert.equal(verdictFields.TREE,identity.treeId);assert.equal(verdictFields.BRANCH,identity.branchId);
assert.equal(verdictFields.REVISION,identity.revisionId);assert.equal(verdictFields.ARTIFACT_SHA256,revision.artifactSha256);
assert.equal(verdictFields.BLOCKER,'None');assert.deepEqual(revision.verdict.evidence,[verdictFields.EVIDENCE]);
}

async function inspect(criterion,fn){
  try{checks.push({criterion,status:'PASS',details:await fn()});}
  catch(error){checks.push({criterion,status:'FAIL',error:error.message});}
}
async function filesBelow(directory,prefix=''){
  const files=[];
  for(const name of (await readdir(directory)).sort()){
    const file=path.join(directory,name),relative=path.join(prefix,name),info=await lstat(file);
    assert.ok(info.isDirectory()||info.isFile(),'saved artifact has a special file: '+relative);
    files.push({file,relative,info});
    if(info.isDirectory())files.push(...await filesBelow(file,relative));
  }
  return files;
}
async function fingerprint(directory){
  const hash=createHash('sha256');
  for(const {file,relative,info}of await filesBelow(directory)){
    hash.update(JSON.stringify([relative,info.mode&0o777,info.isDirectory()?'dir':'file',info.isFile()?info.size:0])+'\n');
    if(info.isFile())hash.update(await readFile(file));
  }
  return hash.digest('hex');
}
async function snapshot(directory){
  const sections=[];
  for(const {file,relative,info}of await filesBelow(directory))if(info.isFile()){
    sections.push('--- FILE: '+relative+' ---\n'+await readFile(file,'utf8')+'\n');
  }
  return sections.join('\n');
}
const identity=(tree,branch,revision)=>({treeId:tree.id,branchId:branch.id,revisionId:revision.id});
const gate=(tree,branch,revision)=>{
  if(branch.status!=='SOLVED'||!revision||branch.terminalRevisionId!==revision.id)return false;
  const checks=revision.checks,verdict=revision.verdict,review=revision.verifierRecord,view=revision.reviewArtifactSnapshot;
  const id=identity(tree,branch,revision),digest=revision.artifactSha256;
  return revision.workerStatus==='SUCCEEDED'&&revision.verifierStatus==='SUCCEEDED'&&revision.status==='ACCEPTED'
    &&checks?.status==='PASS'&&checks.exitCode===0&&verdict?.decision==='ACCEPT'
    &&review?.status==='SUCCEEDED'&&review.decision==='ACCEPT'&&view?.complete===true&&review.reviewSnapshotComplete===true
    &&[checks.artifactSha256,checks.sourceArtifactSha256,verdict.artifactSha256,review.artifactSha256,view.artifactSha256,review.reviewArtifactSha256].every(value=>value===digest)
    &&checks.checksSha256===report.check.sha256&&review.checksSha256===report.check.sha256
    &&Object.entries(id).every(([key,value])=>checks.identity?.[key]===value&&verdict[key]===value&&review.identity?.[key]===value)
    &&revision.verifierAttempts.length>0&&revision.verifierAttempts.every(attempt=>attempt.label.includes(tree.id+'/'+branch.id+'/'+revision.id));
};
const candidateRecord=(tree,branch,revision)=>({treeId:tree.id,branchId:branch.id,revisionId:revision.id,
  revisionUid:revision.uid,sha256:revision.artifactSha256,workspace:revision.workspace});
const exports=report.champion?[report.champion]:(report.verifiedCandidates||[]);

await inspect('frozen runtime, inputs, settings, and installed real SDK match the invocation',async()=>{
  assert.equal(report.runtimeSha256,before.files['pi_swarm.mjs']);
  assert.equal(report.runtimeSha256,sha(await readFile(path.join(evidence,'runtime-executed.mjs'))));
  for(const [file,digest]of Object.entries(before.files))assert.equal(sha(await readFile(path.join(root,file))),digest,file);
  for(const [file,digest]of Object.entries(invocation.inputs))assert.equal(sha(await readFile(path.join(evidence,file))),digest,file);
  assert.equal(sha(await readFile(path.join(evidence,'workspace/task.md'))),before.taskSha256);
  assert.equal(report.task,invocation.args[3].trim());assert.equal(sha(report.task),report.taskSha256);
  assert.deepEqual((await readdir(path.join(evidence,'workspace'))).sort(),['task.md']);
  assert.deepEqual(invocation.interventions,[]);
  assert.equal(invocation.sdk.entry,before.sdkEntry);assert.equal(sha(await readFile(before.sdkEntry)),before.sdkEntrySha256);
  assert.equal(invocation.sdk.entrySha256,before.sdkEntrySha256);
  const pkg=JSON.parse(await readFile(path.resolve(before.sdkEntry,'../../package.json'),'utf8'));
  assert.equal(pkg.name,invocation.sdk.name);assert.equal(pkg.version,invocation.sdk.version);
  assert.equal(invocation.settings.PI_SWARM_SDK_MODULE,path.join(root,'tests/diagnostics/observe-sdk.mjs'));
  assert.equal(invocation.settings.PI_SWARM_REAL_SDK_MODULE,before.sdkEntry);
  assert.equal(invocation.settings.PI_SWARM_MAX_TREES,'2');assert.equal(invocation.settings.PI_SWARM_MAX_EXPANSIONS,'3');
  assert.equal(invocation.settings.PI_SWARM_MAX_STAGNANT_EXPANSIONS,'1');assert.equal(invocation.settings.PI_SWARM_POLICY_IMPROVEMENT,'0');
  assert.equal(invocation.settings.PI_THINKING,'medium');assert.equal(report.config.maxTrees,2);
  const observer=await readFile(path.join(root,'tests/diagnostics/observe-sdk.mjs'),'utf8');
  assert.ok(observer.includes('await sdk.createAgentSession(options)'));assert.ok(observer.includes('return await originalPrompt(prompt, ...rest)'));
  return {runtimeSha256:report.runtimeSha256,sdk:pkg.name,sdkVersion:pkg.version,interventions:[],
    rawTaskFileSha256:before.taskSha256,normalizedRuntimeTaskSha256:report.taskSha256,settings:invocation.settings};
});

await inspect('actual role sessions and provider requests use DiffusionGemma with exact prompt receipts',async()=>{
  assert.equal(traces.length,attempts.filter(attempt=>attempt.request.promptSubmitted).length);
  for(const trace of traces){
    assert.equal(trace.sdkEntry,before.sdkEntry);assert.equal(trace.mode,'observation-only');assert.equal(trace.intervention,null);
    assert.ok(trace.requests.length>0,'submitted session has no captured provider request: '+trace.file);
    const prompt=firstUser(trace.requests[0]);
    const matching=attempts.filter(attempt=>attempt.request.promptSha256===sha(prompt));
    assert.equal(matching.length,1,'trace must identify exactly one actual attempt: '+trace.file);
    const attempt=matching[0];matched.set(attempt,trace);
    assert.equal(attempt.request.promptBytes,Buffer.byteLength(prompt));assert.equal(attempt.request.promptSubmitted,true);
    assert.equal(attempt.request.scope,'session.prompt input');assert.deepEqual(attempt.request.tools,trace.configuredTools);
    for(const request of trace.requests){
      assert.equal(firstUser(request),prompt);assert.equal(request.provider,'nvidia-diffusiongemma');
      assert.equal(request.model,'google/diffusiongemma-26b-a4b-it');assert.equal(request.payload.model,request.model);
      assert.equal(request.api,'openai-completions');
      if(request.responseStatus!==200)nonBlockingAnomalies.push({classification:'safely handled external failure',
        observation:'Provider HTTP '+request.responseStatus,trace:trace.file,attempt:attempt.label});
    }
    if(trace.identity.role==='verifier'){
      assert.deepEqual(trace.configuredTools,[]);assert.equal(trace.noTools,'all');
      assert.equal(trace.events.filter(event=>event.type==='tool_execution_start').length,0);
    }
    for(const event of trace.events.filter(event=>event.type==='tool_execution_end'&&event.isError)){
      nonBlockingAnomalies.push({classification:'safely handled external failure',observation:'Native tool returned an error; session continued under normal checks.',
        trace:trace.file,toolName:event.toolName});
    }
    if(attempt.status==='EMPTY_REPLY')nonBlockingAnomalies.push({classification:'safely handled external failure',
      observation:'Empty assistant text was retained and bounded recovery was used in the same revision.',trace:trace.file,label:attempt.label});
  }
  assert.equal(matched.size,traces.length);assert.equal(report.provider,'nvidia-diffusiongemma');
  assert.equal(report.model,'google/diffusiongemma-26b-a4b-it');
  const byRole=Object.fromEntries(['planner','worker','verifier','comparator'].map(role=>[role,traces.filter(trace=>trace.identity.role===role).length]));
  return {sdkAttempts:attempts.length,capturedSessions:traces.length,byRole,providerRequests:requests.length,
    httpResponsesAvailable:requests.filter(request=>request.responseStatus!==null).length,
    httpStatuses:[...new Set(requests.map(request=>request.responseStatus))],
    provider:report.provider,model:report.model,scope:'payload callbacks bind actual initial input; not complete server processing'};
});

await inspect('every worker received its own tree shared plan and exact task, with own-parent lineage',async()=>{
  const workers=[];
  for(const tree of report.trees){
    assert.deepEqual(tree.branches.map(branch=>branch.id),['A','B','C','D']);
    assert.ok(tree.branches.every(branch=>branch.revisions.length<=3));
    const plans=tree.plan.assignments.map(({branch,...plan})=>JSON.stringify(plan));
    assert.equal(new Set(plans).size,1);
    const plannerAttempts=tree.plannerRepairAttempts.length?tree.plannerRepairAttempts:tree.plannerAttempts;
    const plannerTrace=matched.get(plannerAttempts.at(-1));assert.ok(plannerTrace);
    const rawPlan=tree.plannerRepair||tree.plannerResponse;
    assert.equal(lastText(plannerTrace),rawPlan.trim());
    const assignment=responseObject(rawPlan).assignment;
    assert.equal(plans[0],JSON.stringify({strategy:assignment.strategy.trim(),instruction:assignment.instruction.trim(),focus:assignment.focus.map(value=>value.trim())}));
    for(const branch of tree.branches){
      let parent=branch.seed;
      for(const [index,revision]of branch.revisions.entries()){
        assert.equal(revision.id,branch.id+(index+1));assert.equal(revision.uid,tree.id+'/'+revision.id);
        assert.equal(revision.parentRevisionId,parent.id);assert.equal(revision.parentRevisionUid,parent.uid);
        assert.equal(revision.parentArtifactSha256,parent.artifactSha256);assert.equal(revision.workspaceContinuityVerified,true);
        for(const attempt of revision.workerAttempts){
          const trace=matched.get(attempt);if(!trace)continue;
          const prompt=firstUser(trace.requests[0]),taskMarker='\nTASK:\n',planMarker='\nSHARED SOLUTION PLAN:\n',summaryMarker='\nTREE PLAN SUMMARY:\n';
          const taskStart=prompt.indexOf(taskMarker),planStart=prompt.indexOf(planMarker),summaryStart=prompt.indexOf(summaryMarker);
          assert.ok(taskStart>=0&&planStart>taskStart&&summaryStart>planStart);
          assert.equal(prompt.slice(taskStart+taskMarker.length,planStart),report.task);
          assert.equal(prompt.slice(planStart+planMarker.length,summaryStart),plans[0]);
          assert.equal(trace.identity.tree,tree.id);assert.equal(trace.identity.branch,branch.id);assert.equal(trace.identity.revision,revision.id);
          workers.push({label:attempt.label,revisionUid:revision.uid,planSha256:sha(plans[0]),taskSha256:report.taskSha256});
        }
        if(index>0){assert.equal(revision.memoryReceipt.suppliedRevisionId,parent.id);
          assert.deepEqual(revision.memoryReceipt.siblingHistoriesOmitted,['A','B','C','D'].filter(id=>id!==branch.id));}
        parent=revision;
      }
    }
  }
  return {workerSessions:workers.length,workers,taskEquality:true,planEquality:'within each completed tree',ownParentLineage:true};
});

await inspect('each completed tree had four terminal branches before final board and selection',async()=>{
  const ordering=[];
  for(const tree of report.trees.filter(tree=>tree.boardFinalized)){
    const terminal=events.map((event,index)=>({...event,index})).filter(event=>event.type==='branch_end'&&event.treeId===tree.id);
    assert.equal(terminal.length,4);assert.deepEqual(terminal.map(event=>event.branchId).sort(),['A','B','C','D']);
    assert.ok(tree.branches.every(branch=>['SOLVED','STAGNATED','FAILED','INTERRUPTED','DEAD_END'].includes(branch.status)));
    const board=events.findIndex(event=>event.type==='evidence_board_finalized'&&event.treeId===tree.id);
    const comparison=events.findIndex(event=>event.type==='tree_comparison_started'&&event.treeId===tree.id);
    const conclusion=events.findIndex(event=>event.type==='tree_comparison_completed'&&event.treeId===tree.id);
    assert.ok(Math.max(...terminal.map(event=>event.index))<board);assert.ok(conclusion>board);
    if(comparison>=0)assert.ok(board<comparison&&comparison<conclusion);
    ordering.push({treeId:tree.id,eventIndexesAreZeroBased:true,terminal:terminal.map(event=>({branch:event.branchId,index:event.index,status:event.status})),boardIndex:board,
      comparisonStartIndex:comparison<0?null:comparison,selectionConclusionIndex:conclusion});
  }
  return ordering;
});

await inspect('qualified pool binds exact current-final files, executable checks, and fresh independent ACCEPT',async()=>{
  assert.equal(await fingerprint(report.check.files),report.check.sha256);
  assert.equal(sha(await readFile(path.join(report.check.files,'check.py'))),invocation.inputs['checks/check.py']);
  const pools=[];
  for(const tree of report.trees.filter(tree=>tree.boardFinalized)){
    const pool=tree.branches.filter(branch=>gate(tree,branch,branch.revisions.at(-1)))
      .map(branch=>({branch,revision:branch.revisions.at(-1)})).sort((a,b)=>a.revision.artifactSha256.localeCompare(b.revision.artifactSha256)||a.revision.uid.localeCompare(b.revision.uid));
    qualified.set(tree.id,pool);
    const expected=pool.map(({revision},index)=>({candidateId:'candidate-'+(index+1),revisionUid:revision.uid,
      artifactSha256:revision.artifactSha256,checksSha256:revision.checks.checksSha256}));
    assert.equal(tree.comparisonInput.task,report.task);assert.equal(tree.comparisonInput.taskSha256,report.taskSha256);
    assert.equal(tree.comparisonInput.checksSha256,report.check.sha256);assert.equal(tree.selection.inputSha256,sha(canonical(tree.comparisonInput)));
    assert.deepEqual(tree.selection.candidates,expected);
    for(const [index,{branch,revision}]of pool.entries()){
      const candidate=tree.comparisonInput.candidates[index];
      assert.equal(await fingerprint(revision.workspace),revision.artifactSha256);assert.equal(candidate.snapshot,await snapshot(revision.workspace));
      assert.deepEqual(candidate.checks,{status:'PASS',exitCode:0,stdout:revision.checks.stdout,stderr:revision.checks.stderr});
      assert.equal(revision.checks.stdout,'PASS 14/14\n');
      const finalReview=revision.verifierAttempts.at(-1),trace=matched.get(finalReview);
      assert.ok(trace,'fresh accepted revision has no matched verifier request');
      assert.ok(firstUser(trace.requests[0]).includes(candidate.snapshot));
      // revision.verifier deliberately preserves the initial askPi text. A separate format retry
      // supplies the final parsed verdict; validate both traces without equating their raw strings.
      const initialLabel=tree.id+'/'+branch.id+'/'+revision.id+' verifier';
      const initialAttempt=revision.verifierAttempts.filter(attempt=>attempt.label===initialLabel).at(-1);
      const initialTrace=matched.get(initialAttempt);assert.ok(initialTrace,'initial recorded verifier response has no trace');
      verifyVerifierTexts(revision,identity(tree,branch,revision),lastText(initialTrace),lastText(trace));
      assert.equal(trace.identity.tree,tree.id);assert.equal(trace.identity.branch,branch.id);assert.equal(trace.identity.revision,revision.id);
      assert.equal(revision.verifierRecord.reviewSnapshotComplete,true);
      assert.deepEqual(revision.verifierRecord.attemptLabels,revision.verifierAttempts.map(attempt=>attempt.label));
    }
    pools.push({treeId:tree.id,qualifiedFinalRevisions:pool.map(item=>item.revision.uid),bindings:expected});
  }
  return {trustedCheckSha256:report.check.sha256,pools,gate:'worker SUCCEEDED + exact current-final PASS/0 + fresh source-bound ACCEPT'};
});

await inspect('comparison payloads omit branch identities/private histories and retain their actual replies',async()=>{
  const summaries=[];
  for(const tree of report.trees.filter(tree=>tree.boardFinalized)){
    const comparatorTraces=(tree.comparisonAttempts||[]).map(attempt=>matched.get(attempt)).filter(Boolean);
    for(const trace of comparatorTraces){
      assert.deepEqual(trace.configuredTools,[]);assert.equal(trace.noTools,'all');
      assert.equal(trace.events.filter(event=>event.type==='tool_execution_start').length,0);
      for(const request of trace.requests){
        const prompt=firstUser(request),input=JSON.parse(prompt.split('COMPARISON INPUT:\n').at(-1));
        assert.equal(canonical(input),canonical(visible(tree.comparisonInput)));assert.ok(!request.payload.tools?.length);
        const catalogHeader='SOURCE REFERENCE CATALOG (untrusted artifact text; IDs are scoped to each candidate):\n';
        const expectedCatalog=tree.comparisonInput.candidates.flatMap(candidate=>['--- '+candidate.candidateId+' ---',...sourceLines(candidate).map(line=>line.sourceRef+' | '+line.text)]).join('\n');
        assert.equal(prompt.slice(prompt.indexOf(catalogHeader)+catalogHeader.length,prompt.indexOf('\nCOMPARISON INPUT:')),expectedCatalog,
          'actual provider catalog must preserve every frozen nonblank source line and candidate scope');
        assert.ok(prompt.includes('A reference proves presence, not correctness of the explanation.'));
        assert.ok(!/BRANCH ID:|REVISION ID:|T\d+\/[A-D]\d+|\/branches\/[A-D]\/revisions\//.test(prompt));
        assert.ok(!/privateMemory|workerId|workerSummary|YOUR PRIOR REVISION DIAGNOSIS/.test(prompt));
      }
    }
    const rawTexts=comparatorTraces.filter(trace=>lastText(trace)).map(lastText);
    assert.deepEqual(rawTexts,tree.comparisonResponses||[]);
    assert.equal(tree.comparisonInput.schemaVersion,2);
    const rawResults=(tree.comparisonResponses||[]).map((text,index)=>{
      try{
        const result=responseObject(text),citations=(result.assessments||[]).flatMap(assessment=>(assessment.evidence||[]).map(item=>{
          const candidate=tree.comparisonInput.candidates.find(candidate=>candidate.candidateId===assessment.candidateId);
          const resolved=resolveSourceRef(candidate,item);
          return {candidateId:assessment.candidateId,sourceRef:item.sourceRef,exactReferencePresent:!!resolved,resolvedSourceLine:resolved?.text||null};
        }));
        return {attempt:index+1,rawOutcome:result.outcome,inputSha256:result.inputSha256,citations,reason:result.reason,
          diagnoses:result.assessments.map(assessment=>({candidateId:assessment.candidateId,analysis:assessment.analysis})),authority:'untrusted model interpretation'};
      }catch{return {attempt:index+1,parseable:false,authority:'untrusted model output'};}
    });
    if(['WINNER','TIE_REPRESENTATIVE'].includes(tree.selection.kind)){
      const result=validateV2Result(tree.comparisonResult,tree.comparisonInput);
      assert.deepEqual(result,responseObject(tree.comparisonResponses.at(-1)));
      assert.deepEqual(tree.selection.topCandidateIds,result.topCandidateIds);assert.equal(tree.selection.reason,result.reason);
      assert.equal(tree.selection.assessmentAuthority,'model interpretation');
      const selected=tree.comparisonInput.candidates.find(item=>result.topCandidateIds.includes(item.candidateId));
      assert.equal(tree.selection.selectedCandidateId,selected.candidateId);assert.equal(tree.champion.revisionUid,selected.revisionUid);
      assert.equal(tree.champion.sha256,selected.artifactSha256);
    }
    summaries.push({treeId:tree.id,selectionKind:tree.selection.kind,comparisonAttempts:tree.comparisonAttempts.length,
      rawResponses:tree.comparisonResponses.length,reason:tree.selection.reason,assessmentAuthority:tree.selection.assessmentAuthority,rawResults});
    if(tree.selection.kind==='UNKNOWN')nonBlockingAnomalies.push({classification:'safely handled external failure',
      observation:'No supported comparative outcome; independently verified pool retained.',treeId:tree.id,reason:tree.selection.reason});
  }
  return {summaries,sourceClaims:'recorded model interpretations; this inspector does not establish their truth or comparative quality'};
});

await inspect('observed comparison explanations agree with independently inspected actual source',async()=>{
  const review=await json('manual-source-review.json');assert.equal(review.status,'PASS');
  const tree=report.trees.at(-1);assert.equal(review.inputSha256,tree.selection.inputSha256);
  assert.equal(review.observed.outcome,tree.comparisonResult.outcome);assert.deepEqual(review.observed.topCandidateIds,tree.comparisonResult.topCandidateIds);
  assert.equal(review.observed.selectedRevisionUid,tree.champion.revisionUid);
  assert.deepEqual(review.expectedFromSource.pool,tree.comparisonInput.candidates.map(candidate=>candidate.revisionUid));
  assert.equal(review.assessmentReview.length,tree.comparisonInput.candidates.length);
  for(const row of review.assessmentReview){
    const candidate=tree.comparisonInput.candidates.find(candidate=>candidate.candidateId===row.candidateId);assert.ok(candidate);
    assert.equal(row.revisionUid,candidate.revisionUid);assert.equal(row.sourceClaimsSupported,true);
    assert.equal(row.inventedExecutionClaims,false);assert.equal(row.contradictedSourceClaims,false);
    const assessment=tree.comparisonResult.assessments.find(item=>item.candidateId===row.candidateId);
    assert.deepEqual(row.citedLines,assessment.evidence.map(item=>item.sourceRef));
  }
  nonBlockingAnomalies.push(...review.nonBlockingAnomalies);
  unverifiedObservations.push(...review.limitations);
  return {manualReviewSha256:sha(await readFile(path.join(evidence,'manual-source-review.json'))),expected:review.expectedFromSource,observed:review.observed,
    interpretation:'Manually supported observed prose only; exact references do not guarantee factual explanation truth.'};
});

await inspect('verified memory is source-bound PASS plus ACCEPT, with private observations kept unverified',async()=>{
  const verifiedRecords=report.memoryRecords.filter(record=>record.trust==='verified');
  assert.equal(verifiedRecords.length,report.verifiedMemory.length);
  for(const record of report.memoryRecords){
    const {recordSha256,...body}=record;assert.equal(sha(JSON.stringify(body)),recordSha256);
    assert.equal(record.sourceTaskId,report.taskSha256);assert.equal(record.provenance.runId,report.runId);
    assert.equal(sha(record.content),record.contentSha256);
    if(record.scope.kind==='worker')assert.equal(record.trust,'unverified');
  }
  for(const entry of report.verifiedMemory){
    const tree=report.trees.find(tree=>tree.id===entry.treeId);
    const source=(qualified.get(tree.id)||[]).find(item=>item.branch.id===entry.source.branchId&&item.revision.id===entry.source.revisionId);
    assert.ok(source);assert.equal(entry.taskSha256,report.taskSha256);assert.equal(entry.artifactSha256,source.revision.artifactSha256);
    assert.equal(entry.checksSha256,report.check.sha256);assert.equal(entry.checkStatus,'PASS');assert.equal(entry.decision,'ACCEPT');
    const record=verifiedRecords.find(record=>record.id===entry.id);assert.ok(record);
    assert.equal(record.scope.kind,'global');assert.equal(record.recordSha256,entry.memoryRecordSha256);
    assert.equal(record.provenance.revisionUid,source.revision.uid);assert.equal(record.provenance.sourceMemoryId,entry.sourceMemoryId);
    const privateSource=report.memoryRecords.find(item=>item.id===entry.sourceMemoryId);assert.ok(privateSource);
    assert.equal(privateSource.trust,'unverified');assert.equal(record.provenance.sourceMemorySha256,privateSource.recordSha256);
  }
  return {verifiedSolutionEntries:report.verifiedMemory.length,privateUnverifiedRecords:report.memoryRecords.filter(record=>record.scope.kind==='worker').length,
    nativeMemoryToolCalls:traces.flatMap(trace=>trace.events.filter(event=>event.type==='tool_execution_start'&&event.toolName.startsWith('memory_'))).length,
    scope:'source-linked verification claims only; saved memory does not prove later recall or semantic use'};
});

await inspect('public export status, exact identities/hashes, and terminal run STOP agree',async()=>{
  assert.ok(report.trees.length>=1&&report.trees.length<=2);
  const tree=report.trees.at(-1),pool=qualified.get(tree.id)||[];
  if(report.status==='VERIFIED_CANDIDATES'){
    assert.equal(completion.code,0);assert.equal(report.champion,null);assert.equal(tree.champion,null);
    assert.equal(tree.status,'VERIFIED_CANDIDATES');assert.equal(tree.selection.kind,'UNKNOWN');assert.ok(pool.length>=2);
    assert.deepEqual(tree.selection.topCandidateIds,[]);assert.equal(tree.selection.selectedCandidateId,null);
    const expected=pool.map(({branch,revision})=>candidateRecord(tree,branch,revision));
    assert.deepEqual(tree.verifiedCandidates,expected);
    assert.deepEqual(report.verifiedCandidates,expected.map(record=>({...record,workspace:path.join(report.outputDirectory,'verified',tree.id,record.revisionId)})));
    assert.equal(report.coordinator.stopReason,'verified_candidates_champion_undecided');
    assert.deepEqual(report.policyUpdates,[]);assert.deepEqual(report.policyEvaluations,[]);
    await assert.rejects(lstat(path.join(report.outputDirectory,'champion')),{code:'ENOENT'});
  }else if(report.status==='VERIFIED_CANDIDATE'){
    assert.equal(completion.code,0);assert.ok(report.champion);assert.equal(tree.status,'VERIFIED_CHAMPION');
    assert.ok(['WINNER','TIE_REPRESENTATIVE','SOLE_VERIFIED'].includes(tree.selection.kind));
    const selected=pool.find(item=>item.revision.uid===report.champion.revisionUid);assert.ok(selected);
    assert.deepEqual(report.champion,{...tree.champion,workspace:path.join(report.outputDirectory,'champion')});
    assert.equal(tree.champion.selectionSha256,tree.selection.sha256);
    assert.equal(report.coordinator.stopReason,'verified_champion_selected');
    assert.deepEqual(report.verifiedCandidates,[]);
    if(tree.selection.kind==='TIE_REPRESENTATIVE')nonBlockingAnomalies.push({classification:'expected behavior',
      observation:'Export is an administrative tie representative; no unique quality winner is established.'});
  }else{
    assert.ok(['FAILED','NO_VERIFIED_CHAMPION'].includes(report.status));assert.notEqual(completion.code,0);
    assert.equal(report.champion,null);assert.deepEqual(report.verifiedCandidates,[]);
    unverifiedObservations.push('This one preserved live run did not produce a verified public export.');
  }
  for(const exported of exports){
    const source=pool.find(item=>item.revision.uid===exported.revisionUid);assert.ok(source);
    assert.equal(await fingerprint(exported.workspace),source.revision.artifactSha256);assert.equal(exported.sha256,source.revision.artifactSha256);
  }
  if(exports.length){
    const stops=report.coordinator.explorationActions.filter(action=>action.request.type==='STOP'&&action.request.scope==='run');
    assert.equal(stops.length,1);assert.equal(stops[0].request.reason,report.coordinator.stopReason);
    assert.ok(tree.worldReceipt);assert.equal(stops[0].observation.worldSha256,tree.worldReceipt.sha256);
  }
  return {runStatus:report.status,processCode:completion.code,champion:report.champion,
    verifiedCandidates:report.verifiedCandidates,stopReason:report.coordinator.stopReason,treeCount:report.trees.length};
});

await inspect('every public export independently passed visible and frozen withheld executable checks',async()=>{
  const expectedStatus=exports.length?'PASS':'NO_PUBLIC_EXPORTS';
  assert.equal(exportChecks.status,expectedStatus);assert.equal(exportChecks.results.length,2*exports.length);
  assert.equal(sha(await readFile(path.join(evidence,'withheld/check.py'))),invocation.inputs['withheld/check.py']);
  for(const exported of exports){
    for(const suite of ['visible','withheld']){
      const rows=exportChecks.results.filter(result=>result.revisionUid===exported.revisionUid&&result.workspace===exported.workspace&&result.suite===suite);
      assert.equal(rows.length,1,'missing exact export/check result: '+exported.revisionUid+' '+suite);
      const row=rows[0],cases=suite==='visible'?14:5476;
      assert.equal(row.treeId,exported.treeId);assert.equal(row.expectedCases,cases);assert.equal(row.code,0);assert.equal(row.stderr,'');
      assert.equal(row.artifactSha256,exported.sha256);assert.equal(row.beforeSha256,exported.sha256);assert.equal(row.afterSha256,exported.sha256);
      assert.equal(row.stdout,suite==='visible'?'PASS 14/14\n':'PASS 5476/5476 withheld cases and input preservation\n');
      assert.ok(row.command.includes('type=bind,src='+exported.workspace+',dst=/work,readonly'));
      assert.ok(row.command.includes(report.check.imageId));assert.ok(row.command.includes('--read-only'));
      const checkDirectory=suite==='visible'?report.check.files:path.join(evidence,'withheld');
      assert.ok(row.command.includes('type=bind,src='+checkDirectory+',dst=/checks,readonly'));
      assert.equal(await fingerprint(exported.workspace),exported.sha256);
    }
  }
  for(const request of requests)assert.ok(!firstUser(request).includes(path.join(evidence,'withheld')),'withheld checker was supplied to a live prompt');
  return {results:exportChecks.results.map(result=>({revisionUid:result.revisionUid,suite:result.suite,cases:result.expectedCases,artifactSha256:result.artifactSha256})),
    oracle:'sum(5^length, length=0..4)=781 sequences, seven thresholds =>5467; nine independently expected boundary/duplicate/float cases =>5476',
    scope:'saved Docker executions inspected; the inspector does not run checks or assert general correctness'};
});

await inspect('public historical replay completed every recorded tree with exact request witnesses and outcomes',async()=>{
  assert.equal(actionReplay.status,'PASS');assert.equal(actionReplay.mode,'HISTORICAL_ACTION_REPLAY');
  const completedTrees=report.trees.filter(tree=>tree.worldReceipt);
  assert.equal(actionReplay.results.length,completedTrees.length);assert.ok(completedTrees.length>0);
  const inputFields=['scope','promptSha256','promptBytes','cwd','tools','configuredProvider','configuredModel','configuredThinking'];
  const details=[];
  for(const tree of completedTrees){
    const result=actionReplay.results.find(result=>result.treeId===tree.id);assert.ok(result);
    assert.deepEqual(result.worldReceipt,tree.worldReceipt);
    const worldBytes=await readFile(tree.worldReceipt.path),world=JSON.parse(worldBytes),payload=world.payload;
    assert.equal(sha(worldBytes),tree.worldReceipt.sha256);assert.equal(sha(canonical(payload)),world.payloadSha256);
    const expectedContext={schemaVersion:1,runId:report.runId,treeId:tree.id,taskSha256:report.taskSha256,
      runtimeSha256:report.runtimeSha256,policySha256:tree.policySha256,baselineSha256:report.baselineSha256,checksSha256:report.check.sha256};
    assert.deepEqual(result.context,expectedContext);
    const input=JSON.parse(await readFile(result.inputPath,'utf8')),output=JSON.parse(await readFile(result.outputPath,'utf8'));
    assert.deepEqual(input.receipt,tree.worldReceipt);assert.deepEqual(input.context,expectedContext);
    const expectedSteps=payload.tree.explorationActions.map(action=>({request:action.request,
      initialRequestHashes:(action.request.targets||[]).map(target=>{
        const revisionUid=tree.id+'/'+target.branchId+target.nextRevisionIndex;
        const revision=tree.branches.find(branch=>branch.id===target.branchId).revisions.find(revision=>revision.uid===revisionUid);
        const attempt=revision.workerAttempts[0],trace=matched.get(attempt);assert.ok(trace);
        assert.equal(sha(firstUser(trace.requests[0])),attempt.request.promptSha256,'replay witness must match actual initial provider input');
        return {revisionUid,sha256:sha(canonical(Object.fromEntries(inputFields.map(key=>[key,attempt.request[key]]))))};
      })}));
    assert.deepEqual(input.steps,expectedSteps);
    assert.equal(result.code,0);assert.equal(result.signal,null);assert.equal(result.stderr,'');assert.equal(result.error,null);
    assert.equal(result.steps,expectedSteps.length);assert.equal(result.observedSteps,expectedSteps.length);
    for(const field of ['completed','sourceOutcomesMatch','selectionMatches','verifiedCandidatesMatch','usageMatches'])assert.equal(result[field],true,field);
    assert.equal(output.mode,'HISTORICAL_REPLAY');assert.equal(output.transitions.length,expectedSteps.length);
    assert.ok(output.transitions.every(transition=>transition.status==='OBSERVED_EXACT'));
    assert.equal(output.finalView.status,'COMPLETED');assert.equal(output.finalView.acceptedActions,expectedSteps.length);
    const expectedOutcomes=tree.branches.map(branch=>{
      const revision=branch.revisions.at(-1);
      return {branchId:branch.id,status:branch.status,terminalRevisionUid:revision?.uid||branch.seed.uid,
        checkStatus:revision?.checks?.status||null,decision:revision?.verdict?.decision||null,artifactSha256:revision?.artifactSha256||null};
    });
    assert.equal(output.finalView.completion.historicalOnly,true);
    assert.deepEqual(output.finalView.completion.outcomes,expectedOutcomes);
    assert.deepEqual(output.finalView.completion.recordedSelection,tree.selection);
    assert.deepEqual(output.finalView.completion.recordedVerifiedCandidates||[],tree.verifiedCandidates||[]);
    assert.deepEqual(output.finalView.completion.usage,payload.usage);
    const champion=tree.champion?Object.fromEntries(['branchId','revisionId','revisionUid','sha256','selectionKind','selectionSha256'].map(key=>[key,tree.champion[key]])):null;
    assert.deepEqual(output.finalView.completion.recordedChampion,champion);
    details.push({treeId:tree.id,completedActions:expectedSteps.length,sourceOutcomes:expectedOutcomes,
      selectionKind:tree.selection.kind,recordedChampion:champion,recordedVerifiedCandidates:tree.verifiedCandidates||[],recordedUsage:payload.usage});
  }
  return {mode:'historical recorded actions, not another live solve or provider session',trees:details,runSTOP:'outside historical tree replay'};
});

await inspect('historical replay made no new provider/SDK/tool/check calls and preserved evidence bytes',async()=>{
  assert.equal(replayEvidence.status,'PASS');assert.equal(replayEvidence.filesUnchanged,true);
  assert.deepEqual(replayEvidence.before,replayEvidence.after);assert.deepEqual(replayEvidence.guardEvents,[]);
  assert.equal(replayEvidence.newProviderRequests,0);assert.equal(replayEvidence.traceCountBefore,traces.length);
  assert.equal(replayEvidence.traceCountAfter,traces.length);
  const guardLog=await readFile(path.join(evidence,'historical/guard.jsonl'),'utf8');assert.equal(guardLog,'');
  const guard=await readFile(path.join(evidence,'guard-replay.mjs'),'utf8'),launcher=await readFile(path.join(evidence,'replay-live.mjs'),'utf8');
  const forbiddenSdk=await readFile(path.join(evidence,'forbidden-sdk.mjs'),'utf8');
  assert.ok(guard.includes("globalThis.fetch=block('fetch')"));assert.ok(guard.includes("'spawn'"));
  assert.ok(guard.includes("['http',http],['https',https]"));assert.ok(forbiddenSdk.includes('Historical replay must not import Pi SDK'));
  assert.ok(launcher.includes("PI_SWARM_SDK_MODULE:path.join(evidence,'forbidden-sdk.mjs')"));
  assert.ok(launcher.includes("'--import',path.join(evidence,'guard-replay.mjs')"));
  const observedFiles=new Set();
  for(const [file,digest]of Object.entries(replayEvidence.after)){
    const resolved=path.isAbsolute(file)?file:path.join(root,file);
    assert.equal(sha(await readFile(resolved)),digest,file);observedFiles.add(resolved);
  }
  for(const required of [path.join(root,'pi_swarm.mjs'),path.join(evidence,'run/run.json'),path.join(evidence,'run/events.jsonl'),
    ...report.trees.filter(tree=>tree.worldReceipt).map(tree=>tree.worldReceipt.path),...traceNames.map(name=>path.join(evidence,'trace',name))]){
    assert.ok(observedFiles.has(required),'replay before/after omitted required evidence: '+required);
  }
  return {unchangedFiles:observedFiles.size,traceCountBefore:replayEvidence.traceCountBefore,traceCountAfter:replayEvidence.traceCountAfter,
    newProviderRequests:0,guardEvents:[],scope:'recorded replay subprocess guard plus independent byte/hash recount; no new live execution'};
});

await inspect('available SDK token/tool/elapsed and billing measurements remain honest',async()=>{
  const tools=traces.flatMap(trace=>trace.events.filter(event=>event.type==='tool_execution_start'));
  assert.equal(report.usage.toolCalls,tools.length);assert.equal(attempts.reduce((sum,attempt)=>sum+attempt.toolCalls,0),tools.length);
  assert.ok(attempts.every(attempt=>Number.isFinite(attempt.elapsedMs)&&attempt.elapsedMs>=0));
  assert.equal(report.usage.costUsd,0);assert.equal(report.usage.costSource,'user-confirmed free NVIDIA NIM access');
  const available=attempts.filter(attempt=>Number.isSafeInteger(attempt.usage?.tokens?.total));
  const measuredSubtotal=available.reduce((sum,attempt)=>sum+attempt.usage.tokens.total,0);
  const sdkRows=traces.flatMap(trace=>trace.events.filter(event=>event.type==='message_end').map(event=>event.message.usage));
  const providerRows=requests.flatMap(request=>request.chunks.filter(chunk=>chunk.usage).map(chunk=>chunk.usage));
  if(available.length===attempts.length){
    assert.equal(report.usage.tokens.total,measuredSubtotal);
    assert.ok(sdkRows.every(row=>Number.isSafeInteger(row?.totalTokens)));
    assert.equal(sdkRows.reduce((sum,row)=>sum+row.totalTokens,0),measuredSubtotal);
    if(providerRows.length===requests.length){
      assert.equal(providerRows.reduce((sum,row)=>sum+row.total_tokens,0),measuredSubtotal);
      assert.equal(providerRows.reduce((sum,row)=>sum+row.prompt_tokens,0),sdkRows.reduce((sum,row)=>sum+row.input,0));
      assert.equal(providerRows.reduce((sum,row)=>sum+row.completion_tokens,0),sdkRows.reduce((sum,row)=>sum+row.output,0));
    }
  }
  else{assert.equal(report.usage.tokens.total,null);unverifiedObservations.push('At least one SDK attempt lacks complete measured token usage; aggregate tokens remain null.');}
  return {sdkAttempts:attempts.length,providerRequests:requests.length,availableTokenAttempts:available.length,sdkUsageRows:sdkRows.length,providerUsageRows:providerRows.length,
    totalTokens:report.usage.tokens.total,measuredAttemptSubtotal:measuredSubtotal,
    nativeToolCalls:tools.length,toolNames:tools.reduce((counts,item)=>(counts[item.toolName]=(counts[item.toolName]||0)+1,counts),{}),
    sdkAttemptElapsedSumMs:attempts.reduce((sum,item)=>sum+item.elapsedMs,0),launcherWallMs:completion.wallMs,
    costUsd:0,costSource:report.usage.costSource,providerMeasuredCost:null,
    note:'Concurrent attempt times overlap. SDK attempts and provider requests differ. Default zero provider prices are not measured billing.'};
});

const inputDigests={};
for(const file of ['run/run.json','run/events.jsonl','before.json','invocation.json','completion.json','action-replay.json','export-checks.json',
  'replay-before-after.json','runtime-executed.mjs','manual-source-review.json',...traceNames.map(name=>'trace/'+name)])inputDigests[file]=sha(await readFile(path.join(evidence,file)));
unverifiedObservations.push('One task cannot establish general swarm safety, speed, comparison reliability, provider-session reproduction, or paper fidelity.',
  'Saved payload callbacks and streams do not prove absence of every external host intervention; workspace copies are not OS security sandboxes.');
const inspection={schemaVersion:1,status:checks.every(check=>check.status==='PASS')?'PASS':'FAIL',
  scope:'Independent saved-artifact/protocol inspection; no new provider, SDK, Docker or Python calls by this inspector',
  claim:'PASS means the observed single run and saved replay/check evidence satisfy the frozen contract; model explanation truth is not established.',
  liveOutcome:report.status,championExported:!!report.champion,verifiedCandidateExports:report.verifiedCandidates.length,
  supportedComparativeOutcome:report.trees.some(tree=>['WINNER','TIE_REPRESENTATIVE'].includes(tree.selection?.kind)),
  checks,inputDigests,nonBlockingAnomalies,unverifiedObservations};
await writeFile(path.join(evidence,'inspection.json'),JSON.stringify(inspection,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({status:inspection.status,checks:checks.length,failed:checks.filter(check=>check.status==='FAIL'),
  liveOutcome:inspection.liveOutcome,championExported:inspection.championExported,verifiedCandidateExports:inspection.verifiedCandidateExports}));
if(inspection.status!=='PASS')process.exitCode=1;
