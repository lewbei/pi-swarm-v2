import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const task = "Implement the complete has_close_elements task; preserve inputs and use strict threshold comparison.";
async function run(mode, trees = "1") {
  const persisted = process.env.PI_SWARM_SHARED_PLAN_EVIDENCE_ROOT;
  const folder = persisted ? path.join(path.resolve(persisted), mode) : await mkdtemp(path.join(os.tmpdir(), "shared-plan-"));
  if (persisted) await mkdir(folder, { recursive: true });
  const out = path.join(folder, "run");
  const env = { ...process.env, PATH: path.join(root, "tests/mocks") + path.delimiter + process.env.PATH,
    PI_PROVIDER: "mock", PI_MODEL: "mock", PI_SWARM_SDK_MODULE: path.join(root, "tests/mocks/pi-sdk.mjs"),
    PI_SWARM_MAX_TREES: trees, PI_SWARM_MAX_EXPANSIONS: "3", PI_SWARM_MAX_STAGNANT_EXPANSIONS: "1",
    PI_SWARM_POLICY_IMPROVEMENT: "0", PI_SWARM_CHECK: path.join(root, "tests/fixtures/check.json"),
    SWARM_TEST_OUTPUT_DIR: out, SWARM_TEST_MODE: mode, SWARM_TEST_RECORD_PROMPTS: "1" };
  delete env.PI_SWARM_MAX_ROUNDS;
  delete env.NODE_TEST_CONTEXT; // Spawn an ordinary CLI, not a nested Node test process.
  const runtime = process.env.PI_SWARM_SHARED_PLAN_RUNTIME || path.join(root, "pi_swarm.mjs");
  const child = spawn(process.execPath, [runtime, path.join(root, "tests/fixtures/workspace"), out, task], {cwd:folder,env});
  let output = "";
  child.stdout.on("data", chunk => output += chunk); child.stderr.on("data", chunk => output += chunk);
  const code = await new Promise((resolve,reject) => {child.once("error",reject);child.once("close",resolve);});
  if (persisted) await writeFile(path.join(folder,"cli.log"),output,{flag:"wx"});
  const report = JSON.parse(await readFile(path.join(out,"run.json"),"utf8"));
  const calls = (await readFile(path.join(out,"sdk-calls.jsonl"),"utf8")).trim().split("\n").map(JSON.parse);
  const events = (await readFile(path.join(out,"events.jsonl"),"utf8")).trim().split("\n").map(JSON.parse);
  return {code,report,calls,events,output,cleanup:() => persisted ? Promise.resolve() : rm(folder,{recursive:true,force:true})};
}
function assertSharedTree(result, tree) {
  assert.equal(tree.plannerCalls,1);
  assert.equal(tree.plan.assignments.length,4);
  assert.deepEqual(tree.branches.map(branch => branch.id),["A","B","C","D"]);
  const content = ({strategy,instruction,focus}) => ({strategy,instruction,focus});
  const shared = content(tree.plan.assignments[0]);
  const workers = result.calls.filter(call => call.role === "worker" && call.prompt.includes("TREE ID: " + tree.id + "\n"));
  assert.equal(new Set(workers.map(call => call.cwd)).size,workers.length);
  for (const [index,branch] of tree.branches.entries()) {
    assert.equal(branch.assignment.branch,index+1);
    assert.deepEqual(content(branch.assignment),shared);
    const first = workers.find(call => call.prompt.includes("REVISION ID: " + branch.id + "1\n"));
    assert.ok(first);
    assert.ok(first.prompt.includes("TASK:\n" + task + "\n"));
    assert.deepEqual(JSON.parse(first.prompt.split("SHARED SOLUTION PLAN:\n")[1].split("\nTREE PLAN SUMMARY:")[0]),shared);
    assert.equal(branch.seed.artifactSha256,result.report.baselineSha256);
    for (const revision of branch.revisions) {
      assert.ok(revision.memoryReceipt.suppliedPrivateMemoryIds.every(id => id.includes("/" + tree.id + "/" + branch.id)));
      assert.deepEqual(revision.memoryReceipt.sharedMemorySuppliedIds,[]);
      if (revision.id.endsWith("1")) assert.equal(revision.memoryReceipt.suppliedRevisionDiagnosis,null);
    }
  }
  for (const call of workers) {
    const plan = call.prompt.split("SHARED SOLUTION PLAN:\n")[1].split("\nTREE PLAN SUMMARY:")[0];
    assert.equal(plan,JSON.stringify(shared),"same shared plan bytes reach initial and continuing workers");
  }
  const board = result.events.findIndex(event => event.type === "evidence_board_finalized" && event.treeId === tree.id);
  const ends = result.events.map((event,index) => ({event,index})).filter(item => item.event.type === "branch_end" && item.event.treeId === tree.id);
  assert.equal(ends.length,4); assert.ok(ends.every(item => item.index < board));
}
test("one shared planner plan reaches four complete independent attempts and their own repairs",async () => {
  const result = await run("mixed");
  try {
    assert.equal(result.code,0,result.output);
    assertSharedTree(result,result.report.trees[0]);
    const tree=result.report.trees[0];
    assert.deepEqual(tree.branches.map(branch=>branch.status),["SOLVED","SOLVED","STAGNATED","FAILED"]);
    assert.deepEqual(tree.branches.map(branch=>branch.revisions.length),[1,2,2,1]);
    const b=tree.branches[1], repair=b.revisions[1];
    assert.equal(repair.parentRevisionId,"B1"); assert.equal(repair.workspaceContinuityVerified,true);
    assert.equal(repair.memoryReceipt.suppliedRevisionDiagnosis,b.revisions[0].diagnosis);
    assert.equal(result.report.champion.branchId,"A");
  } finally {await result.cleanup();}
});
test("a later tree plans again and shares its fresh plan without adopting private histories",async () => {
  const result=await run("replan","2");
  try {
    assert.equal(result.code,0,result.output); assert.equal(result.report.trees.length,2);
    for(const tree of result.report.trees) assertSharedTree(result,tree);
    assert.notDeepEqual(result.report.trees[0].plan.assignments[0].focus,result.report.trees[1].plan.assignments[0].focus);
    assert.equal(result.report.champion.treeId,"T2");
  } finally {await result.cleanup();}
});
test("old four-strategy planner output fails closed instead of choosing a fallback plan",async () => {
  const result=await run("planner-legacy-four");
  try {
    assert.equal(result.code,1); assert.equal(result.report.status,"FAILED");
    assert.equal(result.report.coordinator.stopReason,"planning_failed");
    assert.equal(result.report.trees[0].plannerRepairAttempts.length,1);
    assert.deepEqual(result.report.trees[0].branches,[]); assert.equal(result.report.champion,null);
    assert.ok(result.calls.every(call=>call.role==="planner"));
  } finally {await result.cleanup();}
});
test("parseBranchPlan recovers unescaped LaTeX backslashes and normalizes flat or string-assignment shared plans while rejecting invalid shapes", async () => {
  const { parseBranchPlan } = await import("../pi_swarm.mjs");
  const flatLatex = String.raw`{"summary":"Solve for 1 \le N \le 10^5","strategy":"Use O(N \log N) Fenwick tree","instruction":"Compute \sum_{i=1}^N a_i \pmod{10^9+7}","focus":["Check N=1","Verify \pmod{10^9+7}"]}`;
  const parsedFlat = parseBranchPlan(flatLatex);
  assert.equal(parsedFlat.assignments.length, 4);
  assert.equal(parsedFlat.assignments[0].strategy, String.raw`Use O(N \log N) Fenwick tree`);
  assert.deepEqual(parsedFlat.assignments[0].focus, ["Check N=1", String.raw`Verify \pmod{10^9+7}`]);

  const stringAssignment = JSON.stringify({
    summary: "Bitmask DP over grid states",
    assignment: "Implement profile DP in solution.py and write answer.txt.",
    focus: ["Base case N=0", "Modulo arithmetic"],
  });
  const parsedString = parseBranchPlan(stringAssignment);
  assert.equal(parsedString.assignments.length, 4);
  assert.equal(parsedString.assignments[0].strategy, "Bitmask DP over grid states");
  assert.equal(parsedString.assignments[0].instruction, "Implement profile DP in solution.py and write answer.txt.");

  const arrayInstructionPlan = JSON.stringify({
    summary: "Maximum weight matching on top-M candidate cakes.",
    strategy: "Select top 400 cakes per dimension and run max-weight matching.",
    instruction: [
      "Read N and K, then N cakes with (X, Y, Z).",
      "Collect unique indices of top 400 cakes in X, Y, Z.",
      "Output the total weight for K pairs.",
    ],
    focus: ["Top 400 candidate reduction", "Complexity within N=10^5"],
  });
  const parsedArrayInstruction = parseBranchPlan(arrayInstructionPlan);
  assert.equal(parsedArrayInstruction.assignments.length, 4);
  assert.match(parsedArrayInstruction.assignments[0].instruction, /Read N and K[\s\S]*Collect unique indices/);

  assert.throws(() => parseBranchPlan(JSON.stringify({
    summary: "Bad focus",
    assignment: { strategy: "S", instruction: "I", focus: "scalar" },
  })), /Planner shared assignment had an invalid shape/);
});

