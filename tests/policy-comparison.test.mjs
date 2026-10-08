import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";
import os from "node:os";
import { pathToFileURL } from "node:url";
import { test } from "node:test";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const fixture = path.join(root, "tests/fixtures/historical-replay");
const file = path.join(fixture, "world.json");
const script = path.join(root, "pi_swarm.mjs");
const api = await import(pathToFileURL(script));
const raw = await readFile(file);
const world = JSON.parse(raw);
const payload = world.payload;
const actions = payload.tree.explorationActions;
const capturedReceipt = JSON.parse(await readFile(path.join(fixture, "receipt.json"), "utf8"));
const receipt = { ...capturedReceipt, path: file };
// Independent D2 receipt captured before D3/D4: never derive this anchor from the world.
const capturedSha256 = "5ea91e00b46d6107e61ac113036f8d235180514bcf13344a1c4451a06e349332";
const sha256 = value => createHash("sha256").update(value).digest("hex");
function canonical(value) {
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (value && typeof value === "object") return "{" + Object.keys(value).sort()
    .map(key => JSON.stringify(key) + ":" + canonical(value[key])).join(",") + "}";
  return JSON.stringify(value);
}
const context = { schemaVersion: 1, runId: payload.runId, treeId: payload.treeId,
  taskSha256: payload.taskSha256, runtimeSha256: payload.runtimeSha256,
  policySha256: payload.policy.sha256, baselineSha256: payload.baselineSha256,
  checksSha256: payload.check.sha256 };
const inputFields = ["scope", "promptSha256", "promptBytes", "cwd", "tools",
  "configuredProvider", "configuredModel", "configuredThinking"];
function steps(source = payload) {
  return source.tree.explorationActions.map(action => ({
    request: structuredClone(action.request),
    initialRequestHashes: (action.request.targets || []).map(target => {
      const revisionUid = source.treeId + "/" + target.branchId + target.nextRevisionIndex;
      const revision = source.tree.branches.find(branch => branch.id === target.branchId)
        .revisions.find(item => item.uid === revisionUid);
      const recorded = revision.workerAttempts[0].request;
      return { revisionUid,
        sha256: sha256(canonical(Object.fromEntries(inputFields.map(key => [key, recorded[key]])))) };
    }),
  }));
}
const fullCandidate = () => ({ schemaVersion: 1, id: "copied-historical-policy", revision: 1,
  steps: steps() });

async function withWorld(mutate, check) {
  const directory = await mkdtemp(path.join(os.tmpdir(), "pi-swarm-comparison-test-"));
  const changed = structuredClone(world);
  mutate(changed);
  changed.payloadSha256 = sha256(canonical(changed.payload));
  const bytes = canonical(changed) + "\n";
  const changedFile = path.join(directory, "world.json");
  const changedReceipt = { ...receipt, path: changedFile, payloadSha256: changed.payloadSha256,
    sha256: sha256(bytes) };
  try {
    await writeFile(changedFile, bytes);
    return await check({ file: changedFile, receipt: changedReceipt, world: changed, directory });
  } finally { await rm(directory, { recursive: true, force: true }); }
}

function rehashActions(changed) {
  let previous = null;
  for (const action of changed.payload.tree.explorationActions) {
    const { sha256: oldObservation, ...observation } = action.observation;
    action.observation.sha256 = sha256(canonical(observation));
    action.request.observationSha256 = action.observation.sha256;
    action.previousReceiptSha256 = previous;
    const { sha256: oldReceipt, ...body } = action;
    action.sha256 = sha256(canonical(body));
    previous = action.sha256;
  }
}

async function runScript(directory, args) {
  return await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [script, ...args], {
      cwd: directory, env: { PATH: "", PI_SWARM_SDK_MODULE: "/not-installed/comparison-sdk.mjs",
        PI_SWARM_CHECK: "/not-present/comparison-check.json", PI_SWARM_MAX_TREES: "invalid",
        PI_SWARM_MAX_ROUNDS: "conflict", PI_SWARM_MAX_EXPANSIONS: "invalid",
        PI_SWARM_MAX_STAGNANT_EXPANSIONS: "invalid" },
    });
    let stdout = "", stderr = "";
    child.stdout.on("data", chunk => { stdout += chunk; });
    child.stderr.on("data", chunk => { stderr += chunk; });
    child.on("error", reject);
    child.on("close", code => resolve({ code, stdout, stderr }));
  });
}

async function runCli(directory, mode, input, outputName = "comparison.json", worldFile = file, extraArgs = []) {
  const inputFile = path.join(directory, "input.json");
  const outputFile = path.isAbsolute(outputName) ? outputName : path.join(directory, outputName);
  await writeFile(inputFile, typeof input === "string" ? input : JSON.stringify(input));
  const result = await runScript(directory, [mode, worldFile, inputFile, outputFile, ...extraArgs]);
  return { ...result, outputFile };
}

async function withCliDirectory(check) {
  const directory = await mkdtemp(path.join(os.tmpdir(), "pi-swarm-comparison-cli-"));
  try {
    await writeFile(path.join(directory, ".env"), "PI_SWARM_MAX_TREES=also-invalid\n");
    return await check(directory);
  } finally { await rm(directory, { recursive: true, force: true }); }
}

