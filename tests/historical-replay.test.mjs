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
// Independent D2 CLI receipt anchor: never regenerate this from the fixture.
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
function witnesses(action, source = payload) {
  return (action.request.targets || []).map(target => {
    const revisionUid = source.treeId + "/" + target.branchId + target.nextRevisionIndex;
    const revision = source.tree.branches.find(branch => branch.id === target.branchId)
      .revisions.find(item => item.uid === revisionUid);
    const recorded = revision.workerAttempts[0].request;
    return { revisionUid, sha256: sha256(canonical(Object.fromEntries(inputFields.map(key => [key, recorded[key]])))) };
  });
}

async function withWorld(mutate, check) {
  const directory = await mkdtemp(path.join(os.tmpdir(), "pi-swarm-replay-test-"));
  const changed = structuredClone(world);
  mutate(changed);
  changed.payloadSha256 = sha256(canonical(changed.payload));
  const bytes = canonical(changed) + "\n";
  const changedFile = path.join(directory, "world.json");
  const changedReceipt = { ...receipt, path: changedFile, payloadSha256: changed.payloadSha256, sha256: sha256(bytes) };
  try {
    await writeFile(changedFile, bytes);
    return await check({ file: changedFile, receipt: changedReceipt, world: changed, directory });
  } finally { await rm(directory, { recursive: true, force: true }); }
}

const comparisonWorlds = new Map();
function comparisonWorld(mode) {
  if (!comparisonWorlds.has(mode)) comparisonWorlds.set(mode, (async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), "pi-swarm-comparison-world-"));
    const output = path.join(directory, "run");
    const env = { ...process.env,
      PATH: path.join(root, "tests/mocks") + path.delimiter + process.env.PATH,
      PI_PROVIDER: "mock", PI_MODEL: "mock", SWARM_TEST_MODE: mode,
      PI_SWARM_SDK_MODULE: path.join(root, "tests/mocks/pi-sdk.mjs"),
      PI_SWARM_CHECK: path.join(root, "tests/fixtures/check.json"),
      PI_SWARM_MAX_TREES: "1", PI_SWARM_MAX_EXPANSIONS: "3",
      PI_SWARM_MAX_STAGNANT_EXPANSIONS: "1", PI_SWARM_POLICY_IMPROVEMENT: "0",
      SWARM_TEST_OUTPUT_DIR: output, SWARM_TEST_RECORD_PROMPTS: "1" };
    delete env.PI_SWARM_MAX_ROUNDS;
    delete env.NODE_TEST_CONTEXT;
    try {
      const result = await new Promise((resolve, reject) => {
        const child = spawn(process.execPath,
          [script, path.join(root, "tests/fixtures/workspace"), output, "Implement task.md."],
          { cwd: directory, env });
        let text = "";
        child.stdout.on("data", chunk => { text += chunk; });
        child.stderr.on("data", chunk => { text += chunk; });
        child.once("error", reject);
        child.once("close", code => resolve({ code, text }));
      });
      assert.equal(result.code, 0, result.text);
      const report = JSON.parse(await readFile(path.join(output, "run.json"), "utf8"));
      const captured = report.trees[0].worldReceipt;
      const bytes = await readFile(captured.path);
      assert.equal(sha256(bytes), captured.sha256, "public CLI independently anchored the complete world");
      const snapshot = JSON.parse(bytes);
      const calls = (await readFile(path.join(output, "sdk-calls.jsonl"), "utf8"))
        .trim().split(/\r?\n/).map(JSON.parse);
      return { world: snapshot, receipt: captured,
        comparisonPrompt: calls.find(call => call.role === "comparator")?.prompt,
        context: { schemaVersion: 1, runId: report.runId, treeId: snapshot.payload.treeId,
          taskSha256: report.taskSha256, runtimeSha256: report.runtimeSha256,
          policySha256: snapshot.payload.policy.sha256, baselineSha256: report.baselineSha256,
          checksSha256: report.check.sha256 } };
    } finally { await rm(directory, { recursive: true, force: true }); }
  })());
  return comparisonWorlds.get(mode);
}

async function withComparisonWorld(mode, mutate, check) {
  const captured = await comparisonWorld(mode);
  const directory = await mkdtemp(path.join(os.tmpdir(), "pi-swarm-comparison-replay-"));
  const changed = structuredClone(captured.world);
  mutate(changed, captured);
  changed.payloadSha256 = sha256(canonical(changed.payload));
  const bytes = canonical(changed) + "\n";
  const changedFile = path.join(directory, "world.json");
  const changedReceipt = { ...captured.receipt, path: changedFile,
    payloadSha256: changed.payloadSha256, sha256: sha256(bytes) };
  try {
    await writeFile(changedFile, bytes);
    await check({ file: changedFile, receipt: changedReceipt, world: changed,
      context: captured.context, directory });
  } finally { await rm(directory, { recursive: true, force: true }); }
}

function rehashSelection(selection) {
  const { sha256: ignored, ...body } = selection;
  selection.sha256 = sha256(canonical(body));
}

