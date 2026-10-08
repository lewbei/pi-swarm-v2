import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { test } from "node:test";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const runtime = process.env.PI_SWARM_CONTINUATION_TEST_RUNTIME || path.join(root, "pi_swarm.mjs");
const api = await import(pathToFileURL(runtime));
const fixtures = path.join(root, "tests/fixtures/continuation-replay");
const manifest = JSON.parse(await readFile(path.join(fixtures, "manifest.json"), "utf8"));
const extraManifest = JSON.parse(await readFile(path.join(fixtures, "extra-manifest.json"), "utf8"));
const digest = value => createHash("sha256").update(value).digest("hex");
function canonical(value) {
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (value && typeof value === "object") return "{" + Object.keys(value).sort()
    .map(key => JSON.stringify(key) + ":" + canonical(value[key])).join(",") + "}";
  return JSON.stringify(value);
}
const policy = tolerance => ({ schemaVersion: 1, id: "authority-stagnation-" + tolerance,
  maxStagnantExpansions: tolerance });
function source(id = "useless") {
  const entry = structuredClone([...manifest.worlds, ...extraManifest.worlds].find(item => item.id === id));
  assert.ok(entry, "independently captured fixture " + id);
  entry.file = path.resolve(fixtures, entry.file);
  entry.receipt.path = entry.file;
  return entry;
}
async function withMutation(id, mutate, check) {
  const entry = source(id);
  const world = JSON.parse(await readFile(entry.file, "utf8"));
  mutate(world, entry);
  // This explicitly reanchored test mutation exercises semantic validation;
  // it is not a replacement capture or an assertion of controller provenance.
  world.payloadSha256 = digest(canonical(world.payload));
  const bytes = canonical(world) + "\n";
  const directory = await mkdtemp(path.join(os.tmpdir(), "pi-continuation-authority-"));
  entry.file = path.join(directory, "world.json");
  entry.receipt = { ...entry.receipt, path: entry.file, payloadSha256: world.payloadSha256,
    sha256: digest(bytes) };
  try {
    await writeFile(entry.file, bytes);
    return await check(entry, world);
  } finally { await rm(directory, { recursive: true, force: true }); }
}
async function open(entry, tolerance = 1) {
  return api.openContinuationReplay(entry.file, entry.receipt, entry.context, policy(tolerance));
}
async function consumeFirstA(entry) {
  const replay = await open(entry);
  replay.step("A");
}
async function finish(entry, tolerance = 1, order = ["A", "B", "C", "D"]) {
  const replay = await open(entry, tolerance);
  for (const id of order) while (replay.observe().status === "READY"
    && replay.observe().branches.find(branch => branch.id === id).status === "ACTIVE") {
    assert.equal(replay.step(id).status, "OBSERVED");
  }
  return replay.observe();
}

test("F3: rejected revisions cannot supply stale check or review evidence", async t => {
  const controls = [
    ["foreign trusted-check snapshot", revision => { revision.checks.checksSha256 = "0".repeat(64); }],
    ["foreign checked artifact", revision => { revision.checks.artifactSha256 = "0".repeat(64); }],
    ["foreign reviewed artifact", revision => { revision.verifierRecord.artifactSha256 = "0".repeat(64); }],
    ["foreign reviewer check snapshot", revision => { revision.verifierRecord.checksSha256 = "0".repeat(64); }],
    ["foreign verdict revision", revision => { revision.verdict.revisionId = "B1"; }],
    ["foreign verdict artifact", revision => { revision.verdict.artifactSha256 = "0".repeat(64); }],
    ["foreign review snapshot", revision => { revision.reviewArtifactSnapshot.artifactSha256 = "0".repeat(64); }],
    ["missing review snapshot", revision => { delete revision.reviewArtifactSnapshot; }],
    ["review decision contradicts verdict", revision => { revision.verifierRecord.decision = "UNKNOWN"; }],
    ["review status contradicts invocation", revision => { revision.verifierRecord.status = "FAILED"; }],
    ["FAIL with successful exit", revision => { revision.checks.exitCode = 0; }],
  ];
  for (const [name, mutate] of controls) await t.test(name, async () => {
    await withMutation("useless", world => mutate(world.payload.tree.branches[0].revisions[0]), async entry => {
      await assert.rejects(() => consumeFirstA(entry), /evidence|check|review|artifact/i,
        "FAIL/REJECT data affects continuation and must retain exact provenance");
    });
  });
});