test("P1: internally reconstructed incumbent and a full copied trace complete with one credit and thirteen attempts", async () => {
  assert.equal(sha256(raw), capturedSha256, "base fixture has the independently captured receipt hash");
  assert.equal(capturedReceipt.sha256, capturedSha256);
  assert.equal(typeof api.compareHistoricalPolicies, "function", "D4 public comparison seam is present");
  const candidate = fullCandidate();
  assert.equal(candidate.steps.length, 7, "independently captured seven-action schedule");
  const report = await api.compareHistoricalPolicies(file, receipt, context, [candidate]);
  assert.equal(report.schemaVersion, 1);
  assert.equal(report.mode, "HISTORICAL_POLICY_COMPARISON");
  assert.equal(report.source.policySha256, context.policySha256);
  assert.equal(report.source.worldSha256, capturedSha256);
  assert.equal(report.traces.length, 2);
  const [incumbent, copy] = report.traces;
  assert.equal(incumbent.role, "incumbent");
  assert.equal(incumbent.trace.id, "fixed-four-branch-v1");
  assert.equal(incumbent.trace.revision, 0);
  assert.deepEqual(incumbent.trace.steps, candidate.steps);
  assert.equal(copy.role, "candidate");
  assert.deepEqual(copy.trace, candidate);
  assert.equal(copy.traceSha256, sha256(canonical(candidate)));
  assert.notEqual(copy.traceSha256, context.policySha256, "trace identity is distinct from recorded source policy");
  for (const trace of report.traces) {
    assert.equal(trace.status, "COMPLETED");
    assert.equal(trace.reason, null);
    assert.equal(trace.acceptedActions, 7);
    assert.equal(trace.finalView.status, "COMPLETED");
    assert.equal(trace.finalView.completion.recordedChampion.revisionUid, "T1/A1");
    assert.deepEqual(trace.score, { verifiedSuccess: 1, recordedSdkAttempts: 13 });
    assert.equal(trace.measurements.recordedSdkAttempts, 13);
    assert.equal(trace.measurements.newModelCalls, 0);
  }
  assert.deepEqual(report.comparison, { conclusion: "EQUIVALENT_SUPPORTED_TRACES",
    comparableCandidates: 1, unscoredCandidates: 0 });
});

test("P2: unsupported, illegal, truncated and extra traces cannot earn cheap success credit", async t => {
  const variants = [
    ["different legal grouping", candidate => {
      candidate.steps[0].request.type = "CONTINUE";
      candidate.steps[0].request.targets = candidate.steps[0].request.targets.slice(0, 1);
      candidate.steps[0].initialRequestHashes = candidate.steps[0].initialRequestHashes.slice(0, 1);
    }, "UNOBSERVED", 0],
    ["different target order", candidate => {
      candidate.steps[0].request.targets.reverse(); candidate.steps[0].initialRequestHashes.reverse();
    }, "UNOBSERVED", 0],
    ["changed initial SDK input", candidate => {
      candidate.steps[0].initialRequestHashes[0].sha256 = "0".repeat(64);
    }, "UNOBSERVED", 0],
    ["missing one input witness", candidate => { candidate.steps[0].initialRequestHashes.pop(); }, "UNOBSERVED", 0],
    ["stale observation is illegal", candidate => {
      candidate.steps[0].request.observationSha256 = "0".repeat(64);
    }, "INVALID_ACTION", 0],
    ["wrong parent is illegal", candidate => {
      candidate.steps[0].request.targets[0].parentRevisionUid = "T1/B0";
    }, "INVALID_ACTION", 0],
    ["empty trace", candidate => { candidate.steps = []; }, "UNOBSERVED", 0],
    ["prefix already exposing a passing A1", candidate => { candidate.steps = candidate.steps.slice(0, 4); }, "UNOBSERVED", 4],
    ["extra step after completion", candidate => { candidate.steps.push(structuredClone(candidate.steps.at(-1))); }, "UNOBSERVED", 7],
  ];
  for (const [name, mutate, status, acceptedActions] of variants) await t.test(name, async () => {
    const candidate = fullCandidate();
    mutate(candidate);
    const report = await api.compareHistoricalPolicies(file, receipt, context, [candidate]);
    assert.equal(report.traces[0].status, "COMPLETED");
    const result = report.traces[1];
    assert.equal(result.status, status);
    assert.equal(result.acceptedActions, acceptedActions);
    assert.equal(result.score, null);
    assert.equal(result.measurements, null);
    assert.equal(report.comparison.conclusion, "NO_COMPARATIVE_EVIDENCE");
    assert.equal(report.comparison.comparableCandidates, 0);
    assert.equal(report.comparison.unscoredCandidates, 1);
    if (acceptedActions === 4) {
      assert.equal(result.finalView.observation.branches[0].head.revisionUid, "T1/A1");
      assert.equal(result.finalView.observation.branches[0].head.checkStatus, "PASS");
      assert.equal(result.finalView.observation.branches[0].head.decision, "ACCEPT");
      assert.equal(result.reason, "trace_ended_before_recorded_completion");
    }
  });
});