function resealComparisonRequest(changed, captured) {
  const tree = changed.payload.tree;
  const originalTree = captured.world.payload.tree;
  const originalInputSha256 = originalTree.selection.inputSha256;
  const inputSha256 = sha256(canonical(tree.comparisonInput));
  const visible = input => ({ ...input,
    candidates: input.candidates.map(({ revisionUid, ...item }) => item) });
  assert.equal(tree.comparisonAttempts.length, 1, "fixture uses one comparator attempt");
  const originalPrompt = captured.comparisonPrompt;
  assert.equal(sha256(originalPrompt), originalTree.comparisonAttempts[0].request.promptSha256,
    "captured actual request independently anchors the original prompt");
  const marker = "COMPARISON INPUT:\n";
  const originalVisibleText = originalPrompt.slice(originalPrompt.lastIndexOf(marker) + marker.length);
  assert.equal(originalVisibleText, canonical(visible(originalTree.comparisonInput)),
    "captured request contains the exact original canonical comparison input");
  const replacementPrompt = originalPrompt
    .replace("INPUT_SHA256: " + originalInputSha256, "INPUT_SHA256: " + inputSha256)
    .slice(0, originalPrompt.lastIndexOf(marker)) + marker + canonical(visible(tree.comparisonInput));
  tree.comparisonResult.inputSha256 = inputSha256;
  tree.comparisonResponses[0] = JSON.stringify(tree.comparisonResult);
  tree.comparisonAttempts[0].request.promptSha256 = sha256(replacementPrompt);
  tree.comparisonAttempts[0].request.promptBytes = Buffer.byteLength(replacementPrompt);
  tree.selection.inputSha256 = inputSha256;
  rehashSelection(tree.selection);
  tree.champion.selectionSha256 = tree.selection.sha256;
}

test("new comparative winner B and a labeled tie retain valid exact historical selection", async t => {
  for (const [mode, kind] of [["comparison-b-wins", "WINNER"], ["comparison-tie", "TIE_REPRESENTATIVE"]]) {
    await t.test(mode, async () => {
      await withComparisonWorld(mode, () => {}, async changed => {
        const tree = changed.world.payload.tree;
        assert.equal(tree.selection.kind, kind);
        assert.equal(tree.selection.schemaVersion, 1);
        assert.equal(tree.selection.rule,
          "compare terminal PASS + ACCEPT candidates on task fit, robustness, efficiency and clarity; allow ties; preserve verified candidates when comparison is undecided");
        const selected = tree.selection.candidates.find(candidate =>
          candidate.candidateId === tree.selection.selectedCandidateId);
        assert.ok(selected, "selected alias resolves to the recorded qualified terminal candidate");
        assert.equal(selected.revisionUid, tree.champion.revisionUid);
        if (kind === "WINNER") {
          assert.equal(tree.champion.branchId, "B");
          assert.equal(tree.champion.revisionUid, "T1/B2");
          assert.equal(tree.selection.topCandidateIds.length, 1);
        } else {
          assert.ok(tree.selection.topCandidateIds.length >= 2);
          assert.ok(tree.selection.topCandidateIds.includes(tree.selection.selectedCandidateId));
        }
        const session = await api.openHistoricalReplay(changed.file, changed.receipt, changed.context);
        assert.equal(session.observe().status, "READY");
        for (const action of tree.explorationActions) {
          const result = session.step(action.request, witnesses(action, changed.world.payload));
          assert.equal(result.status, "OBSERVED_EXACT");
        }
        const completion = session.observe().completion;
        assert.equal(completion.historicalOnly, true);
        assert.equal(completion.recordedChampion.revisionUid, selected.revisionUid);
        assert.equal(completion.recordedChampion.sha256, selected.artifactSha256);
        const comparison = await api.compareHistoricalPolicies(changed.file, changed.receipt, changed.context, []);
        const expectedAttempts = [...tree.plannerAttempts, ...tree.plannerRepairAttempts,
          ...tree.comparisonAttempts,
          ...tree.branches.flatMap(branch => branch.revisions.flatMap(revision =>
            [...revision.workerAttempts, ...revision.verifierAttempts]))].length;
        assert.equal(comparison.traces[0].measurements.attemptsByRole.comparator, 1);
        assert.equal(comparison.traces[0].measurements.recordedSdkAttempts, expectedAttempts,
          "historical effort includes the actual comparator SDK attempt");
      });
    });
  }
});

test("new comparative authority rejects stripped, stale and foreign receipts despite resealed worlds", async t => {
  const variants = [
    ["stripped selection", changed => { delete changed.payload.tree.selection; }],
    ["stripped comparison input", changed => { delete changed.payload.tree.comparisonInput; }],
    ["stripped comparison result", changed => { delete changed.payload.tree.comparisonResult; }],
    ["stale input digest", changed => {
      changed.payload.tree.selection.inputSha256 = "0".repeat(64);
      rehashSelection(changed.payload.tree.selection);
    }],
    ["stale terminal revision", changed => {
      const selection = changed.payload.tree.selection;
      selection.candidates.find(candidate => candidate.revisionUid === "T1/B2").revisionUid = "T1/B1";
      rehashSelection(selection);
    }],
    ["foreign artifact", changed => {
      const selection = changed.payload.tree.selection;
      selection.candidates[0].artifactSha256 = "0".repeat(64);
      rehashSelection(selection);
    }],
    ["foreign check snapshot", changed => {
      const selection = changed.payload.tree.selection;
      selection.candidates[0].checksSha256 = "0".repeat(64);
      rehashSelection(selection);
    }],
    ["foreign selected alias", changed => {
      const selection = changed.payload.tree.selection;
      selection.selectedCandidateId = "foreign-candidate";
      selection.topCandidateIds = ["foreign-candidate"];
      rehashSelection(selection);
    }],
  ];
  for (const [label, mutate] of variants) await t.test(label, async () => {
    await withComparisonWorld("comparison-b-wins", mutate, async changed => {
      await assert.rejects(api.openHistoricalReplay(changed.file, changed.receipt, changed.context),
        /selection|comparison|candidate|binding|receipt|historical/i);
    });
  });
});