test("F3: every declared context dimension and unsupported runtime are refused", async t => {
  const entry = source();
  for (const key of Object.keys(entry.context)) await t.test("context " + key, async () => {
    const changed = structuredClone(entry);
    changed.context[key] = key === "schemaVersion" ? 2 : "foreign";
    await assert.rejects(() => open(changed), /context/i);
  });
  await t.test("extra context authority", async () => {
    const changed = structuredClone(entry);
    changed.context.allowedRuntimeSha256 = entry.context.runtimeSha256;
    await assert.rejects(() => open(changed), /context/i);
  });
  await t.test("reanchored unsupported source runtime", async () => {
    await withMutation("useless", (world, changed) => {
      world.payload.runtimeSha256 = "0".repeat(64);
      changed.context.runtimeSha256 = world.payload.runtimeSha256;
    }, changed => assert.rejects(() => open(changed), /source runtime/i));
  });
});

test("F3: independent receipt mutations are refused before replay", async t => {
  const controls = [
    ["file digest", entry => { entry.receipt.sha256 = "0".repeat(64); }],
    ["payload digest", entry => { entry.receipt.payloadSha256 = "0".repeat(64); }],
    ["foreign task", entry => { entry.receipt.taskSha256 = "0".repeat(64); }],
    ["foreign tree", entry => { entry.receipt.treeId = "T2"; }],
    ["foreign receipt path", entry => { entry.receipt.path = entry.file + ".foreign"; }],
  ];
  for (const [name, mutate] of controls) await t.test(name, async () => {
    const entry = source();
    mutate(entry);
    await assert.rejects(() => open(entry), /receipt|hash/i);
  });
});

test("F3: bounded candidate policy accepts neither other limits nor extra authority", async t => {
  const entry = source();
  const controls = [
    ["zero tolerance", { ...policy(1), maxStagnantExpansions: 0 }],
    ["third tolerance", policy(3)],
    ["string tolerance", { ...policy(1), maxStagnantExpansions: "1" }],
    ["wrong version", { ...policy(1), schemaVersion: 2 }],
    ["empty identity", { ...policy(1), id: "" }],
    ["extra branch limit", { ...policy(1), branchCount: 1 }],
    ["early stop authority", { ...policy(1), stopOnFirstSolution: true }],
    ["missing identity", { schemaVersion: 1, maxStagnantExpansions: 1 }],
  ];
  for (const [name, candidate] of controls) await t.test(name, async () => {
    await assert.rejects(() => api.openContinuationReplay(entry.file, entry.receipt, entry.context, candidate),
      /policy|authority|Malformed/i);
  });
});

function resealSourcePolicy(world, entry) {
  const payload = world.payload, tree = payload.tree;
  const { sha256: oldPolicyHash, ...body } = payload.policy;
  payload.policy.sha256 = digest(canonical(body));
  tree.policySha256 = payload.policy.sha256;
  tree.explorationPolicy = structuredClone(payload.policy);
  entry.context.policySha256 = payload.policy.sha256;
  entry.receipt.policySha256 = payload.policy.sha256;
  for (const action of tree.explorationActions) {
    action.observation.policySha256 = payload.policy.sha256;
    action.request.policySha256 = payload.policy.sha256;
  }
  resealActions(world);
}

test("F3: changed source policy implementation and limits are refused", async t => {
  const controls = [
    ["unknown policy identity", world => { world.payload.policy.id = "arbitrary-policy-v2"; }],
    ["changed progress history", world => { world.payload.policy.definition.progressHistoryStates = 7; }],
    ["changed revision inheritance", world => { world.payload.policy.definition.revisionMode = "use best sibling"; }],
    ["unsupported recorded tolerance", world => { world.payload.policy.definition.maxStagnantExpansions = 3; }],
    ["nonpositive expansion ceiling", world => { world.payload.policy.definition.maxExpansions = 0; }],
  ];
  for (const [name, mutate] of controls) await t.test(name, async () => {
    await withMutation("useless", (world, entry) => { mutate(world); resealSourcePolicy(world, entry); },
      entry => assert.rejects(() => open(entry), /source policy|limits/i));
  });
});