test("P2: missing or changed source context gives no comparative evidence", async t => {
  const variants = [["missing", undefined], ["different runtime", { ...context, runtimeSha256: "0".repeat(64) }],
    ["candidate hash cannot replace source policy", { ...context, policySha256: sha256(canonical(fullCandidate())) }]];
  for (const [name, supplied] of variants) await t.test(name, async () => {
    const report = await api.compareHistoricalPolicies(file, receipt, supplied, [fullCandidate()]);
    assert.equal(report.comparison.conclusion, "NO_COMPARATIVE_EVIDENCE");
    for (const trace of report.traces) {
      assert.equal(trace.status, "UNOBSERVED");
      assert.equal(trace.acceptedActions, 0);
      assert.equal(trace.finalView.observation, null);
      assert.equal(trace.finalView.completion, null);
      assert.equal(trace.score, null);
      assert.equal(trace.measurements, null);
    }
  });
});

test("P2: unavailable action history is unobserved rather than an incidental map failure", async t => {
  for (const [name, value] of [["missing", undefined], ["null", null], ["non-array", {}]])
    await t.test(name, async () => withWorld(changed => {
      if (value === undefined) delete changed.payload.tree.explorationActions;
      else changed.payload.tree.explorationActions = value;
    }, async changed => {
      const report = await api.compareHistoricalPolicies(changed.file, changed.receipt, context, [fullCandidate()]);
      for (const trace of report.traces) {
        assert.equal(trace.status, "UNOBSERVED");
        assert.equal(trace.reason, "action_history_not_recorded");
        assert.equal(trace.acceptedActions, 0);
        assert.equal(trace.score, null);
        assert.equal(trace.measurements, null);
      }
      assert.equal(report.comparison.conclusion, "NO_COMPARATIVE_EVIDENCE");
    }));
});

test("P3: success is one champion credit despite two eligible branches and failed-worker passing diagnostics", async () => {
  const report = await api.compareHistoricalPolicies(file, receipt, context, [fullCandidate()]);
  assert.equal(payload.usage.measuredAttempts, 0, "token coverage is not a recorded SDK attempt count");
  assert.deepEqual(payload.tree.branches.map(branch => branch.status), ["SOLVED", "SOLVED", "STAGNATED", "FAILED"]);
  const failed = payload.tree.branches[3].revisions[0];
  assert.equal(failed.workerStatus, "FAILED");
  assert.equal(failed.checks.status, "PASS");
  assert.equal(failed.verdict.decision, "ACCEPT");
  for (const trace of report.traces) {
    assert.deepEqual(trace.score, { verifiedSuccess: 1, recordedSdkAttempts: 13 });
    assert.deepEqual(trace.measurements.attemptsByRole, { planner: 1, worker: 6, verifier: 6 });
    assert.deepEqual(trace.measurements.recordedUsage, payload.usage);
    assert.equal(trace.measurements.recordedUsage.tokens.total, null);
    assert.equal(trace.measurements.recordedUsage.costUsd, null);
    assert.equal(trace.measurements.reason, null);
  }
});

test("P3: final recheck failures cannot earn solution credit from earlier accepted heads", async () => {
  await withWorld(changed => {
    changed.payload.tree.champion = null;
    for (const branch of changed.payload.tree.branches.slice(0, 2)) {
      const revision = branch.revisions.at(-1);
      revision.checks.status = "UNKNOWN";
      revision.checks.error = "Artifact changed after checks";
      revision.status = revision.acceptanceStatus = "REJECTED";
      branch.status = "FAILED";
      branch.reason = "revision artifact changed after its check or review";
    }
  }, async changed => {
    const report = await api.compareHistoricalPolicies(changed.file, changed.receipt, context,
      [{ ...fullCandidate(), steps: steps(changed.world.payload) }]);
    for (const trace of report.traces) {
      assert.equal(trace.status, "COMPLETED");
      assert.equal(trace.finalView.completion.recordedChampion, null);
      assert.deepEqual(trace.score, { verifiedSuccess: 0, recordedSdkAttempts: 13 });
      assert.deepEqual(trace.finalView.completion.outcomes.map(branch => branch.status),
        ["FAILED", "FAILED", "STAGNATED", "FAILED"]);
    }
  });
});

test("P3: planner repairs and failed worker/verifier retries count as historical effort", async () => {
  await withWorld(changed => {
    const tree = changed.payload.tree;
    tree.plannerRepairAttempts.push({ ...structuredClone(tree.plannerAttempts[0]),
      label: "T1 planner repair", status: "FAILED" });
    for (const [key, label] of [["workerAttempts", "worker retry"], ["verifierAttempts", "verifier retry"]]) {
      const revision = tree.branches[0].revisions[0];
      revision[key].push({ ...structuredClone(revision[key][0]), number: 2, label: "T1/A/A1 " + label,
        status: "FAILED", error: "controlled recorded retry failure" });
      if (key === "verifierAttempts") revision.verifierRecord.attemptLabels.push("T1/A/A1 " + label);
    }
  }, async changed => {
    const report = await api.compareHistoricalPolicies(changed.file, changed.receipt, context,
      [{ ...fullCandidate(), steps: steps(changed.world.payload) }]);
    for (const trace of report.traces) {
      assert.equal(trace.status, "COMPLETED");
      assert.deepEqual(trace.score, { verifiedSuccess: 1, recordedSdkAttempts: 16 });
      assert.deepEqual(trace.measurements.attemptsByRole, { planner: 2, worker: 7, verifier: 7 });
      assert.equal(trace.measurements.newModelCalls, 0);
    }
  });
});