test("recomputed comparison receipts cannot substitute recorded executable check observations", async t => {
  for (const field of ["stdout", "status"]) await t.test("substituted " + field, async () => {
    await withComparisonWorld("comparison-b-wins", (changed, captured) => {
      const tree = changed.payload.tree;
      const candidate = tree.comparisonInput.candidates[0];
      const revision = tree.branches.flatMap(branch => branch.revisions)
        .find(item => item.uid === candidate.revisionUid);
      const originalChecks = structuredClone(revision.checks);
      candidate.checks[field] = field === "stdout"
        ? "Forged diagnostic observation: all edge cases benchmarked and passed."
        : "FAIL";
      resealComparisonRequest(changed, captured);
      assert.deepEqual(revision.checks, originalChecks,
        "the independently recorded final-revision check evidence remains unchanged");
    }, async changed => {
      await assert.rejects(api.openHistoricalReplay(changed.file, changed.receipt, changed.context),
        /selection|comparison|candidate|check|observation|binding|receipt|historical/i);
    });
  });
});

test("resealed foreign task text never authorizes comparative historical completion", async t => {
  for (const [label, task] of [["plain foreign task", "Implement an unrelated foreign task."],
    ["unverifiable redacted task", "Implement an unrelated foreign task. [REDACTED_SECRET]"]]) {
    await t.test(label, async () => {
      await withComparisonWorld("comparison-b-wins", (changed, captured) => {
        changed.payload.task = task;
        changed.payload.tree.comparisonInput.task = task;
        assert.notEqual(sha256(task), changed.payload.taskSha256,
          "published task text no longer matches the independently captured original task identity");
        resealComparisonRequest(changed, captured);
      }, async changed => {
        if (label === "plain foreign task") {
          await assert.rejects(api.openHistoricalReplay(changed.file, changed.receipt, changed.context),
            /selection|comparison|task|scope|receipt|historical/i);
        } else {
          const session = await api.openHistoricalReplay(changed.file, changed.receipt, changed.context);
          assert.equal(session.observe().status, "UNOBSERVED");
          assert.equal(session.observe().reason, "task_text_unavailable_after_redaction");
        }
      });
    });
  }
});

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

async function runReplayCli(directory, input, outputName = "replay.json", worldFile = file) {
  const inputFile = path.join(directory, "input.json"), outputFile = path.join(directory, outputName);
  await writeFile(inputFile, JSON.stringify(input));
  const result = await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [script, "--replay", worldFile, inputFile, outputFile], {
      cwd: directory, env: { PATH: "", PI_SWARM_SDK_MODULE: "/not-installed/replay-sdk.mjs",
        PI_SWARM_CHECK: "/not-present/replay-check.json", PI_SWARM_MAX_TREES: "invalid",
        PI_SWARM_MAX_ROUNDS: "conflict", PI_SWARM_MAX_EXPANSIONS: "invalid",
        PI_SWARM_MAX_STAGNANT_EXPANSIONS: "invalid" },
    });
    let stdout = "", stderr = "";
    child.stdout.on("data", chunk => { stdout += chunk; });
    child.stderr.on("data", chunk => { stderr += chunk; });
    child.on("error", reject);
    child.on("close", code => resolve({ code, stdout, stderr }));
  });
  return { ...result, outputFile };
}

async function withCliDirectory(check) {
  const directory = await mkdtemp(path.join(os.tmpdir(), "pi-swarm-replay-cli-"));
  try {
    await writeFile(path.join(directory, ".env"), "PI_SWARM_MAX_TREES=also-invalid\n");
    return await check(directory);
  } finally { await rm(directory, { recursive: true, force: true }); }
}

test("initial replay prefix contains only seeds; exact batch reveals only its next captured completed head", async () => {
  assert.equal(sha256(raw), capturedSha256, "fixture is the independently anchored D2 world bytes");
  assert.equal(capturedReceipt.sha256, capturedSha256);
  assert.equal(typeof api.openHistoricalReplay, "function", "D3 public replay seam is present");
  const session = await api.openHistoricalReplay(file, receipt, context);
  assert.ok(Object.isFrozen(session));
  const initial = session.observe();
  assert.deepEqual(initial.observation, actions[0].observation);
  assert.deepEqual(initial.observation.branches.map(branch => branch.head.revisionUid),
    ["T1/A0", "T1/B0", "T1/C0", "T1/D0"]);
  for (const key of ["world", "actions", "outcomes", "selection", "usage", "totalActions"])
    assert.equal(Object.hasOwn(initial, key), false, key + " is withheld from initial prefix");
  const result = session.step(actions[0].request, witnesses(actions[0]));
  assert.equal(result.status, "OBSERVED_EXACT");
  const next = result.view;
  assert.deepEqual(next.observation, actions[1].observation);
  assert.deepEqual(next.observation.branches.map(branch => branch.head.revisionUid),
    ["T1/A0", "T1/B1", "T1/C0", "T1/D0"]);
  assert.deepEqual(next.observation.branches.map(branch => branch.busy), [true, false, true, true]);
  assert.equal(next.observation.branches[1].head.checkStatus, "FAIL");
  assert.equal(next.observation.branches[1].head.decision, "REJECT");
  for (const key of ["world", "actions", "outcomes", "selection", "usage", "totalActions"])
    assert.equal(Object.hasOwn(next, key), false, key + " remains withheld");
  assert.equal(JSON.stringify(next).includes("T1/A1"), false, "A's eventual passing head is still hidden");
  assert.equal(JSON.stringify(next).includes("T1/B2"), false, "B's repair is still hidden");
});