test("F3: foreign parents and sibling assignments cannot become continuation transitions", async t => {
  await t.test("foreign parent", async () => {
    await withMutation("useless", world => {
      world.payload.tree.branches[0].revisions[0].parentRevisionUid = "T1/B0";
    }, entry => assert.rejects(() => open(entry), /parent|identity/i));
  });
  await t.test("foreign shared assignment", async () => {
    await withMutation("useless", world => {
      const branch = world.payload.tree.branches[1];
      branch.assignment.strategy = "a different sibling plan";
      branch.assignmentSha256 = digest(canonical(branch.assignment));
      for (const action of world.payload.tree.explorationActions) {
        action.observation.branches.find(item => item.branchId === "B").assignmentSha256 = branch.assignmentSha256;
        for (const target of action.request.targets || []) if (target.branchId === "B") target.assignmentSha256 = branch.assignmentSha256;
      }
      resealActions(world);
    }, entry => assert.rejects(() => open(entry), /shared plan/i));
  });
});

function resealActions(world) {
  let previous = null;
  for (const action of world.payload.tree.explorationActions) {
    const { sha256: ignoredObservation, ...observation } = action.observation;
    action.observation.sha256 = digest(canonical(observation));
    action.request.observationSha256 = action.observation.sha256;
    action.previousReceiptSha256 = previous;
    const { sha256: ignoredAction, ...body } = action;
    action.sha256 = digest(canonical(body));
    previous = action.sha256;
  }
}

test("F3/F6: unavailable first-worker input witnesses reveal no revision or score", async t => {
  const controls = [
    ["missing prompt hash", revision => { delete revision.workerAttempts[0].request.promptSha256; }],
    ["prompt was not submitted", revision => { revision.workerAttempts[0].request.promptSubmitted = false; }],
    ["foreign worker label", revision => { revision.workerAttempts[0].label = "T1/B/B1 worker"; }],
    ["foreign workspace", revision => { revision.workerAttempts[0].request.cwd = "/foreign/workspace"; }],
    ["not the first attempt", revision => { revision.workerAttempts[0].number = 2; }],
  ];
  for (const [name, mutate] of controls) await t.test(name, async () => {
    await withMutation("useless", world => mutate(world.payload.tree.branches[0].revisions[0]), async entry => {
      const replay = await open(entry);
      const result = replay.step("A");
      assert.equal(result.status, "UNOBSERVED");
      assert.equal(result.reason, "initial_sdk_input_missing_or_changed");
      assert.equal(result.view.branches[0].revisions.length, 0);
      assert.equal(result.view.score, null);
    });
  });
});

test("F3: initial input witness malformed shapes cannot be consumed", async t => {
  const controls = [
    ["provider object", request => { request.configuredProvider = {}; }],
    ["model array", request => { request.configuredModel = []; }],
    ["thinking object", request => { request.configuredThinking = {}; }],
    ["blank tool", request => { request.tools.push(""); }],
    ["duplicate tool", request => { request.tools.push(request.tools[0]); }],
  ];
  for (const [name, mutate] of controls) await t.test(name, async () => {
    await withMutation("useless", world => mutate(world.payload.tree.branches[0].revisions[0].workerAttempts[0].request), async entry => {
      const replay = await open(entry);
      const result = replay.step("A");
      assert.equal(result.status, "UNOBSERVED");
      assert.equal(result.view.branches[0].revisions.length, 0);
      assert.equal(result.view.score, null);
    });
  });
});

test("F3/F5: caller aliases cannot change admitted source or policy", async () => {
  const entry = source();
  const candidate = policy(1);
  const replay = await api.openContinuationReplay(entry.file, entry.receipt, entry.context, candidate);
  const before = replay.observe();
  candidate.maxStagnantExpansions = 2;
  candidate.id = "changed-policy";
  entry.context.taskSha256 = "0".repeat(64);
  entry.receipt.sha256 = "0".repeat(64);
  assert.equal(replay.step("A").status, "OBSERVED");
  assert.equal(replay.step("A").view.branches[0].status, "STAGNATED");
  assert.equal(replay.observe().policy.maxStagnantExpansions, 1);
  assert.equal(before.source.worldSha256, source().receipt.sha256);
  assert.equal(replay.observe().source.worldSha256, source().receipt.sha256);
  assert.equal(before.branches[0].revisions.length, 0);
});