test("P3: missing attempt arrays leave completed replay unscored with honest unknown measurements", async t => {
  const variants = [
    ["planner", changed => { delete changed.payload.tree.plannerAttempts; }],
    ["planner repair", changed => { delete changed.payload.tree.plannerRepairAttempts; }],
    ["verifier", changed => { delete changed.payload.tree.branches[2].revisions[0].verifierAttempts; }],
  ];
  for (const [name, mutate] of variants) await t.test(name, async () => withWorld(mutate, async changed => {
    const report = await api.compareHistoricalPolicies(changed.file, changed.receipt, context, [fullCandidate()]);
    for (const trace of report.traces) {
      assert.equal(trace.status, "COMPLETED");
      assert.equal(trace.score, null);
      assert.equal(trace.reason, "historical_attempt_records_unavailable");
      assert.equal(trace.measurements.recordedSdkAttempts, null);
      assert.deepEqual(trace.measurements.attemptsByRole, { planner: null, worker: null, verifier: null });
      assert.equal(trace.measurements.reason, "historical_attempt_records_unavailable");
      assert.equal(trace.measurements.newModelCalls, 0);
      assert.deepEqual(trace.measurements.recordedUsage, changed.world.payload.usage);
    }
    assert.equal(report.comparison.conclusion, "NO_COMPARATIVE_EVIDENCE");
    assert.equal(report.comparison.unscoredCandidates, 1);
  }));
});

test("P3: partial failed revision and empty not-run verifier attempts remain a valid historical trace", async () => {
  await withWorld(changed => {
    const revision = changed.payload.tree.branches[3].revisions[0];
    Object.assign(revision, { artifactSha256: null, checks: null, verdict: null, verifierStatus: "NOT_RUN",
      verifier: null, verifierRecord: null, verifierAttempts: [], reviewArtifactSnapshot: null,
      status: "REJECTED", acceptanceStatus: "REJECTED" });
    for (const action of changed.payload.tree.explorationActions) {
      const head = action.observation.branches[3].head;
      if (head.revisionIndex) Object.assign(head, { artifactSha256: null, checkStatus: null,
        decision: null, verifierStatus: "NOT_RUN" });
      if (action.request.target?.branchId === "D") action.request.target.headArtifactSha256 = null;
    }
    rehashActions(changed);
  }, async changed => {
    const report = await api.compareHistoricalPolicies(changed.file, changed.receipt, context,
      [{ ...fullCandidate(), steps: steps(changed.world.payload) }]);
    for (const trace of report.traces) {
      assert.equal(trace.status, "COMPLETED");
      assert.deepEqual(trace.score, { verifiedSuccess: 1, recordedSdkAttempts: 12 });
      assert.deepEqual(trace.measurements.attemptsByRole, { planner: 1, worker: 6, verifier: 5 });
      assert.equal(trace.finalView.completion.outcomes[3].artifactSha256, null);
      assert.equal(trace.finalView.completion.outcomes[3].status, "FAILED");
    }
  });
});

test("P3: incomplete declared attempt receipts cannot produce a cheaper known historical score", async t => {
  const variants = [
    ["solved nonchampion loses verifier attempts", changed => {
      changed.payload.tree.branches[1].revisions[1].verifierAttempts = [];
    }],
    ["declared planner call loses its attempts", changed => {
      changed.payload.tree.plannerAttempts = [];
    }],
    ["nonchampion verifier labels mismatch recorded attempts", changed => {
      changed.payload.tree.branches[1].revisions[1].verifierRecord.attemptLabels = ["T1/B/B2 foreign verifier"];
    }],
    ["nonchampion deleted retry retains its declared label", changed => {
      changed.payload.tree.branches[1].revisions[1].verifierRecord.attemptLabels.push("T1/B/B2 verifier retry");
    }],
  ];
  for (const [name, mutate] of variants) await t.test(name, async () => withWorld(mutate, async changed => {
    const report = await api.compareHistoricalPolicies(changed.file, changed.receipt, context, [fullCandidate()]);
    for (const trace of report.traces) {
      assert.equal(trace.status, "COMPLETED", "diagnostic replay remains available despite unknown effort");
      assert.equal(trace.acceptedActions, 7);
      assert.equal(trace.finalView.completion.recordedChampion.revisionUid, "T1/A1");
      assert.equal(trace.score, null, "incomplete attempt receipts cannot award cheap solution credit");
      assert.equal(trace.reason, "historical_attempt_records_unavailable");
      assert.equal(trace.measurements.recordedSdkAttempts, null);
      assert.deepEqual(trace.measurements.attemptsByRole, { planner: null, worker: null, verifier: null });
      assert.equal(trace.measurements.reason, "historical_attempt_records_unavailable");
    }
    assert.equal(report.comparison.conclusion, "NO_COMPARATIVE_EVIDENCE");
    assert.equal(report.comparison.comparableCandidates, 0);
    assert.equal(report.comparison.unscoredCandidates, 1);
  }));
});