test("different legal action grouping and target order are unobserved and preserve the exact prefix", async t => {
  const variants = [
    ["single A continuation", action => { action.type = "CONTINUE"; action.targets = [action.targets[0]]; }],
    ["smaller legal batch", action => { action.targets = action.targets.slice(0, 2); }],
    ["reordered legal batch", action => { action.targets.reverse(); }],
  ];
  for (const [label, mutate] of variants) await t.test(label, async () => {
    const session = await api.openHistoricalReplay(file, receipt, context);
    const before = JSON.stringify(session.observe());
    const candidate = structuredClone(actions[0]);
    mutate(candidate.request);
    assert.doesNotThrow(() => api.validateExplorationAction(actions[0].observation, candidate.request));
    const result = session.step(candidate.request, witnesses(candidate));
    assert.equal(result.status, "UNOBSERVED");
    assert.equal(JSON.stringify(session.observe()), before);
    assert.equal(JSON.stringify(result.view), before);
    assert.equal(result.view.acceptedActions, 0);
  });
});

test("missing or changed initial SDK input witnesses never fabricate a recorded outcome", async t => {
  const variants = [
    ["missing witnesses", () => undefined],
    ["empty witnesses", () => []],
    ["missing one target", values => values.slice(0, 3)],
    ["wrong input hash", values => { values[0].sha256 = "0".repeat(64); return values; }],
    ["wrong revision", values => { values[0].revisionUid = "T1/A2"; return values; }],
    ["reordered witnesses", values => values.reverse()],
    ["extra authority field", values => { values[0].decision = "ACCEPT"; return values; }],
  ];
  for (const [label, mutate] of variants) await t.test(label, async () => {
    const session = await api.openHistoricalReplay(file, receipt, context);
    const before = JSON.stringify(session.observe());
    const result = session.step(actions[0].request, mutate(witnesses(actions[0])));
    assert.equal(result.status, "UNOBSERVED");
    assert.equal(JSON.stringify(result.view), before);
    assert.equal(JSON.stringify(session.observe()), before);
  });
});

test("missing or changed import context has no visible observation or outcome", async t => {
  const variants = Object.keys(context).map(key => ["changed " + key, values => {
    values[key] = key === "schemaVersion" ? 2 : "foreign-context";
    return values;
  }]);
  variants.push(["missing context", () => undefined], ["missing runtime hash", values => {
    delete values.runtimeSha256; return values;
  }], ["extra context field", values => ({ ...values, decision: "ACCEPT" })]);
  for (const [label, mutate] of variants) await t.test(label, async () => {
    const session = await api.openHistoricalReplay(file, receipt, mutate(structuredClone(context)));
    const view = session.observe();
    assert.equal(view.status, "UNOBSERVED");
    assert.equal(view.observation, null);
    assert.deepEqual(view.feedback, []);
    assert.equal(view.completion, null);
    assert.equal(view.acceptedActions, 0);
    const before = JSON.stringify(view);
    const result = session.step(actions[0].request, witnesses(actions[0]));
    assert.equal(result.status, "UNOBSERVED");
    assert.equal(JSON.stringify(result.view), before);
  });
});

test("the shared controller gate distinguishes illegal requests from legal unsupported actions", async t => {
  const variants = [
    ["stale observation", action => { action.observationSha256 = "0".repeat(64); }],
    ["wrong own parent", action => { action.targets[0].parentRevisionUid = "T1/B0"; }],
    ["early stop", action => {
      delete action.targets; action.type = "STOP"; action.scope = "run"; action.reason = "verified_champion_selected";
    }],
    ["caller supplied approval", action => { action.decision = "ACCEPT"; }],
    ["foreign task request", action => { action.taskSha256 = "0".repeat(64); }],
  ];
  for (const [label, mutate] of variants) await t.test(label, async () => {
    const session = await api.openHistoricalReplay(file, receipt, context);
    const before = JSON.stringify(session.observe());
    const request = structuredClone(actions[0].request);
    mutate(request);
    assert.throws(() => api.validateExplorationAction(actions[0].observation, request));
    const result = session.step(request, witnesses(actions[0]));
    assert.equal(result.status, "INVALID_ACTION");
    assert.equal(JSON.stringify(result.view), before);
    assert.equal(JSON.stringify(session.observe()), before);
  });
});

test("replay copies import bindings and freezes views without retaining caller aliases", async () => {
  const suppliedReceipt = structuredClone(receipt), suppliedContext = structuredClone(context);
  const pending = api.openHistoricalReplay(file, suppliedReceipt, suppliedContext);
  suppliedReceipt.sha256 = "0".repeat(64);
  suppliedContext.runtimeSha256 = "0".repeat(64);
  const session = await pending;
  const before = JSON.stringify(session.observe());
  const initial = session.observe();
  assert.ok(Object.isFrozen(initial) && Object.isFrozen(initial.source) && Object.isFrozen(initial.observation.branches));
  assert.throws(() => { initial.observation.branches[0].head.artifactSha256 = "changed"; }, TypeError);
  assert.equal(JSON.stringify(session.observe()), before);
  const action = structuredClone(actions[0].request), inputs = witnesses(actions[0]);
  const result = session.step(action, inputs);
  action.targets[0].branchId = "E";
  inputs[0].sha256 = "0".repeat(64);
  assert.equal(result.status, "OBSERVED_EXACT");
  assert.ok(Object.isFrozen(result) && Object.isFrozen(result.view) && Object.isFrozen(result.view.feedback));
  assert.deepEqual(session.observe().observation, actions[1].observation);
});

