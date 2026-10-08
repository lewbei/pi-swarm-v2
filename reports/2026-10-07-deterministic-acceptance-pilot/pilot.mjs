// Supporting pilot only. Cold sessions and exact parser/recovery retained from prior fixed harness.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {lstat,mkdir,mkdtemp,readFile,readdir,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import vm from 'node:vm';
const folder=path.dirname(fileURLToPath(import.meta.url)),root=path.resolve(folder,'../..');
const provider='nvidia-diffusiongemma',modelId='google/diffusiongemma-26b-a4b-it';
const frozenFile=path.join(folder,'frozen.json'),output=path.join(folder,'live');
const hash = value => createHash('sha256').update(value).digest('hex');
const fileHash = async file => hash(await readFile(file));
const once = (file, value) => writeFile(file, JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
let secrets = Object.entries(process.env).filter(([name, value]) => /API_KEY|TOKEN|PASSWORD|SECRET/i.test(name) && value?.length >= 8).map(([, value]) => value);
const redact = value => secrets.reduce((text, secret) => text.split(secret).join('[REDACTED_SECRET]'), String(value));
const safe = value => JSON.parse(redact(JSON.stringify(value)));
async function fingerprint(directory) {
  const digest = createHash('sha256');
  async function visit(currentDirectory) {
    for (const name of (await readdir(currentDirectory)).sort()) {
      const file = path.join(currentDirectory, name), info = await lstat(file);
      digest.update(JSON.stringify([path.relative(directory, file), info.mode & 0o777,
        info.isDirectory() ? 'dir' : 'file', info.isFile() ? info.size : 0]) + '\n');
      if (info.isDirectory()) await visit(file);
      else if (info.isFile()) digest.update(await readFile(file));
      else throw new Error('Unsupported non-regular frozen input: ' + file);
    }
  }
  await visit(directory); return digest.digest('hex');
}

function messageText(message) {
  if (typeof message.content === 'string') return message.content;
  assert.ok(Array.isArray(message.content) && message.content.length === 1
    && message.content[0].type === 'text' && typeof message.content[0].text === 'string');
  return message.content[0].text;
}

function between(source, begin, end) {
  const start = source.indexOf(begin), finish = source.indexOf(end, start + begin.length);
  assert.ok(start >= 0 && finish > start, 'Unsupported runtime layout for ' + begin);
  return source.slice(start, finish);
}

function builder(source, context, prefixOnly = false) {
  const begin = source.indexOf('const reviewPrompt = [\n');
  const end = source.indexOf(prefixOnly ? '    "TASK:", task,' : '  ].join("\\n");', begin);
  assert.ok(begin >= 0 && end > begin, 'Unsupported inline verifier prompt layout');
  const expression = source.slice(begin + 'const reviewPrompt = '.length, end)
    + (prefixOnly ? '].join("\\n")' : '  ].join("\\n")');
  return vm.runInNewContext(expression, context, { timeout: 1000 });
}

function parser(source) {
  const json = between(source, 'function parseJsonReply(', '\nfunction parseBranchPlan(');
  const verdict = between(source, 'function reviewBody(', '\nconst BRANCH_IDS =');
  const recovery = between(source, '    if (revision.verdict.formatError && !revision.verdict.ambiguous)', '\n    if (!snapshot.complete');
  return { json, verdict, recovery, functions: vm.runInNewContext(json + '\n' + verdict + '\n({ reviewBody, exactVerdictFrom })') };
}



async function freeze() {
 const start=JSON.parse(await readFile(path.join(folder,'starting-state.json'),'utf8'));
 const basis=JSON.parse(await readFile(path.join(folder,'basis.json'),'utf8'));
 for(const[name,expected]of Object.entries(basis.files))assert.equal(await fileHash(path.join(folder,name)),expected,'Pre-implementation basis changed: '+name);
 assert.equal(await fileHash(path.join(root,'pi_swarm.mjs')),start.runtimeSha256);
 assert.equal(await fileHash(path.join(folder,'before/pi_swarm.mjs')),start.runtimeSha256);
 assert.equal(await fileHash(start.sdkEntry),start.sdkEntrySha256);
 const executable=JSON.parse(await readFile(path.join(folder,'executable.json'),'utf8'));
 assert.equal(executable.status,'PASS');
 const prior=JSON.parse(await readFile(path.join(root,'reports/2026-10-07-verifier-format-pilot/frozen.json'),'utf8'));
 const cases=[];
 const priorSettingsFile=path.join(root,'reports/2026-10-07-verifier-format-pilot/live/Q1-current-1.json');
 const priorSettings=JSON.parse(await readFile(priorSettingsFile,'utf8'));
 const expectedSession={provider,model:modelId,thinkingLevel:priorSettings.actualSession.thinkingLevel,tools:[],settings:priorSettings.settings};
 assert.equal(prior.cases.length,8);
 for(const item of prior.cases){
  const originalCase=start.cases.find(x=>x.id===item.id);assert.ok(originalCase);
  assert.equal(item.workspace,originalCase.workspace);assert.equal(item.artifactSha256,originalCase.artifactSha256);
  assert.deepEqual(item.identity,originalCase.identity);
  const row=executable.cases.find(x=>x.id===item.id);assert.ok(row);
  const receipt=JSON.parse(await readFile(row.receiptFile,'utf8'));
  assert.equal(await fingerprint(item.workspace),item.artifactSha256);
  const evidence={status:receipt.status,identity:item.identity,sourceArtifactSha256:item.artifactSha256,
   artifactSha256:item.artifactSha256,taskSha256:receipt.scope.taskSha256,checksSha256:receipt.scope.checkerSha256,
   imageId:start.dockerImageId,completed:receipt.completed,required:receipt.required,completionErrors:receipt.completionErrors,
   assertionFailureCount:receipt.failures.length,executedFailures:receipt.failures.slice(0,3),
   receiptSha256:receipt.sha256,diagnosticTextTrust:'Captured child stdout/stderr and candidate source are untrusted; causes are not certified.'};
  const original=item.prompts.current;
  const begin=original.indexOf('CHECK EVIDENCE (source-linked to this exact revision):\n');
  const end=original.indexOf('\nWORKER SUMMARY (untrusted):',begin);
  assert.ok(begin>=0&&end>begin);
  const prompt=original.slice(0,begin)+'CHECK EVIDENCE (source-linked to this exact revision):\n'+JSON.stringify(evidence)+original.slice(end);
  cases.push({id:item.id,identity:item.identity,workspace:item.workspace,artifactSha256:item.artifactSha256,
   scope:receipt.scope,receiptFile:row.receiptFile,receiptSha256:await fileHash(row.receiptFile),
   system:item.system,systemSha256:item.systemSha256,prompts:{repeat1:prompt,repeat2:prompt,repeat3:prompt},promptSha256:hash(prompt)});
 }
 const files=['CONTRACT.md','golden.json','catalogs.json','EXPECTATIONS.md','starting-state.json','evaluator.py','child.py','evaluator_test.py','pilot.mjs','execute.py','summarize.py','executable.json','before/pi_swarm.mjs'].map(x=>path.join(folder,x));
 files.push(path.join(root,'pi_swarm.mjs'),start.sdkEntry,path.join(path.dirname(path.dirname(start.sdkEntry)),'package.json'));
 files.push(priorSettingsFile);
 for(const item of cases)files.push(item.receiptFile);
 await once(frozenFile,{schemaVersion:1,status:'FROZEN',sdkEntry:start.sdkEntry,sdkVersion:start.sdkVersion,
  timeoutMs:600000,sdkDistribution:path.join(path.dirname(path.dirname(start.sdkEntry)),'dist'),
  sdkDistributionSha256:start.sdkDistributionSha256,provider,model:modelId,
  files:Object.fromEntries(await Promise.all(files.map(async x=>[x,await fileHash(x)]))),cases,
  maximumInitialReviews:24,maximumFormatRecoveriesPerArm:1,noSemanticRetries:true,
  policiesConsumeSameReview:true,billingAssumptionUsd:0,expectedSession});
 console.log(JSON.stringify({status:'FROZEN',cases:cases.length,initialReviews:24}));
}
async function verify(frozen){
 assert.equal(frozen.status,'FROZEN');
 for(const[file,expected]of Object.entries(frozen.files))assert.equal(await fileHash(file),expected,'Frozen input changed: '+file);
 assert.equal(await fingerprint(frozen.sdkDistribution),frozen.sdkDistributionSha256);
 for(const item of frozen.cases)assert.equal(await fingerprint(item.workspace),item.artifactSha256);
}
async function run() {
  const frozen = JSON.parse(await readFile(frozenFile, 'utf8')); await verify(frozen);
  const source = await readFile(path.join(folder, 'before/pi_swarm.mjs'), 'utf8'), parsed = parser(source).functions;
  const env = { ...process.env, PI_PROVIDER: '', PI_MODEL: '' };
  const configuration = vm.runInNewContext(between(source, 'async function loadDotEnv()', '\nfunction within(') + '\n({ loadDotEnv, configureDiffusionGemma })', {
    process: { env }, readFile, path, mkdtemp, tmpdir, rm,
    writeFile: async (file, data, options) => { const value = JSON.parse(data); value.providers[provider].apiKey = 'NVIDIA_API_KEY'; await writeFile(file, JSON.stringify(value), options); },
    DIFFUSIONGEMMA_PROVIDER: provider, DIFFUSIONGEMMA_MODEL: modelId,
  });
  await configuration.loadDotEnv(); assert.ok(env.NVIDIA_API_KEY, 'NVIDIA_API_KEY is missing');
  secrets = [...secrets, ...Object.entries(env).filter(([name, value]) => /API_KEY|TOKEN|PASSWORD|SECRET/i.test(name) && value?.length >= 8).map(([, value]) => value)];
  await mkdir(output); // Create-only experiment marker precedes any SDK session.
  await once(path.join(output, 'started.json'), { manifestSha256: await fileHash(frozenFile), startedAt: new Date().toISOString(),
    order: [1,2,3].flatMap(repeat => frozen.cases.map(item => ({ caseId: item.id, arm: 'repeat' + repeat }))), maximumInitialReviews: 24, maximumFormatRecoveriesPerArm: 1 });
  const configDir = await configuration.configureDiffusionGemma(); assert.ok(configDir);
  let sessionContract = null;
  try {
    const sdk = await import(pathToFileURL(frozen.sdkEntry).href);
    async function ask(item, arm, attempt, prompt) {
      await verify(frozen);
      const result = { caseId: item.id, arm, logicalAttempt: attempt, kind: attempt === 1 ? 'initial' : 'format_recovery', status: 'PREPARED',
        startedAt: new Date().toISOString(), events: [], requests: [], response: null, toolCalls: 0,
        inputReceipt: { scope: 'session.prompt input', promptSha256: hash(prompt), promptBytes: Buffer.byteLength(prompt), systemSha256: item.systemSha256,
          cwd: item.workspace, tools: [], noTools: 'all', configuredProvider: provider, configuredModel: modelId, submitted: false },
        transportHttpRequests: null, transportReason: 'Observed streamSimple invocations do not count HTTP transport retries' };
      let session, unsubscribe, timer, heartbeat, outputBytes = 0, outputLimited = false; const began = Date.now();
      try {
        const modelRuntime = await sdk.ModelRuntime.create({ authPath: path.join(configDir, 'auth.json'), modelsPath: path.join(configDir, 'models.json'), refreshOnCreate: false });
        await modelRuntime.setRuntimeApiKey(provider, env.NVIDIA_API_KEY);
        const model = modelRuntime.getModel(provider, modelId); assert.ok(model);
        const originalStream = modelRuntime.streamSimple.bind(modelRuntime);
        modelRuntime.streamSimple = (target, context, options = {}) => {
          const request = { provider: target.provider, model: target.id, api: target.api, payload: null, providerUsage: [], responseStatus: null, chunks: [] }; result.requests.push(request);
          return originalStream(target, context, { ...options,
            onPayload: async (payload, targetModel) => { const replacement = await options.onPayload?.(payload, targetModel); request.payload = safe(replacement === undefined ? payload : replacement); return replacement; },
            onResponse: async (response, targetModel) => { request.responseStatus = response.status; await options.onResponse?.(response, targetModel); },
            onProviderStreamEvent: async (chunk, targetModel) => { request.chunks.push(safe(chunk)); if (chunk.usage) request.providerUsage.push(safe(chunk.usage)); await options.onProviderStreamEvent?.(chunk, targetModel); },
          });
        };
        const settingsManager = sdk.SettingsManager.inMemory();
        result.settings = JSON.parse(JSON.stringify({ retry: settingsManager.getRetrySettings(), providerRetry: settingsManager.getProviderRetrySettings() }));
        const resourceLoader = new sdk.DefaultResourceLoader({ cwd: item.workspace, agentDir: configDir, settingsManager,
          noExtensions: true, noSkills: true, noPromptTemplates: true, noThemes: true, noContextFiles: true });
        ({ session } = await sdk.createAgentSession({ cwd: item.workspace, agentDir: configDir, modelRuntime, model, tools: [], noTools: 'all',
          resourceLoader, settingsManager, sessionManager: sdk.SessionManager.inMemory(item.workspace) }));
        assert.equal(session.systemPrompt, item.system); assert.deepEqual(session.getActiveToolNames(), []);
        result.actualSession = { provider: session.model.provider, model: session.model.id, thinkingLevel: session.thinkingLevel, systemSha256: hash(session.systemPrompt), tools: session.getActiveToolNames() };
        const contract = { ...result.actualSession, systemSha256: undefined, settings: result.settings };
        assert.deepEqual(JSON.parse(JSON.stringify(contract)),frozen.expectedSession,'SDK settings differ from frozen baseline');
        if (sessionContract) assert.deepEqual(contract, sessionContract, 'Model/settings changed between arms'); else sessionContract = contract;
        unsubscribe = session.subscribe(event => {
          result.events.push(safe({ type: event.type, attempt: event.attempt, maxAttempts: event.maxAttempts, delayMs: event.delayMs,
            success: event.success, errorMessage: event.errorMessage, toolName: event.toolName, isError: event.isError,
            message: event.type === 'message_end' ? event.message : undefined }));
          if (event.type === 'tool_execution_start') { result.toolCalls++; void session.abort().catch(() => {}); }
          if (event.type === 'message_end') outputBytes += Buffer.byteLength(JSON.stringify(event.message));
          if (outputBytes > 1024 * 1024) { outputLimited = true; void session.abort().catch(() => {}); }
        });
        heartbeat = setInterval(() => console.log(JSON.stringify({ caseId: item.id, arm, attempt, status: 'RUNNING', elapsedMs: Date.now() - began })), 30000);
        result.inputReceipt.submitted = true;
        await Promise.race([session.prompt(prompt), new Promise((_, reject) => { timer = setTimeout(() => { void session.abort().catch(() => {}); reject(new Error('Review attempt timed out')); }, frozen.timeoutMs); })]);
        result.response = redact(session.getLastAssistantText()?.trim() || '');
        assert.equal(outputLimited, false, 'Review output exceeded the runtime size limit');
        assert.equal(result.toolCalls, 0, 'Read-only review attempted a tool call');
        assert.ok(result.response, 'Review returned no assistant text; the fixed pilot permits no extra empty-response retry');
        result.status = 'COMPLETED';
      } catch (error) { result.status = 'FAILED'; result.error = redact(error.message); }
      finally { clearTimeout(timer); clearInterval(heartbeat); unsubscribe?.(); session?.dispose(); }
      result.elapsedMs = Date.now() - began; result.finishedAt = new Date().toISOString();
      result.nativePayloadReceipt = { scope: 'Observed SDK provider payload callback; not an HTTP wire acknowledgment', exactInput: false,
        observedPayloads: result.requests.filter(request => request.payload).length };
      try { result.nativePayloadReceipt.exactInput = result.requests.length > 0 && result.requests.every(request => {
        const messages = request.payload?.messages; return Array.isArray(messages) && messages.length === 2 && messages[0].role === 'system' && messages[1].role === 'user'
          && messageText(messages[0]) === item.system && messageText(messages[1]) === prompt;
      }); } catch (error) { result.nativePayloadReceipt.error = redact(error.message); }
      const rows = result.requests.flatMap(request => request.providerUsage).filter(row => Number.isSafeInteger(row.prompt_tokens) && Number.isSafeInteger(row.completion_tokens)
        && row.prompt_tokens >= 0 && row.completion_tokens >= 0 && row.total_tokens > 0 && row.total_tokens === row.prompt_tokens + row.completion_tokens);
      const complete = result.requests.length > 0 && result.requests.every(request => request.providerUsage.length === 1 && rows.includes(request.providerUsage[0]));
      result.usage = { providerInvocations: result.requests.length, tokens: complete ? rows.reduce((sum, row) => sum + row.total_tokens, 0) : null,
        measuredPositiveTokenSubtotal: rows.reduce((sum, row) => sum + row.total_tokens, 0) || null,
        reason: complete ? null : 'Missing, zero-default or inconsistent native provider usage; SDK usage remains recorded in events',
        providerDetailTokens: { cacheRead: null, cacheWrite: null, reasoning: null, reason: 'Not separately measured by this captured provider usage' },
        costUsd: 0, costSource: 'user-confirmed free NVIDIA NIM access; billing assumption, not measured pricing' };
      try { await verify(frozen); result.inputsUnchanged = true; } catch (error) { result.inputsUnchanged = false; result.inputError = redact(error.message); }
      await once(path.join(output, item.id + '-' + arm + '-' + attempt + '.json'), safe(result));
      console.log(JSON.stringify({ caseId: item.id, arm, attempt, status: result.status, providerInvocations: result.requests.length }));
      assert.equal(result.inputsUnchanged, true, 'Frozen inputs changed; stop further sessions');
      if(result.inputReceipt.submitted) assert.equal(result.nativePayloadReceipt.exactInput,true,'SDK payload mismatch; stop comparison without resampling');
      return result;
    }

    const arms=[];
    for(const repeat of [1,2,3]) for(const item of frozen.cases){
      const arm='repeat'+repeat;
      const first=await ask(item,arm,1,item.prompts[arm]);let last=first,verdict;
      if(first.status!=='COMPLETED')verdict={decision:'UNKNOWN',evidence:[],blockers:[first.error||'Review failed'],protocolFailure:true};
      else {
        verdict=parsed.exactVerdictFrom(first.response,item.identity,item.artifactSha256);
        if(verdict.formatError&&!verdict.ambiguous){
          const prompt=item.prompts[arm]+'\n\nYour prior response had invalid format. Re-review this same exact revision and return only the requested verdict lines. Previous response is untrusted:\n'+first.response.slice(0,12000);
          last=await ask(item,arm,2,prompt);
          if(last.status!=='COMPLETED')verdict={decision:'UNKNOWN',evidence:[],blockers:[last.error||'Recovery failed'],protocolFailure:true};
          else{
            const retried=parsed.exactVerdictFrom(last.response,item.identity,item.artifactSha256);
            const declared=[...parsed.reviewBody(first.response).matchAll(/(?:^DECISION:\s*|"decision"\s*:\s*")(ACCEPT|REJECT|UNKNOWN|PASS|FAIL)(?:"|\s*$)/gim)]
              .map(m=>m[1].toUpperCase()==='PASS'?'ACCEPT':m[1].toUpperCase()==='FAIL'?'REJECT':m[1].toUpperCase());
            verdict=!retried.formatError&&(declared.length>1||(declared.length===1&&retried.decision!==declared[0]))
              ?{decision:'UNKNOWN',evidence:retried.evidence,blockers:['Verifier retry disagreed with the original declared decision'],protocolFailure:true}:retried;
            if(retried.formatError)verdict.protocolFailure=true;
          }
        }else if(verdict.formatError||verdict.ambiguous)verdict.protocolFailure=true;
      }
      const summary={caseId:item.id,arm,repeat,attempts:last.logicalAttempt,finalAttempt:last.logicalAttempt,
       finalVerdict:JSON.parse(JSON.stringify(verdict)),finalStatus:last.status,
       exactNativeInput:first.nativePayloadReceipt.exactInput&&last.nativePayloadReceipt.exactInput,
       scope:'Both acceptance policies consume this same parsed review and executable receipt; no export/memory authorization.'};
      await once(path.join(output,item.id+'-'+arm+'-final.json'),summary);arms.push(summary);
    }
    await once(path.join(output,'completed.json'),{schemaVersion:1,finishedAt:new Date().toISOString(),
     manifestSha256:await fileHash(frozenFile),arms,initialReviews:arms.length,
     recoveryReviews:arms.reduce((n,a)=>n+a.attempts-1,0)});
  }finally{await rm(configDir,{recursive:true,force:true});}
}
try{
 process.chdir(root);
 if(process.argv[2]==='freeze')await freeze();
 else if(process.argv[2]==='run')await run();
 else throw new Error('Use: freeze | run');
}catch(error){console.error(redact(error.stack||error.message));process.exitCode=1;}