test("P4: copied identities and fixed criterion retain independent canonical input hashes", async () => {
  const candidate = fullCandidate();
  const report = await api.compareHistoricalPolicies(file, receipt, context, [candidate]);
  const expectedCriterion = { schemaVersion: 1, id: "verified-success-then-sdk-attempts", revision: 1,
    definition: {
      success: "one credit for the recorded champion only if exact terminal eligibility passes",
      quality: "hard PASS + ACCEPT evidence gate; no bonus for additional candidates",
      effort: "all recorded planner, worker and verifier Pi SDK attempts, including failures and retries",
      ordering: ["verifiedSuccess descending", "recordedSdkAttempts ascending"],
      scope: "one fully supported historical tree",
    } };
  assert.deepEqual(report.criterion, { ...expectedCriterion, sha256: sha256(canonical(expectedCriterion)) });
  assert.equal(report.source.worldSha256, capturedSha256);
  assert.equal(report.source.payloadSha256, capturedReceipt.payloadSha256);
  assert.equal(report.source.policySha256, context.policySha256);
  assert.equal(report.traces[0].traceSha256, sha256(canonical({ schemaVersion: 1,
    id: "fixed-four-branch-v1", revision: 0, steps: candidate.steps })));
  assert.equal(report.traces[1].traceSha256, sha256(canonical(candidate)));
  assert.equal(Object.hasOwn(report, "winner"), false, "unsupported alternatives do not confer an incumbent victory");
});

test("P4: malformed candidates, injected scores and duplicate or incumbent identities refuse input", async t => {
  const variants = [
    ["missing candidate array", () => undefined],
    ["object rather than candidate array", () => ({})],
    ["null candidate", () => [null]],
    ["wrong schema", candidate => { candidate.schemaVersion = 2; return [candidate]; }],
    ["blank id", candidate => { candidate.id = " \t "; return [candidate]; }],
    ["non-string id", candidate => { candidate.id = 7; return [candidate]; }],
    ["id above UTF-8 byte cap", candidate => { candidate.id = "é".repeat(65); return [candidate]; }],
    ["negative revision", candidate => { candidate.revision = -1; return [candidate]; }],
    ["fractional revision", candidate => { candidate.revision = 0.5; return [candidate]; }],
    ["unsafe revision", candidate => { candidate.revision = Number.MAX_SAFE_INTEGER + 1; return [candidate]; }],
    ["non-array steps", candidate => { candidate.steps = {}; return [candidate]; }],
    ["missing step witness field", candidate => { delete candidate.steps[0].initialRequestHashes; return [candidate]; }],
    ["extra trace score", candidate => { candidate.score = { verifiedSuccess: 99 }; return [candidate]; }],
    ["extra trace status", candidate => { candidate.status = "COMPLETED"; return [candidate]; }],
    ["extra step reward", candidate => { candidate.steps[0].reward = 99; return [candidate]; }],
    ["duplicate identity", candidate => [candidate, structuredClone(candidate)]],
    ["reserved incumbent identity", candidate => { candidate.id = "fixed-four-branch-v1";
      candidate.revision = 0; return [candidate]; }],
  ];
  for (const [name, mutate] of variants) await t.test(name, async () => {
    await assert.rejects(api.compareHistoricalPolicies(file, receipt, context, mutate(fullCandidate())));
  });
});

test("P4: versioned candidates may reuse incumbent name with a distinct revision and accept byte-cap boundary", async () => {
  const namedRevision = { ...fullCandidate(), id: "fixed-four-branch-v1", revision: 1 };
  const byteBoundary = { ...fullCandidate(), id: "é".repeat(64), revision: Number.MAX_SAFE_INTEGER };
  const report = await api.compareHistoricalPolicies(file, receipt, context, [namedRevision, byteBoundary]);
  assert.ok(report.traces.every(trace => trace.status === "COMPLETED"));
  assert.deepEqual(report.comparison, { conclusion: "EQUIVALENT_SUPPORTED_TRACES",
    comparableCandidates: 2, unscoredCandidates: 0 });
});

test("P4: comparison copies every caller binding before awaiting and freezes nested report state", async () => {
  const suppliedReceipt = structuredClone(receipt), suppliedContext = structuredClone(context);
  const candidate = fullCandidate(), expected = structuredClone(candidate);
  const inputs = [candidate];
  const pending = api.compareHistoricalPolicies(file, suppliedReceipt, suppliedContext, inputs);
  suppliedReceipt.sha256 = "0".repeat(64);
  suppliedContext.policySha256 = "0".repeat(64);
  candidate.id = "mutated-before-import-completed";
  candidate.steps[0].initialRequestHashes[0].sha256 = "0".repeat(64);
  inputs.length = 0;
  const report = await pending;
  assert.equal(report.traces[1].status, "COMPLETED");
  assert.deepEqual(report.traces[1].trace, expected);
  assert.equal(report.traces[1].traceSha256, sha256(canonical(expected)));
  const checkFrozen = value => {
    if (!value || typeof value !== "object") return;
    assert.ok(Object.isFrozen(value));
    for (const item of Object.values(value)) checkFrozen(item);
  };
  checkFrozen(report);
  const before = JSON.stringify(report);
  assert.throws(() => { report.traces[1].trace.steps[0].request.type = "STOP"; }, TypeError);
  assert.throws(() => { report.traces[0].score.verifiedSuccess = 99; }, TypeError);
  assert.equal(JSON.stringify(report), before);
  assert.equal(Object.isFrozen(candidate), false, "caller data remains caller-owned");
});