test("all seven captured actions finish with recorded mixed outcomes and historical selection only", async () => {
  assert.equal(actions.length, 7);
  const session = await api.openHistoricalReplay(file, receipt, context);
  const admitted = new Set();
  for (let index = 0; index < actions.length; index++) {
    const action = actions[index];
    for (const target of action.request.targets || []) admitted.add("T1/" + target.branchId + target.nextRevisionIndex);
    const result = session.step(action.request, witnesses(action));
    assert.equal(result.status, "OBSERVED_EXACT", "recorded action " + (index + 1));
    assert.equal(result.view.acceptedActions, index + 1);
    if (index + 1 < actions.length) {
      assert.equal(result.view.status, "READY");
      assert.deepEqual(result.view.observation, actions[index + 1].observation);
      assert.equal(result.view.completion, null);
      for (const branch of result.view.observation.branches) if (branch.head.revisionIndex > 0)
        assert.ok(admitted.has(branch.head.revisionUid), "visible head was previously admitted");
      for (const fact of result.view.feedback) assert.ok(admitted.has(fact.revisionUid));
    }
  }
  const complete = session.observe();
  assert.equal(complete.status, "COMPLETED");
  assert.equal(complete.observation, null, "no fabricated final action observation");
  assert.equal(complete.completion?.historicalOnly, true);
  assert.deepEqual(complete.completion.outcomes.map(outcome =>
    [outcome.branchId, outcome.status, outcome.terminalRevisionUid, outcome.checkStatus, outcome.decision]),
  [["A", "SOLVED", "T1/A1", "PASS", "ACCEPT"], ["B", "SOLVED", "T1/B2", "PASS", "ACCEPT"],
    ["C", "STAGNATED", "T1/C2", "FAIL", "UNKNOWN"], ["D", "FAILED", "T1/D1", "PASS", "ACCEPT"]]);
  assert.deepEqual(complete.completion.recordedChampion, {
    branchId: "A", revisionId: "A1", revisionUid: "T1/A1",
    sha256: "063e5767f852201aadb001e2ad59c27b423aa19c987eaf2b0c301fbc4a53d2fa",
  });
  assert.deepEqual(complete.completion.usage, payload.usage);
  assert.equal(Object.hasOwn(complete.completion, "champion"), false);
  assert.equal(Object.hasOwn(complete.completion, "exportedChampion"), false);
  assert.equal(Object.hasOwn(complete, "actions"), false);
  assert.equal(Object.hasOwn(complete, "runStop"), false);
  const before = JSON.stringify(complete);
  const extra = session.step(actions.at(-1).request, []);
  assert.equal(extra.status, "UNOBSERVED");
  assert.equal(JSON.stringify(extra.view), before);
  assert.equal(JSON.stringify(session.observe()), before);
});

test("import refuses inconsistent action history even with a valid external world anchor", async t => {
  const variants = [
    ["broken action digest", changed => { changed.payload.tree.explorationActions[0].sha256 = "0".repeat(64); }],
    ["broken observation digest", changed => { changed.payload.tree.explorationActions[1].observation.sha256 = "0".repeat(64); }],
    ["broken receipt chain", changed => {
      changed.payload.tree.explorationActions[1].previousReceiptSha256 = null;
      const action = changed.payload.tree.explorationActions[1];
      const { sha256: ignored, ...body } = action;
      action.sha256 = sha256(canonical(body));
    }],
    ["duplicate action identity", changed => {
      changed.payload.tree.explorationActions[1].id = changed.payload.tree.explorationActions[0].id;
      rehashActions(changed);
    }],
    ["cross-branch revision parent", changed => {
      changed.payload.tree.branches[1].revisions[1].parentRevisionUid = "T1/A1";
    }],
    ["foreign revision action", changed => {
      changed.payload.tree.branches[1].revisions[1].explorationActionId = changed.payload.tree.explorationActions[0].id;
    }],
    ["changed assignment", changed => { changed.payload.tree.branches[0].assignment.approach = "foreign assignment"; }],
    ["foreign observed check snapshot", changed => {
      changed.payload.tree.explorationActions[1].observation.checksSha256 = "0".repeat(64);
      rehashActions(changed);
    }],
    ["foreign observed baseline", changed => {
      changed.payload.tree.explorationActions[1].observation.baselineSha256 = "0".repeat(64);
      rehashActions(changed);
    }],
    ["changed observed limits", changed => {
      changed.payload.tree.explorationActions[1].observation.limits.maxExpansions = 4;
      rehashActions(changed);
    }],
    ["unrecorded future authority field", changed => {
      changed.payload.tree.explorationActions[0].observation.futureChampion = { branchId: "A", revisionId: "A1" };
      rehashActions(changed);
    }],
    ["private branch prose in public observation", changed => {
      changed.payload.tree.explorationActions[0].observation.branches[0].privateNotes = "PRIVATE_BRANCH_MARKER";
      rehashActions(changed);
    }],
    ["private head prose in public observation", changed => {
      changed.payload.tree.explorationActions[1].observation.branches[1].head.workerSummary = "PRIVATE_HEAD_MARKER";
      rehashActions(changed);
    }],
    ["finished branch before STOP", changed => {
      changed.payload.tree.explorationActions[1].observation.branches[0].finished = true;
      rehashActions(changed);
    }],
    ["reopened stopped branch", changed => {
      const branch = changed.payload.tree.explorationActions[5].observation.branches[0];
      Object.assign(branch, { status: "ACTIVE", finished: false, canContinue: true, stopReady: false });
      rehashActions(changed);
    }],
    ["changed facts for the same revealed head", changed => {
      const head = changed.payload.tree.explorationActions[2].observation.branches[1].head;
      Object.assign(head, { checkStatus: "PASS", decision: "ACCEPT" });
      rehashActions(changed);
    }],
    ["future head before admission", changed => {
      const action = changed.payload.tree.explorationActions[1];
      const future = changed.payload.tree.branches[1].revisions[1];
      const branch = action.observation.branches[1];
      branch.head = { ...branch.head, revisionId: future.id, revisionUid: future.uid, revisionIndex: 2,
        artifactSha256: future.artifactSha256 };
      action.request.targets[0].parentRevisionUid = future.uid;
      action.request.targets[0].parentArtifactSha256 = future.artifactSha256;
      action.request.targets[0].nextRevisionIndex = 3;
      rehashActions(changed);
    }],
  ];
  for (const [label, mutate] of variants) await t.test(label, async () => {
    await withWorld(mutate, async changed => {
      await assert.rejects(api.openHistoricalReplay(changed.file, changed.receipt, context), /history|action|observation|parent|assignment|caus|revision|context|limit|identity|snapshot|baseline|digest|hash/i);
    });
  });
});