test("F4/F5: permissive live history cannot leak future approval into strict prefixes", async () => {
  const entry = source("helpful");
  const replay = await open(entry, 1);
  const before = replay.observe();
  assert.deepEqual(before.branches.map(branch => branch.revisions), [[], [], [], []]);
  assert.equal(before.score, null);
  assert.deepEqual(before.eligibleRevisionUids, []);
  assert.equal(JSON.stringify(before).includes("T1/A3"), false);
  assert.equal(replay.step("A").status, "OBSERVED");
  const first = replay.observe();
  assert.equal(first.branches[0].revisions.length, 1);
  assert.equal(first.branches[0].status, "ACTIVE");
  assert.deepEqual(first.branches.slice(1).map(branch => branch.revisions), [[], [], []]);
  assert.equal(replay.step("A").view.branches[0].status, "STAGNATED");
  assert.equal(replay.step("A").status, "INVALID_ACTION");
  for (const id of ["B", "C", "D"]) { replay.step(id); replay.step(id); }
  const completed = replay.observe();
  assert.equal(completed.status, "COMPLETED");
  assert.deepEqual(completed.eligibleRevisionUids, []);
  assert.equal(completed.score.verifiedSuccess, 0);
  assert.equal(completed.champion, null);
  assert.equal(completed.comparisonStatus, "UNOBSERVED_PRECOMPARISON_ONLY");
  assert.equal(JSON.stringify(completed).includes("T1/A3"), false);
  assert.equal(JSON.stringify(completed).includes("private branch"), false);
  assert.equal(JSON.stringify(completed).includes("workerSummary"), false);
  assert.equal(before.branches[0].revisions.length, 0, "earlier snapshots do not change");
  assert.equal(first.branches[0].revisions.length, 1, "first snapshot does not receive later revisions");
  assert.ok(Object.isFrozen(completed.branches[0].revisions));
});

test("F4/F6: protocol failure outranks PASS, while valid UNKNOWN can repair", async () => {
  const mixed = await finish(source("mixed"), 2);
  const failed = mixed.branches.find(branch => branch.id === "D");
  assert.equal(failed.status, "FAILED");
  assert.equal(failed.revisions.length, 1);
  assert.equal(failed.revisions[0].checkStatus, "PASS");
  assert.equal(failed.revisions[0].verifierStatus, "FAILED");
  assert.deepEqual(mixed.eligibleRevisionUids, ["T1/A1", "T1/B3"]);
  assert.deepEqual(mixed.score, { verifiedSuccess: 1, recordedSdkAttempts: 18 });
  assert.equal(mixed.measurements.tokens.total, 270, "both malformed verifier attempts counted, comparator excluded");
  const unknown = await finish(source("unknown"), 1);
  assert.equal(unknown.branches[0].revisions[0].decision, "UNKNOWN");
  assert.equal(unknown.branches[0].revisions[0].verifierStatus, "SUCCEEDED");
  assert.equal(unknown.branches[0].status, "SOLVED");
  assert.equal(unknown.branches[0].terminalRevisionId, "A2");
  assert.deepEqual(unknown.eligibleRevisionUids, ["T1/A2"]);
  assert.deepEqual(unknown.score, { verifiedSuccess: 1, recordedSdkAttempts: 17 });
});