test("P4: candidates replay in isolated sessions and unsupported candidates remain separately counted", async () => {
  const short = { ...fullCandidate(), id: "short", steps: steps().slice(0, 1) };
  const badInput = { ...fullCandidate(), id: "bad-input" };
  badInput.steps[0].initialRequestHashes[0].sha256 = "0".repeat(64);
  const first = { ...fullCandidate(), id: "first-full" }, second = { ...fullCandidate(), id: "second-full" };
  const report = await api.compareHistoricalPolicies(file, receipt, context, [short, first, badInput, second]);
  assert.deepEqual(report.traces.map(trace => trace.status),
    ["COMPLETED", "UNOBSERVED", "COMPLETED", "UNOBSERVED", "COMPLETED"]);
  assert.deepEqual(report.traces.map(trace => trace.acceptedActions), [7, 1, 7, 0, 7]);
  assert.equal(report.traces[1].score, null);
  assert.equal(report.traces[3].score, null);
  assert.deepEqual(report.traces[2].score, report.traces[4].score);
  assert.deepEqual(report.comparison, { conclusion: "EQUIVALENT_SUPPORTED_TRACES",
    comparableCandidates: 2, unscoredCandidates: 2 });
});

test("P4: recorded free-NIM assumption and missing usage are copied without manufactured measurement", async t => {
  await t.test("user-confirmed free NIM", async () => withWorld(changed => {
    changed.payload.usage.costUsd = 0;
    changed.payload.usage.costSource = "user-confirmed free NVIDIA NIM access";
    changed.payload.usage.costReason = "user confirmed free account access; provider billing not measured";
  }, async changed => {
    const report = await api.compareHistoricalPolicies(changed.file, changed.receipt, context, [fullCandidate()]);
    for (const trace of report.traces) {
      assert.deepEqual(trace.measurements.recordedUsage, changed.world.payload.usage);
      assert.equal(trace.measurements.recordedUsage.costUsd, 0);
      assert.equal(trace.measurements.recordedUsage.costSource, "user-confirmed free NVIDIA NIM access");
      assert.equal(trace.measurements.recordedUsage.tokens.total, null);
      assert.equal(trace.measurements.recordedSdkAttempts, 13);
    }
  }));
  await t.test("missing usage", async () => withWorld(changed => { delete changed.payload.usage; }, async changed => {
    const report = await api.compareHistoricalPolicies(changed.file, changed.receipt, context, [fullCandidate()]);
    for (const trace of report.traces) {
      assert.equal(trace.status, "COMPLETED");
      assert.equal(trace.measurements.recordedUsage, null);
      assert.equal(trace.measurements.recordedSdkAttempts, 13);
    }
  }));
});

test("P4: import integrity and exact source lineage remain mandatory for comparisons", async t => {
  const variants = [
    ["wrong external byte hash", value => { value.sha256 = "0".repeat(64); }],
    ["wrong external payload hash", value => { value.payloadSha256 = "0".repeat(64); }],
    ["foreign run anchor", value => { value.runId = "foreign-run"; }],
  ];
  for (const [name, mutate] of variants) await t.test(name, async () => {
    const bad = structuredClone(receipt); mutate(bad);
    await assert.rejects(api.compareHistoricalPolicies(file, bad, context, [fullCandidate()]), /hash|receipt/i);
  });
  await t.test("changed bytes", async () => withWorld(() => {}, async changed => {
    await writeFile(changed.file, (await readFile(changed.file, "utf8")) + " ");
    await assert.rejects(api.compareHistoricalPolicies(changed.file, changed.receipt, context, [fullCandidate()]), /hash/i);
  }));
  await t.test("foreign champion revision identity", async () => withWorld(changed => {
    changed.payload.tree.champion.revisionId = "A0";
  }, async changed => {
    await assert.rejects(api.compareHistoricalPolicies(changed.file, changed.receipt, context, [fullCandidate()]), /selection evidence/i);
  }));
});

test("P4: unavailable recorded usage has an explicit reason without erasing known attempt scores", async t => {
  for (const [name, value] of [["missing", undefined], ["explicit null", null]])
    await t.test(name, async () => withWorld(changed => {
      if (value === undefined) delete changed.payload.usage;
      else changed.payload.usage = value;
    }, async changed => {
      const report = await api.compareHistoricalPolicies(changed.file, changed.receipt, context, [fullCandidate()]);
      for (const trace of report.traces) {
        assert.equal(trace.status, "COMPLETED");
        assert.deepEqual(trace.score, { verifiedSuccess: 1, recordedSdkAttempts: 13 });
        assert.equal(trace.measurements.recordedUsage, null);
        assert.equal(typeof trace.measurements.reason, "string", "unavailable usage must retain a reason");
        assert.ok(trace.measurements.reason.trim().length > 0);
      }
    }));
});

test("P5: actual comparison CLI completes offline before SDK, checks, dotenv and normal settings", async () => {
  await withCliDirectory(async directory => {
    const before = await readFile(file);
    const candidate = fullCandidate();
    const result = await runCli(directory, "--compare", { schemaVersion: 1, receipt, context,
      candidates: [candidate] });
    assert.equal(result.code, 0, result.stderr || result.stdout);
    const report = JSON.parse(await readFile(result.outputFile, "utf8"));
    assert.equal(report.schemaVersion, 1);
    assert.equal(report.mode, "HISTORICAL_POLICY_COMPARISON");
    assert.equal(report.traces.length, 2);
    assert.ok(report.traces.every(trace => trace.status === "COMPLETED"));
    assert.equal(report.comparison.conclusion, "EQUIVALENT_SUPPORTED_TRACES");
    assert.deepEqual(report.traces[1].score, { verifiedSuccess: 1, recordedSdkAttempts: 13 });
    assert.deepEqual(report.traces[1].trace, candidate);
    assert.deepEqual(await readFile(file), before, "comparison keeps anchored source bytes unchanged");
  });
});