test("missing D2 history and missing actual first SDK inputs stay explicitly unsupported", async t => {
  await t.test("D1 world without action history", async () => {
    await withWorld(changed => {
      delete changed.payload.tree.explorationActionSchemaVersion;
      delete changed.payload.tree.explorationActions;
    }, async changed => {
      const session = await api.openHistoricalReplay(changed.file, changed.receipt, context);
      assert.equal(session.observe().status, "UNOBSERVED");
      assert.equal(session.observe().observation, null);
      assert.equal(session.step(actions[0].request, witnesses(actions[0])).status, "UNOBSERVED");
    });
  });
  for (const [label, mutate] of [
    ["no actual first prompt invocation", request => { request.promptSubmitted = false; }],
    ["missing configured provider field", request => { delete request.configuredProvider; }],
  ]) await t.test(label, async () => {
    await withWorld(changed => mutate(changed.payload.tree.branches[0].revisions[0].workerAttempts[0].request), async changed => {
      const session = await api.openHistoricalReplay(changed.file, changed.receipt, context);
      const before = JSON.stringify(session.observe());
      assert.equal(session.step(actions[0].request, witnesses(actions[0])).status, "UNOBSERVED");
      assert.equal(JSON.stringify(session.observe()), before);
    });
  });
});

test("recorded champion binds its exact revision and tree identity rather than only UID and artifact", async t => {
  const variants = [
    ["accepted A1 artifact with stale A0 revision ID", changed => { changed.payload.tree.champion.revisionId = "A0"; }],
    ["accepted T1 artifact with foreign T2 tree ID", changed => { changed.payload.tree.champion.treeId = "T2"; }],
    ["earlier rejected B1 cannot become the recorded winner", changed => {
      const revision = changed.payload.tree.branches[1].revisions[0];
      changed.payload.tree.champion = { ...changed.payload.tree.champion, branchId: "B", revisionId: "B1",
        revisionUid: "T1/B1", sha256: revision.artifactSha256 };
    }],
  ];
  for (const [label, mutate] of variants) await t.test(label, async () => {
    await withWorld(mutate, async changed => {
      await assert.rejects(api.openHistoricalReplay(changed.file, changed.receipt, context), /selection|evidence|identity/i);
    });
  });
});

test("seed observations cannot contain fabricated check, review or execution evidence", async t => {
  for (const [key, value] of [["checkStatus", "PASS"], ["decision", "ACCEPT"],
    ["workerStatus", "SUCCEEDED"], ["verifierStatus", "SUCCEEDED"]]) await t.test(key, async () => {
    await withWorld(changed => {
      for (const action of changed.payload.tree.explorationActions) {
        const head = action.observation.branches[0].head;
        if (head.revisionIndex === 0) head[key] = value;
      }
      rehashActions(changed);
    }, async changed => {
      await assert.rejects(api.openHistoricalReplay(changed.file, changed.receipt, context), /seed|history|evidence|facts/i);
    });
  });
});

test("an inconsistent first worker input cannot borrow its revision's historical outcome", async t => {
  const variants = [
    ["foreign invocation workspace", revision => { revision.workerAttempts[0].request.cwd = "/foreign/worker/workspace"; }],
    ["copied foreign invocation label", revision => { revision.workerAttempts[0].label = "T1/B/B1 worker"; }],
  ];
  for (const [label, mutate] of variants) await t.test(label, async () => {
    await withWorld(changed => mutate(changed.payload.tree.branches[0].revisions[0]), async changed => {
      const session = await api.openHistoricalReplay(changed.file, changed.receipt, context);
      const before = JSON.stringify(session.observe());
      const result = session.step(actions[0].request, witnesses(actions[0], changed.world.payload));
      assert.equal(result.status, "UNOBSERVED");
      assert.equal(JSON.stringify(result.view), before);
      assert.equal(JSON.stringify(session.observe()), before);
    });
  });
});

test("a recorded partial failed revision may have no readable artifact or check evidence", async () => {
  await withWorld(changed => {
    const branch = changed.payload.tree.branches[3], revision = branch.revisions[0];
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
    const session = await api.openHistoricalReplay(changed.file, changed.receipt, context);
    for (const [index, action] of changed.world.payload.tree.explorationActions.entries()) {
      const result = session.step(action.request, witnesses(action));
      assert.equal(result.status, "OBSERVED_EXACT");
      if (index < 2) assert.equal(result.view.feedback.some(fact => fact.branchId === "D"), index === 1);
    }
    const outcome = session.observe().completion.outcomes.find(branch => branch.branchId === "D");
    assert.deepEqual(outcome, { branchId: "D", status: "FAILED", terminalRevisionUid: "T1/D1",
      checkStatus: null, decision: null, artifactSha256: null });
  });
});