test("F4: measured partial criteria progress permits repair and final-limit success", async () => {
  for (const tolerance of [1, 2]) {
    const replay = await open(source("criterion-progress"), tolerance);
    const first = replay.step("A").view.branches[0];
    assert.equal(first.status, "ACTIVE");
    assert.equal(first.revisions[0].checkStatus, "FAIL");
    assert.deepEqual(first.revisions[0].progress.criteria.satisfiedCriterionIds, []);
    const second = replay.step("A").view.branches[0];
    assert.equal(second.status, "ACTIVE", "overall FAIL+REJECT changed measured problem state");
    assert.deepEqual(second.revisions[1].progress.criteria.satisfiedCriterionIds, ["increment"]);
    assert.equal(second.stagnantExpansionCount, 0);
    const third = replay.step("A").view.branches[0];
    assert.equal(third.status, "SOLVED", "successful final permitted revision is evaluated before the limit");
    assert.deepEqual(third.revisions[2].progress.criteria.satisfiedCriterionIds, ["double", "increment"]);
    for (const id of ["B", "C", "D"]) assert.equal(replay.step(id).status, "OBSERVED");
    const final = replay.observe();
    assert.deepEqual(final.score, { verifiedSuccess: 1, recordedSdkAttempts: 13 });
    assert.equal(final.measurements.tokens.total, 195);
    assert.deepEqual(final.eligibleRevisionUids, ["T1/A3", "T1/B1", "T1/C1", "T1/D1"]);
  }
});

test("F4: criterion cycles terminate at the independently expected repeated prefix", async () => {
  for (const [tolerance, count, attempts] of [[1, 4, 15], [2, 5, 17]]) {
    const final = await finish(source("criterion-cycle"), tolerance);
    const a = final.branches[0];
    assert.equal(a.status, "STAGNATED");
    assert.equal(a.revisions.length, count);
    assert.equal(a.reason, "repeated_controller_observed_problem_state");
    assert.deepEqual(a.revisions.slice(0, 4).map(revision => revision.progress.criteria.satisfiedCriterionIds),
      [["double"], ["increment"], ["double"], ["increment"]]);
    assert.deepEqual(final.score, { verifiedSuccess: 1, recordedSdkAttempts: attempts });
    assert.deepEqual(final.eligibleRevisionUids, ["T1/B1", "T1/C1", "T1/D1"]);
  }
});

test("F4: expansion exhaustion after genuine progress is INTERRUPTED", async () => {
  for (const tolerance of [1, 2]) {
    const final = await finish(source("criterion-limit"), tolerance);
    assert.equal(final.branches[0].status, "INTERRUPTED");
    assert.equal(final.branches[0].revisions.length, 2);
    assert.equal(final.branches[0].reason, "maximum_expansions_reached_after_evaluation");
    assert.deepEqual(final.score, { verifiedSuccess: 1, recordedSdkAttempts: 11 });
    assert.equal(final.eligibleRevisionUids.includes("T1/A2"), false);
  }
});

test("F4/F6: missing executable checks complete a review-only historical tree", async () => {
  for (const tolerance of [1, 2]) {
    const final = await finish(source("review-only"), tolerance);
    assert.equal(final.status, "COMPLETED");
    assert.deepEqual(final.branches.map(branch => [branch.status, branch.reason, branch.revisions.length]),
      Array.from({ length: 4 }, () => ["INTERRUPTED", "review_only_without_executable_checks", 1]));
    assert.deepEqual(final.branches.map(branch => [branch.revisions[0].checkStatus, branch.revisions[0].decision]),
      Array.from({ length: 4 }, () => ["NOT_RUN", "UNKNOWN"]));
    assert.deepEqual(final.score, { verifiedSuccess: 0, recordedSdkAttempts: 9 });
    assert.equal(final.measurements.tokens.total, 135);
    assert.deepEqual(final.eligibleRevisionUids, []);
  }
});

test("F4/F6: worker failure remains ineligible despite fresh PASS and ACCEPT", async () => {
  const final = await finish(source("worker-failed"), 2);
  const d = final.branches[3];
  assert.equal(d.status, "FAILED");
  assert.equal(d.reason, "worker_execution_failed");
  assert.equal(d.revisions.length, 1);
  assert.equal(d.revisions[0].workerStatus, "FAILED");
  assert.equal(d.revisions[0].checkStatus, "PASS");
  assert.equal(d.revisions[0].decision, "ACCEPT");
  assert.deepEqual(final.eligibleRevisionUids, ["T1/A1", "T1/B2"]);
  assert.deepEqual(final.score, { verifiedSuccess: 1, recordedSdkAttempts: 15 });
  assert.equal(final.measurements.tokens.total, null, "failed SDK invocation lacks measured response usage");
  assert.ok(final.measurements.tokens.reason);
});