test("P5: incumbent-only CLI inspection is valid without claiming comparative evidence", async () => {
  await withCliDirectory(async directory => {
    const result = await runCli(directory, "--compare", { schemaVersion: 1, receipt, context, candidates: [] });
    assert.equal(result.code, 0, result.stderr || result.stdout);
    const report = JSON.parse(await readFile(result.outputFile, "utf8"));
    assert.equal(report.traces.length, 1);
    assert.equal(report.traces[0].role, "incumbent");
    assert.deepEqual(report.traces[0].score, { verifiedSuccess: 1, recordedSdkAttempts: 13 });
    assert.deepEqual(report.comparison, { conclusion: "NO_COMPARATIVE_EVIDENCE",
      comparableCandidates: 0, unscoredCandidates: 0 });
  });
});

test("P5: unsupported, illegal, truncated and extra CLI traces return inspectable unscored reports", async t => {
  const variants = [
    ["unsupported input", candidate => { candidate.steps[0].initialRequestHashes[0].sha256 = "0".repeat(64); }, "UNOBSERVED", 0],
    ["illegal parent", candidate => { candidate.steps[0].request.targets[0].parentRevisionUid = "T1/B0"; }, "INVALID_ACTION", 0],
    ["truncated passing prefix", candidate => { candidate.steps = candidate.steps.slice(0, 4); }, "UNOBSERVED", 4],
    ["extra action after completion", candidate => { candidate.steps.push(structuredClone(candidate.steps.at(-1))); }, "UNOBSERVED", 7],
  ];
  for (const [name, mutate, status, acceptedActions] of variants) await t.test(name, async () => withCliDirectory(async directory => {
    const candidate = fullCandidate(); mutate(candidate);
    const result = await runCli(directory, "--compare", { schemaVersion: 1, receipt, context, candidates: [candidate] });
    assert.equal(result.code, 1, result.stderr || result.stdout);
    const report = JSON.parse(await readFile(result.outputFile, "utf8"));
    assert.equal(report.traces[0].status, "COMPLETED");
    assert.equal(report.traces[1].status, status);
    assert.equal(report.traces[1].acceptedActions, acceptedActions);
    assert.equal(report.traces[1].score, null);
    assert.equal(report.traces[1].measurements, null);
    assert.equal(report.comparison.conclusion, "NO_COMPARATIVE_EVIDENCE");
    assert.equal(report.comparison.unscoredCandidates, 1);
  }));
});

test("P5: unavailable context and historical attempt measurements write honest CLI diagnostics", async t => {
  await t.test("missing context support", async () => withCliDirectory(async directory => {
    const result = await runCli(directory, "--compare", { schemaVersion: 1, receipt,
      context: { ...context, runtimeSha256: "0".repeat(64) }, candidates: [fullCandidate()] });
    assert.equal(result.code, 1, result.stderr || result.stdout);
    const report = JSON.parse(await readFile(result.outputFile, "utf8"));
    assert.ok(report.traces.every(trace => trace.status === "UNOBSERVED" && trace.score === null));
    assert.ok(report.traces.every(trace => trace.finalView.observation === null));
  }));
  await t.test("missing measured attempt arrays", async () => withWorld(changed => {
    delete changed.payload.tree.plannerRepairAttempts;
  }, async changed => {
    const result = await runCli(changed.directory, "--compare", { schemaVersion: 1, receipt: changed.receipt,
      context, candidates: [fullCandidate()] }, "comparison.json", changed.file);
    assert.equal(result.code, 1, result.stderr || result.stdout);
    const report = JSON.parse(await readFile(result.outputFile, "utf8"));
    assert.ok(report.traces.every(trace => trace.status === "COMPLETED" && trace.score === null));
    assert.ok(report.traces.every(trace => trace.measurements.recordedSdkAttempts === null
      && trace.reason === "historical_attempt_records_unavailable"));
  }));
});

test("P5: source integrity and malformed CLI inputs refuse without producing a comparison", async t => {
  const variants = [
    ["malformed JSON", () => "{"],
    ["null DTO", () => null],
    ["wrong schema", value => ({ ...value, schemaVersion: 2 })],
    ["missing candidates", value => { delete value.candidates; return value; }],
    ["extra score injection", value => ({ ...value, score: 99 })],
    ["non-array candidates", value => ({ ...value, candidates: {} })],
    ["duplicate candidate versions", value => { value.candidates.push(structuredClone(value.candidates[0])); return value; }],
    ["wrong external anchor", value => { value.receipt.sha256 = "0".repeat(64); return value; }],
  ];
  for (const [name, mutate] of variants) await t.test(name, async () => withCliDirectory(async directory => {
    const input = { schemaVersion: 1, receipt: structuredClone(receipt), context, candidates: [fullCandidate()] };
    const result = await runCli(directory, "--compare", mutate(input));
    assert.equal(result.code, 1, result.stderr || result.stdout);
    await assert.rejects(readFile(result.outputFile), { code: "ENOENT" });
  }));
  await t.test("extra CLI argument", async () => withCliDirectory(async directory => {
    const result = await runCli(directory, "--compare", { schemaVersion: 1, receipt, context,
      candidates: [fullCandidate()] }, "comparison.json", file, ["extra"]);
    assert.equal(result.code, 1, result.stderr || result.stdout);
    await assert.rejects(readFile(result.outputFile), { code: "ENOENT" });
  }));
  await t.test("changed source bytes", async () => withWorld(() => {}, async changed => {
    await writeFile(changed.file, (await readFile(changed.file, "utf8")) + " ");
    const result = await runCli(changed.directory, "--compare", { schemaVersion: 1, receipt: changed.receipt,
      context, candidates: [fullCandidate()] }, "comparison.json", changed.file);
    assert.equal(result.code, 1, result.stderr || result.stdout);
    await assert.rejects(readFile(result.outputFile), { code: "ENOENT" });
  }));
});