test("final artifact recheck downgrade preserves captured PASS heads but reports the failed final outcome", async () => {
  await withWorld(changed => {
    const branch = changed.payload.tree.branches[0], revision = branch.revisions[0];
    revision.checks.status = "UNKNOWN";
    revision.checks.error = "Artifact changed after checks or between revisions";
    revision.status = revision.acceptanceStatus = "REJECTED";
    branch.status = "FAILED";
    branch.reason = "revision artifact changed after its check or review";
    const board = changed.payload.tree.evidenceBoard[0];
    board.branchStatus = "FAILED";
    board.terminalStatus = "REJECTED";
    board.terminalChecks.status = "UNKNOWN";
    const replacement = changed.payload.tree.branches[1].revisions[1];
    changed.payload.tree.champion = { ...changed.payload.tree.champion, branchId: "B", revisionId: "B2",
      revisionUid: "T1/B2", sha256: replacement.artifactSha256, workspace: replacement.workspace };
  }, async changed => {
    const session = await api.openHistoricalReplay(changed.file, changed.receipt, context);
    for (const [index, action] of actions.entries()) {
      const result = session.step(action.request, witnesses(action));
      assert.equal(result.status, "OBSERVED_EXACT");
      if (index === 4) {
        const captured = result.view.observation.branches[0];
        assert.equal(captured.status, "SOLVED");
        assert.equal(captured.head.checkStatus, "PASS");
        assert.equal(result.view.completion, null);
      }
    }
    const complete = session.observe().completion;
    assert.equal(complete.historicalOnly, true);
    assert.deepEqual(complete.outcomes[0], { branchId: "A", status: "FAILED", terminalRevisionUid: "T1/A1",
      checkStatus: "UNKNOWN", decision: "ACCEPT", artifactSha256: payload.tree.branches[0].revisions[0].artifactSha256 });
    assert.deepEqual(complete.recordedChampion, { branchId: "B", revisionId: "B2", revisionUid: "T1/B2",
      sha256: payload.tree.branches[1].revisions[1].artifactSha256 });
  });
});

test("wrong or missing external receipts and changed world bytes refuse import", async t => {
  const variants = [
    ["missing receipt", () => undefined],
    ["wrong path", values => ({ ...values, path: file + ".other" })],
    ["wrong world hash", values => ({ ...values, sha256: "0".repeat(64) })],
    ["wrong payload hash", values => ({ ...values, payloadSha256: "0".repeat(64) })],
    ["foreign run receipt", values => ({ ...values, runId: "foreign-run" })],
    ["foreign task receipt", values => ({ ...values, taskSha256: "0".repeat(64) })],
  ];
  for (const [label, mutate] of variants) await t.test(label, async () => {
    await assert.rejects(api.openHistoricalReplay(file, mutate(structuredClone(receipt)), context), /receipt|hash/i);
  });
  await t.test("tampered bytes retain stale external anchor", async () => {
    await withWorld(() => {}, async changed => {
      await writeFile(changed.file, (await readFile(changed.file, "utf8")) + " ");
      await assert.rejects(api.openHistoricalReplay(changed.file, changed.receipt, context), /file hash/);
    });
  });
});

test("private worker and memory prose stays hidden throughout replay and selection remains historical", async () => {
  await withWorld(changed => {
    for (const branch of changed.payload.tree.branches) for (const revision of branch.revisions) {
      revision.workerSummary = "PRIVATE_WORKER_MARKER_" + revision.uid;
      revision.diagnosis = "PRIVATE_DIAGNOSIS_MARKER_" + revision.uid;
    }
    changed.payload.memory.records.push({ id: "private-marker", content: "PRIVATE_MEMORY_MARKER" });
    changed.payload.tree.evidenceBoard[0].privateNotes = "PRIVATE_FINAL_BOARD_MARKER";
  }, async changed => {
    const session = await api.openHistoricalReplay(changed.file, changed.receipt, context);
    const check = view => {
      const text = JSON.stringify(view);
      assert.equal(text.includes("PRIVATE_"), false, "captured private prose never enters replay feedback");
      assert.equal(text.includes("workerAttempts"), false);
      assert.equal(text.includes("evidenceBoard"), false);
      assert.equal(text.includes("workerSummary"), false);
      assert.equal(text.includes("diagnosis"), false);
      if (view.status !== "COMPLETED") {
        assert.equal(view.completion, null);
        assert.equal(Object.hasOwn(view, "usage"), false);
        assert.equal(text.includes("recordedChampion"), false);
      }
    };
    check(session.observe());
    // Replay owns an immutable imported snapshot; historical paths/files are not reopened.
    await rm(changed.file);
    for (const action of actions) {
      const result = session.step(action.request, witnesses(action));
      assert.equal(result.status, "OBSERVED_EXACT");
      check(result.view);
    }
    assert.equal(session.observe().completion?.historicalOnly, true);
  });
});

test("replay CLI writes an empty supported prefix without loading normal SDK, checks or settings", async () => {
  await withCliDirectory(async directory => {
    const before = await readFile(file);
    const result = await runReplayCli(directory, { schemaVersion: 1, receipt, context, steps: [] });
    assert.equal(result.code, 0, result.stderr || result.stdout);
    const replay = JSON.parse(await readFile(result.outputFile, "utf8"));
    assert.equal(replay.schemaVersion, 1);
    assert.equal(replay.mode, "HISTORICAL_REPLAY");
    assert.deepEqual(replay.transitions, []);
    assert.equal(replay.finalView.status, "READY");
    assert.equal(replay.finalView.acceptedActions, 0);
    assert.deepEqual(replay.finalView.observation, actions[0].observation);
    assert.equal(replay.finalView.completion, null);
    assert.deepEqual(await readFile(file), before, "source world remains unchanged");
  });
});