test("F6: EMPTY_REPLY followed by successful SDK recovery remains countable", async () => {
  await withMutation("useless", world => {
    const revision = world.payload.tree.branches[0].revisions[0];
    const first = structuredClone(revision.workerAttempts[0]);
    first.status = "EMPTY_REPLY";
    first.error = "Pi returned no assistant text";
    revision.workerAttempts[0].number = 2;
    revision.workerAttempts.unshift(first);
  }, async entry => {
    const view = await finish(entry);
    assert.equal(view.status, "COMPLETED");
    assert.deepEqual(view.score, { verifiedSuccess: 0, recordedSdkAttempts: 18 });
    assert.deepEqual(view.measurements.attemptsByRole, { planner: 1, worker: 9, verifier: 8 });
    assert.equal(view.measurements.tokens.total, 270);
  });
});

test("F6: missing failed-review attempt coverage cannot manufacture cheaper effort", async () => {
  await withMutation("mixed", world => {
    world.payload.tree.branches[3].revisions[0].verifierAttempts = [];
  }, async entry => {
    const view = await finish(entry, 2);
    assert.equal(view.status, "COMPLETED");
    assert.equal(view.score, null);
    assert.equal(view.measurements.recordedSdkAttempts, null);
    assert.equal(view.measurements.reason, "historical_attempt_records_unavailable");
  });
});

test("F6: recorded planner repair without attempts is unscorable", async () => {
  await withMutation("useless", world => {
    world.payload.tree.plannerRepair = world.payload.tree.plannerResponse;
    world.payload.tree.plannerRepairAttempts = [];
  }, async entry => {
    const view = await finish(entry);
    assert.equal(view.status, "COMPLETED");
    assert.equal(view.score, null);
    assert.equal(view.measurements.recordedSdkAttempts, null);
    assert.equal(view.measurements.reason, "historical_attempt_records_unavailable");
  });
});

test("F6: unavailable usage stays null with known subtotals and a reason", async t => {
  await t.test("missing token telemetry", async () => {
    await withMutation("useless", world => {
      world.payload.tree.branches[0].revisions[0].workerAttempts[0].usage = null;
    }, async entry => {
      const view = await finish(entry);
      assert.deepEqual(view.score, { verifiedSuccess: 0, recordedSdkAttempts: 17 });
      assert.equal(view.measurements.tokens.total, null);
      assert.equal(view.measurements.tokens.measuredSubtotal, 240);
      assert.match(view.measurements.tokens.reason, /lacked|unavailable/i);
    });
  });
  await t.test("missing tool telemetry", async () => {
    await withMutation("useless", world => {
      world.payload.tree.branches[0].revisions[0].workerAttempts[0].toolCalls = null;
    }, async entry => {
      const view = await finish(entry);
      assert.equal(view.measurements.toolCalls, null);
      assert.match(view.measurements.toolCallMeasurement, /partial|unavailable/i);
    });
  });
  await t.test("invalid negative tool telemetry", async () => {
    await withMutation("useless", world => {
      world.payload.tree.branches[0].revisions[0].workerAttempts[0].toolCalls = -1;
    }, async entry => {
      const view = await finish(entry);
      assert.equal(view.measurements.toolCalls, null);
      assert.match(view.measurements.toolCallMeasurement, /partial|unavailable/i);
    });
  });
  await t.test("missing elapsed telemetry", async () => {
    await withMutation("useless", world => {
      world.payload.tree.branches[0].revisions[0].workerAttempts[0].elapsedMs = null;
    }, async entry => {
      const view = await finish(entry);
      assert.equal(view.measurements.recordedAttemptElapsedMs, null);
      assert.ok(typeof view.measurements.recordedAttemptElapsedReason === "string"
        || typeof view.measurements.reason === "string", "unavailable elapsed effort has an explicit reason");
    });
  });
  await t.test("default zero pricing", async () => {
    const view = await finish(source());
    assert.equal(view.measurements.costUsd, null);
    assert.match(view.measurements.costReason, /zero|incomplete/i);
    assert.equal(view.newModelCalls, 0);
    assert.equal(view.newToolCalls, 0);
    assert.equal(view.newCheckCalls, 0);
  });
});