test("P5: comparison output is create-only and cannot overwrite an existing report or source world", async t => {
  await t.test("existing report", async () => withCliDirectory(async directory => {
    const output = path.join(directory, "comparison.json"), original = "preserve original report\n";
    await writeFile(output, original);
    const result = await runCli(directory, "--compare", { schemaVersion: 1, receipt, context,
      candidates: [fullCandidate()] });
    assert.equal(result.code, 1, result.stderr || result.stdout);
    assert.match(result.stderr, /EEXIST/);
    assert.equal(await readFile(output, "utf8"), original);
  }));
  await t.test("existing source world", async () => withCliDirectory(async directory => {
    const before = await readFile(file);
    const result = await runCli(directory, "--compare", { schemaVersion: 1, receipt, context,
      candidates: [fullCandidate()] }, file);
    assert.equal(result.code, 1, result.stderr || result.stdout);
    assert.match(result.stderr, /EEXIST/);
    assert.deepEqual(await readFile(file), before);
  }));
});

test("P5: comparison completes with unavailable historical artifact paths and reads no live workspaces", async () => {
  await withWorld(changed => {
    for (const branch of changed.payload.tree.branches) {
      branch.seed.workspace = "/unavailable/comparison-history/" + branch.seed.uid;
      for (const revision of branch.revisions) {
        revision.workspace = "/unavailable/comparison-history/" + revision.uid;
        revision.workerAttempts[0].request.cwd = revision.workspace;
      }
    }
    changed.payload.tree.champion.workspace = "/unavailable/comparison-history/T1/A1";
  }, async changed => {
    const before = await readFile(changed.file);
    const result = await runCli(changed.directory, "--compare", { schemaVersion: 1, receipt: changed.receipt,
      context, candidates: [{ ...fullCandidate(), steps: steps(changed.world.payload) }] }, "comparison.json", changed.file);
    assert.equal(result.code, 0, result.stderr || result.stdout);
    const report = JSON.parse(await readFile(result.outputFile, "utf8"));
    assert.ok(report.traces.every(trace => trace.status === "COMPLETED"));
    assert.ok(report.traces.every(trace => trace.measurements.newModelCalls === 0));
    assert.ok(report.traces.every(trace => trace.finalView.completion.historicalOnly === true));
    assert.deepEqual(await readFile(changed.file), before);
  });
});

test("P5: existing replay and scoreboard CLI dispatch remain offline and read-only", async t => {
  await t.test("replay", async () => withCliDirectory(async directory => {
    const result = await runCli(directory, "--replay", { schemaVersion: 1, receipt, context, steps: steps() }, "replay.json");
    assert.equal(result.code, 0, result.stderr || result.stdout);
    const report = JSON.parse(await readFile(result.outputFile, "utf8"));
    assert.equal(report.mode, "HISTORICAL_REPLAY");
    assert.equal(report.finalView.status, "COMPLETED");
    assert.equal(report.transitions.length, 7);
    assert.ok(report.transitions.every(result => result.status === "OBSERVED_EXACT"));
  }));
  await t.test("scoreboard", async () => withCliDirectory(async directory => {
    const runId = "00000000-0000-4000-8000-000000000001", task = "Offline D4 scoreboard preservation";
    const report = { schemaVersion: 2, memorySchemaVersion: 1, runId, task, taskSha256: sha256(task),
      status: "NO_VERIFIED_CHAMPION", finishedAt: "2026-10-06T00:00:01.000Z",
      diagnosticMemory: [], verifiedMemory: [], memoryRecords: [], trees: [{ id: "T1",
        status: "NO_VERIFIED_CHAMPION", boardFinalized: true,
        branches: [..."ABCD"].map(id => ({ id, treeId: "T1", workerId: runId + "/T1/" + id,
          status: "INTERRUPTED", revisions: [] })) }] };
    const source = path.join(directory, "run.json"), before = JSON.stringify(report);
    await writeFile(source, before);
    const result = await runScript(directory, ["--scoreboard", source]);
    assert.equal(result.code, 0, result.stderr || result.stdout);
    assert.match(result.stdout, /T1 NO_VERIFIED_CHAMPION/);
    assert.equal(result.stdout.split("\n").filter(line => /^[A-D]\s/.test(line)).length, 4);
    assert.equal(await readFile(source, "utf8"), before);
  }));
});