test("replay CLI finishes the recorded trace with unavailable historical artifact paths", async () => {
  await withWorld(changed => {
    for (const branch of changed.payload.tree.branches) {
      branch.seed.workspace = "/unavailable/replay-history/" + branch.seed.uid;
      for (const revision of branch.revisions) {
        revision.workspace = "/unavailable/replay-history/" + revision.uid;
        revision.workerAttempts[0].request.cwd = revision.workspace;
      }
    }
    changed.payload.tree.champion.workspace = "/unavailable/replay-history/T1/A1";
  }, async changed => {
    const before = await readFile(changed.file);
    const steps = actions.map(action => ({ request: action.request, initialRequestHashes: witnesses(action, changed.world.payload) }));
    const result = await runReplayCli(changed.directory, { schemaVersion: 1, receipt: changed.receipt, context, steps }, "replay.json", changed.file);
    assert.equal(result.code, 0, result.stderr || result.stdout);
    const replay = JSON.parse(await readFile(result.outputFile, "utf8"));
    assert.equal(replay.mode, "HISTORICAL_REPLAY");
    assert.equal(replay.transitions.length, 7);
    assert.ok(replay.transitions.every(transition => transition.status === "OBSERVED_EXACT"));
    assert.equal(replay.finalView.status, "COMPLETED");
    assert.equal(replay.finalView.acceptedActions, 7);
    assert.equal(replay.finalView.completion.historicalOnly, true);
    assert.deepEqual(replay.finalView.completion.outcomes.map(branch => branch.status), ["SOLVED", "SOLVED", "STAGNATED", "FAILED"]);
    assert.deepEqual(replay.finalView.completion.recordedChampion, { branchId: "A", revisionId: "A1", revisionUid: "T1/A1",
      sha256: "063e5767f852201aadb001e2ad59c27b423aa19c987eaf2b0c301fbc4a53d2fa" });
    assert.deepEqual(await readFile(changed.file), before);
  });
});

test("replay CLI stops at its first unsupported or illegal step and writes only the visible prefix", async t => {
  const variants = [
    ["changed discovery input", "UNOBSERVED", (request, inputs) => { inputs[0].sha256 = "0".repeat(64); }],
    ["illegal stale request", "INVALID_ACTION", request => { request.observationSha256 = "0".repeat(64); }],
  ];
  for (const [label, expectedStatus, mutate] of variants) await t.test(label, async () => {
    await withCliDirectory(async directory => {
      const request = structuredClone(actions[1].request), inputs = witnesses(actions[1]);
      mutate(request, inputs);
      const result = await runReplayCli(directory, { schemaVersion: 1, receipt, context, steps: [
        { request: actions[0].request, initialRequestHashes: witnesses(actions[0]) },
        { request, initialRequestHashes: inputs },
        { request: actions[2].request, initialRequestHashes: witnesses(actions[2]) },
      ] });
      assert.equal(result.code, 1);
      const replay = JSON.parse(await readFile(result.outputFile, "utf8"));
      assert.deepEqual(replay.transitions.map(transition => transition.status), ["OBSERVED_EXACT", expectedStatus]);
      assert.equal(replay.finalView.status, "READY");
      assert.equal(replay.finalView.acceptedActions, 1);
      assert.deepEqual(replay.finalView.observation, actions[1].observation);
      assert.deepEqual(replay.transitions[1].view, replay.finalView);
      assert.equal(replay.finalView.completion, null);
      assert.equal(JSON.stringify(replay).includes("T1/A1"), false);
      assert.equal(JSON.stringify(replay).includes("T1/B2"), false);
    });
  });
  await t.test("unsupported import context writes no observation or outcome", async () => {
    await withCliDirectory(async directory => {
      const result = await runReplayCli(directory, { schemaVersion: 1, receipt,
        context: { ...context, runtimeSha256: "0".repeat(64) }, steps: [] });
      assert.equal(result.code, 1);
      const replay = JSON.parse(await readFile(result.outputFile, "utf8"));
      assert.deepEqual(replay.transitions, []);
      assert.equal(replay.finalView.status, "UNOBSERVED");
      assert.equal(replay.finalView.observation, null);
      assert.equal(replay.finalView.completion, null);
      assert.deepEqual(replay.finalView.feedback, []);
    });
  });
});

test("replay CLI refuses malformed input or an invalid import without fabricating a result", async t => {
  const variants = [
    ["unsupported input version", input => { input.schemaVersion = 2; }],
    ["missing required steps", input => { delete input.steps; }],
    ["extra input authority", input => { input.champion = "A1"; }],
    ["missing step witness field", input => { input.steps = [{ request: actions[0].request }]; }],
    ["wrong external world hash", input => { input.receipt.sha256 = "0".repeat(64); }],
    ["missing external world receipt", input => { input.receipt = null; }],
  ];
  for (const [label, mutate] of variants) await t.test(label, async () => {
    await withCliDirectory(async directory => {
      const input = structuredClone({ schemaVersion: 1, receipt, context, steps: [] });
      mutate(input);
      const result = await runReplayCli(directory, input);
      assert.equal(result.code, 1);
      await assert.rejects(readFile(result.outputFile), { code: "ENOENT" });
      assert.doesNotMatch(result.stdout, /Historical replay:/);
    });
  });
});

test("replay CLI never overwrites an existing result or the source world", async t => {
  await t.test("existing output", async () => {
    await withCliDirectory(async directory => {
      const outputFile = path.join(directory, "replay.json");
      const sentinel = "KEEP_EXISTING_REPLAY_OUTPUT\n";
      await writeFile(outputFile, sentinel);
      const result = await runReplayCli(directory, { schemaVersion: 1, receipt, context, steps: [] });
      assert.equal(result.code, 1);
      assert.match(result.stderr, /EEXIST/);
      assert.equal(await readFile(outputFile, "utf8"), sentinel);
    });
  });
  await t.test("source world is also the requested output", async () => {
    await withWorld(() => {}, async changed => {
      const before = await readFile(changed.file);
      const result = await runReplayCli(changed.directory, { schemaVersion: 1, receipt: changed.receipt, context, steps: [] }, "world.json", changed.file);
      assert.equal(result.code, 1);
      assert.match(result.stderr, /EEXIST/);
      assert.deepEqual(await readFile(changed.file), before);
    });
  });
});
