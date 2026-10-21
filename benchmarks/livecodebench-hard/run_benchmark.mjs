#!/usr/bin/env node
/**
 * Resumable Official LiveCodeBench v6 (Hard) Benchmark Runner for pi_swarm.mjs (80 tasks).
 *
 * - Iterates LCB/0 through LCB/79 in index order.
 * - Never overwrites or resamples any task that already has a directory in
 *   benchmarks/livecodebench-hard/runs/LCB_<N>/out (preserving AGENTS.md non-resampling rules).
 * - Updates benchmarks/livecodebench-hard/runs/scoreboard.json and SCOREBOARD.md after every task.
 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "../..");
const TASKS_ROOT = path.join(HERE, "tasks");
const MANIFEST_PATH = path.join(HERE, "manifest.json");
let SESSION_FOLDER = "runs";
let RUNS_ROOT = path.join(HERE, SESSION_FOLDER);
let SCOREBOARD_JSON = path.join(RUNS_ROOT, "scoreboard.json");
let SCOREBOARD_MD = path.join(HERE, "SCOREBOARD.md");
let PAUSE_FLAG_PATH = path.join(RUNS_ROOT, ".pause-after-current");

function ensureDockerImage(image = "python:3.11-slim") {
  const inspectRes = spawnSync("docker", ["image", "inspect", image], { stdio: "ignore" });
  if (inspectRes.status === 0) return;
  console.log(`[DOCKER] Image ${image} not found locally; pulling ${image} ...`);
  const pullRes = spawnSync("docker", ["pull", image], { stdio: "inherit" });
  if (pullRes.status !== 0) {
    throw new Error(`Failed to pull required Docker image ${image}`);
  }
}

function configureSessionFolder(folderName = "runs") {
  const clean = String(folderName || "runs").trim();
  if (!/^[A-Za-z0-9_.-]{1,64}$/.test(clean) || clean === "tasks" || clean === "library" || clean.startsWith(".")) {
    throw new Error(`Invalid benchmark session folder name: ${clean}`);
  }
  SESSION_FOLDER = clean;
  RUNS_ROOT = path.join(HERE, SESSION_FOLDER);
  fs.mkdirSync(RUNS_ROOT, { recursive: true });
  SCOREBOARD_JSON = path.join(RUNS_ROOT, "scoreboard.json");
  SCOREBOARD_MD = SESSION_FOLDER === "runs" ? path.join(HERE, "SCOREBOARD.md") : path.join(RUNS_ROOT, "SCOREBOARD.md");
  PAUSE_FLAG_PATH = path.join(RUNS_ROOT, ".pause-after-current");
}

function loadManifest() {
  if (!fs.existsSync(MANIFEST_PATH)) return [];
  try {
    return JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"));
  } catch {
    return [];
  }
}

function parseArgs(argv) {
  let start = 0;
  let end = 79;
  let limit = Infinity;
  let retryInterrupted = false;
  let sessionFolder = process.env.PI_SWARM_BENCHMARK_SESSION || "runs";
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--start" && argv[i + 1]) start = Number.parseInt(argv[++i], 10);
    else if (argv[i] === "--end" && argv[i + 1]) end = Number.parseInt(argv[++i], 10);
    else if (argv[i] === "--limit" && argv[i + 1]) limit = Number.parseInt(argv[++i], 10);
    else if ((argv[i] === "--session" || argv[i] === "--runs-dir") && argv[i + 1]) sessionFolder = argv[++i];
    else if (argv[i] === "--retry-interrupted") retryInterrupted = true;
  }
  return { start, end, limit, retryInterrupted, sessionFolder };
}

function validateGuidanceFile() {
  const guidancePath = path.join(HERE, "planner-guidance.json");
  if (!fs.existsSync(guidancePath)) return;
  const doc = JSON.parse(fs.readFileSync(guidancePath, "utf8"));
  if (doc?.schemaVersion !== 1 || !Array.isArray(doc.guidance) || doc.guidance.length > 8) {
    throw new Error(`Invalid planner-guidance.json schema or line count (${doc?.guidance?.length})`);
  }
  const lines = doc.guidance.map((line) => {
    if (typeof line !== "string" || !line.trim()) throw new Error("Planner guidance lines must be nonempty strings");
    return line.replace(/\s+/g, " ").trim();
  });
  const byteLen = Buffer.byteLength(lines.join("\n"));
  if (new Set(lines).size !== lines.length || byteLen > 4096) {
    throw new Error(`Planner guidance is duplicate or exceeds 4096 bytes (${byteLen} bytes)`);
  }
}

function isPreWorkerPlanningDrop(run) {
  if (!run || run.coordinator?.stopReason !== "planning_failed") return false;
  const trees = Array.isArray(run.trees) ? run.trees : [];
  return trees.length <= 1 && trees.every(t => !Array.isArray(t?.branches) || t.branches.length === 0);
}

function isZeroAttemptSetupFailure(run) {
  return (
    run?.coordinator?.stopReason === "setup_failed"
    && (run?.usage?.measuredAttempts ?? 0) === 0
    && (run?.usage?.physicalAttemptAccounting?.nativeHttpAttemptsObserved ?? 0) === 0
  );
}

function summarizeExistingRun(idx, manifestMap) {
  const slug = `LCB_${idx}`;
  const taskId = `LCB/${idx}`;
  const runJsonPath = path.join(RUNS_ROOT, slug, "out", "run.json");
  if (!fs.existsSync(runJsonPath)) return null;
  try {
    const run = JSON.parse(fs.readFileSync(runJsonPath, "utf8"));
    if (isZeroAttemptSetupFailure(run)) return null;
    const meta = manifestMap.get(idx) ?? {};
    const questionId = meta.question_id ?? slug;
    const questionTitle = meta.question_title ?? "";
    const platform = meta.platform ?? "unknown";
    const testtype = meta.testtype ?? "stdin";
    const publicCases = meta.public_cases ?? 0;
    const privateCases = meta.private_cases ?? 0;

    const allTrees = Array.isArray(run.trees) && run.trees.length > 0
      ? run.trees
      : [{ id: "T1", branches: Array.isArray(run.branches) ? run.branches : [] }];
    const treesCount = allTrees.length;
    const activeTree = allTrees.at(-1) ?? null;
    const treeId = activeTree?.id ?? `T${treesCount}`;
    const treeBranches = Array.isArray(activeTree?.branches)
      ? activeTree.branches
      : (Array.isArray(run.branches) ? run.branches : []);
    const verifiedBranches = Array.isArray(run.verifiedCandidates) && run.verifiedCandidates.length > 0
      ? run.verifiedCandidates.length
      : treeBranches.filter(
          (b) => String(b?.status ?? "").toUpperCase() === "SOLVED"
            || b?.finalStatus === "VERIFIED_PASS"
            || b?.verifier?.status === "PASS"
            || b?.check?.passed === true,
        ).length;
    const solved = typeof run.status === "string" && run.status.startsWith("VERIFIED_CANDIDATE");
    const parsedStartedMs = run.startedAt ? Date.parse(run.startedAt) : NaN;
    const parsedFinishedMs = (run.finishedAt ?? run.completedAt) ? Date.parse(run.finishedAt ?? run.completedAt) : NaN;
    const wallElapsedMs = Number.isFinite(parsedStartedMs) && Number.isFinite(parsedFinishedMs) && parsedFinishedMs >= parsedStartedMs
      ? parsedFinishedMs - parsedStartedMs
      : null;
    const elapsedMs = run.runExecution?.elapsedMs
      ?? run.nimHttpTransport?.snapshot?.elapsedMs
      ?? run.nimTransport?.snapshot?.elapsedMs
      ?? run.elapsedMs
      ?? wallElapsedMs;

    let allTreeBranches = 0;
    let totalRevisions = 0;
    let r1SolvedBranches = 0;
    let r2AttemptedBranches = 0;
    let r2RecoveredBranches = 0;
    let promotedBranches = 0;
    let skippedPromotions = 0;
    for (const t of allTrees) {
      for (const b of t?.branches ?? []) {
        allTreeBranches++;
        const revs = Array.isArray(b?.revisions) ? b.revisions : [];
        totalRevisions += revs.length;
        const bSolved = String(b?.status ?? "").toUpperCase() === "SOLVED";
        if (revs.length === 1 && bSolved) r1SolvedBranches++;
        if (revs.length > 1) {
          r2AttemptedBranches++;
          if (bSolved) r2RecoveredBranches++;
        }
      }
      for (const p of t?.memoryPromotions ?? []) {
        if (p?.decision === "PROMOTED" || p?.status === "PROMOTED" || p?.promoted === true) promotedBranches++;
        else skippedPromotions++;
      }
    }
    const terminalR1Solved = treeBranches.filter(
      (b) => Array.isArray(b?.revisions) && b.revisions.length === 1 && String(b?.status ?? "").toUpperCase() === "SOLVED",
    ).length;
    const terminalR2Recovered = treeBranches.filter(
      (b) => Array.isArray(b?.revisions) && b.revisions.length > 1 && String(b?.status ?? "").toUpperCase() === "SOLVED",
    ).length;
    const rescuedByR2 = solved && terminalR1Solved === 0 && terminalR2Recovered > 0;
    const rescuedByCrossTree = solved && treesCount > 1;
    const diagnosticMemoryEntries = Array.isArray(run.diagnosticMemory)
      ? run.diagnosticMemory.length
      : (Array.isArray(run.diagnosticMemory?.entries) ? run.diagnosticMemory.entries.length : 0);
    const verifiedMemoryEntries = Array.isArray(run.verifiedMemory)
      ? run.verifiedMemory.length
      : (Array.isArray(run.verifiedMemory?.entries) ? run.verifiedMemory.entries.length : 0);
    const plannerReceivedCrossTreeDiagnosticMemory = Boolean(activeTree?.memorySection && String(activeTree.memorySection).trim());

    const rawChampionId = run.champion?.revisionId ?? run.champion?.candidateId ?? null;
    const championCandidateId = rawChampionId
      ? (treesCount > 1 ? `${run.champion?.treeId ?? treeId}/${rawChampionId}` : rawChampionId)
      : (treesCount > 1 && verifiedBranches > 0 ? `${treeId}/tied` : null);
    const completedAt = run.completedAt ?? run.finishedAt ?? null;
    const displayStatus = (run.status === "RUNNING" && !completedAt)
      ? "INTERRUPTED"
      : (run.status ?? "UNKNOWN");
    return {
      index: idx,
      taskId,
      slug,
      questionId,
      questionTitle,
      platform,
      testtype,
      runtimeSha256: run.runtimeSha256 ?? null,
      status: displayStatus,
      solved,
      treesCount,
      treeId,
      verifiedBranches,
      totalBranches: treeBranches.length || 4,
      allTreeBranches: allTreeBranches || 4,
      totalRevisions,
      r1SolvedBranches,
      r2AttemptedBranches,
      r2RecoveredBranches,
      rescuedByR2,
      rescuedByCrossTree,
      diagnosticMemoryEntries,
      verifiedMemoryEntries,
      promotedBranches,
      skippedPromotions,
      plannerReceivedCrossTreeDiagnosticMemory,
      championBranch: run.champion?.branchId ?? null,
      championCandidateId,
      elapsedSeconds: typeof elapsedMs === "number" ? Number((elapsedMs / 1000).toFixed(1)) : null,
      publicCases,
      privateCases,
      totalAssertions: publicCases + privateCases,
      completedAt,
    };
  } catch {
    return null;
  }
}

function writeScoreboard(activeSlug = null) {
  fs.mkdirSync(RUNS_ROOT, { recursive: true });
  const manifest = loadManifest();
  const manifestMap = new Map(manifest.map((m) => [m.index, m]));
  const totalTasks = manifest.length || 80;
  const results = [];
  for (let idx = 0; idx < totalTasks; idx++) {
    const summary = summarizeExistingRun(idx, manifestMap);
    if (summary) results.push(summary);
  }
  const completedTasks = results.length;
  const attemptedTasks = results.filter((r) => (r.totalRevisions ?? 0) > 0).length;
  const infraOrInterruptedTasks = results.filter((r) => (r.totalRevisions ?? 0) === 0).length;
  const solvedTasks = results.filter((r) => r.solved).length;
  const totalBranchRuns = results.reduce((acc, r) => acc + r.totalBranches, 0);
  const allTreeBranchRuns = results.reduce((acc, r) => acc + (r.allTreeBranches ?? r.totalBranches), 0);
  const totalTreesExecuted = results.reduce((acc, r) => acc + (r.treesCount ?? 1), 0);
  const verifiedBranchRuns = results.reduce((acc, r) => acc + r.verifiedBranches, 0);
  const totalRevisionsExecuted = results.reduce((acc, r) => acc + (r.totalRevisions ?? 0), 0);
  const r1SolvedBranchRuns = results.reduce((acc, r) => acc + (r.r1SolvedBranches ?? 0), 0);
  const r2AttemptedBranchRuns = results.reduce((acc, r) => acc + (r.r2AttemptedBranches ?? 0), 0);
  const r2RecoveredBranchRuns = results.reduce((acc, r) => acc + (r.r2RecoveredBranches ?? 0), 0);
  const tasksRescuedByR2 = results.filter((r) => r.rescuedByR2).length;
  const tasksRescuedByCrossTree = results.filter((r) => r.rescuedByCrossTree).length;
  const totalDiagnosticMemoryEntries = results.reduce((acc, r) => acc + (r.diagnosticMemoryEntries ?? 0), 0);
  const totalVerifiedMemoryEntries = results.reduce((acc, r) => acc + (r.verifiedMemoryEntries ?? 0), 0);
  const totalPromotedBranches = results.reduce((acc, r) => acc + (r.promotedBranches ?? 0), 0);
  const totalSkippedPromotions = results.reduce((acc, r) => acc + (r.skippedPromotions ?? 0), 0);
  const totalElapsedSeconds = Number(
    results.reduce((acc, r) => acc + (typeof r.elapsedSeconds === "number" ? r.elapsedSeconds : 0), 0).toFixed(1),
  );
  const totalAssertionsVerified = results
    .filter((r) => r.solved)
    .reduce((acc, r) => acc + r.totalAssertions, 0);

  const payload = {
    updatedAt: new Date().toISOString(),
    benchmark: `LiveCodeBench v6 Hard (${totalTasks} tasks)`,
    model: "google/diffusiongemma-26b-a4b-it",
    activeTask: activeSlug,
    completedTasks,
    attemptedTasks,
    infraOrInterruptedTasks,
    totalTasks,
    solvedTasks,
    totalTreesExecuted,
    verifiedBranchRuns,
    totalBranchRuns,
    allTreeBranchRuns,
    totalRevisionsExecuted,
    r1SolvedBranchRuns,
    r2AttemptedBranchRuns,
    r2RecoveredBranchRuns,
    tasksRescuedByR2,
    tasksRescuedByCrossTree,
    memorySummary: {
      diagnosticMemoryEntries: totalDiagnosticMemoryEntries,
      verifiedMemoryEntries: totalVerifiedMemoryEntries,
      promotedBranches: totalPromotedBranches,
      skippedPromotions: totalSkippedPromotions,
    },
    totalElapsedSeconds,
    totalAssertionsVerified,
    results,
  };
  fs.writeFileSync(SCOREBOARD_JSON, JSON.stringify(payload, null, 2) + "\n", "utf8");

  const lines = [
    "# Official LiveCodeBench v6 (Hard) Benchmark Scoreboard (`pi-swarm-v2`)",
    "",
    `- **Updated At**: \`${payload.updatedAt}\``,
    `- **Model**: \`${payload.model}\` (4 parallel shared-plan branches \`A\`–\`D\`)`,
    `- **Active Task**: \`${activeSlug ?? "idle"}\``,
    `- **Completed Tasks**: \`${completedTasks} / ${totalTasks}\` (\`${attemptedTasks}\` worker-attempted, \`${infraOrInterruptedTasks}\` pre-worker infra/interrupted)`,
    `- **Solved Tasks (\`VERIFIED_CANDIDATE*\`)**: \`${solvedTasks} / ${completedTasks}\` (\`${solvedTasks} / ${attemptedTasks || 1}\` on worker-attempted tasks)`,
    `- **Trees Executed**: \`${totalTreesExecuted}\` (\`${tasksRescuedByCrossTree}\` multi-tree \`T1 -> T2 / T3\` rescues)`,
    `- **Verified Branch Executions (Terminal Tree)**: \`${verifiedBranchRuns} / ${totalBranchRuns}\` (\`${verifiedBranchRuns} / ${allTreeBranchRuns}\` across all trees)`,
    `- **Revision & Private Memory Recovery**: \`${r1SolvedBranchRuns}\` solved on \`R1\`, \`${r2RecoveredBranchRuns} / ${r2AttemptedBranchRuns}\` failed-\`R1\` branches recovered on \`R2\` via private episode memory (\`${tasksRescuedByR2}\` tasks rescued solely by \`R2\`)`,
    `- **Memory Governance**: \`${totalPromotedBranches}\` branch memories promoted to \`verifiedMemory\`, \`${totalSkippedPromotions}\` unverified branches blocked (\`SKIPPED\`), \`${totalDiagnosticMemoryEntries}\` cross-tree diagnostic entries`,
    `- **Total Official Test Cases Verified**: \`${totalAssertionsVerified.toLocaleString("en-US")}\``,
    `- **Total Runtime**: \`${totalElapsedSeconds.toLocaleString("en-US")}s\``,
    "",
    "| Task | Problem (`platform:id`) | Title | Cases (Pub + Priv) | Trees | Solved Branches | R1 / R2 Solved | Champion | Time (s) | Status |",
    "| :--- | :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :--- |",
  ];
  for (const r of results) {
    lines.push(
      `| \`${r.taskId}\` | \`${r.platform}:${r.questionId}\` | ${r.questionTitle} | ${r.publicCases} + ${r.privateCases} (${r.totalAssertions}) | \`${r.treesCount > 1 ? `T1->${r.treeId}` : r.treeId}\` | ${r.verifiedBranches} / ${r.totalBranches} | ${r.r1SolvedBranches} R1 / ${r.r2RecoveredBranches} R2 | ${r.championCandidateId ?? (r.verifiedBranches > 0 ? "tied" : "-")} | ${r.elapsedSeconds != null ? `${r.elapsedSeconds}s` : "-"} | \`${r.status}\` |`,
    );
  }
  fs.writeFileSync(SCOREBOARD_MD, lines.join("\n") + "\n", "utf8");
  return payload;
}

function runSingleTask(idx, manifestMap) {
  return new Promise((resolve) => {
    const slug = `LCB_${idx}`;
    const taskDir = path.join(TASKS_ROOT, slug);
    const workspaceDir = path.join(taskDir, "workspace");
    const checkJsonPath = path.join(taskDir, "check.json");
    const taskMdPath = path.join(workspaceDir, "task.md");
    const outDir = path.join(RUNS_ROOT, slug, "out");
    const promptText = fs.readFileSync(taskMdPath, "utf8");

    const guidancePath = path.join(HERE, "planner-guidance.json");
    const t0 = Date.now();
    const meta = manifestMap.get(idx) ?? {};
    console.log(`[${new Date().toISOString()}] STARTING ${slug} (${meta.platform ?? "?"}:${meta.question_id ?? "?"} - ${meta.question_title ?? ""}) ...`);
    const isPlanMode = process.env.PI_SWARM_MODE === "plan";
    const isDynamic = process.env.PI_SWARM_DYNAMIC_TREE === "1";
    const child = spawn(
      process.execPath,
      [path.join(REPO_ROOT, "pi_swarm.mjs"), workspaceDir, outDir, promptText],
      {
        cwd: REPO_ROOT,
        env: {
          ...process.env,
          PI_SWARM_MAX_TREES: process.env.PI_SWARM_MAX_TREES ?? (isDynamic ? "auto" : "3"),
          PI_SWARM_MAX_EXPANSIONS: process.env.PI_SWARM_MAX_EXPANSIONS ?? (isDynamic ? "auto" : "2"),
          PI_SWARM_NIM_REQUESTS_PER_MINUTE: process.env.PI_SWARM_NIM_REQUESTS_PER_MINUTE ?? "40",
          PI_SWARM_NIM_MIN_SPACING_MS: process.env.PI_SWARM_NIM_MIN_SPACING_MS ?? "1500",
          PI_SWARM_NIM_MAX_INFLIGHT: process.env.PI_SWARM_NIM_MAX_INFLIGHT ?? "2",
          PI_SWARM_NIM_MAX_429_RETRIES: process.env.PI_SWARM_NIM_MAX_429_RETRIES ?? "12",
          PI_SWARM_NIM_BACKOFF_BASE_MS: process.env.PI_SWARM_NIM_BACKOFF_BASE_MS ?? "3000",
          PI_SWARM_NIM_MAX_RUN_ATTEMPTS: process.env.PI_SWARM_NIM_MAX_RUN_ATTEMPTS ?? "400",
          PI_SWARM_NIM_WINDOW_PATH: process.env.PI_SWARM_NIM_WINDOW_PATH ?? "/tmp/pi-swarm-nim-window-lcb.json",
          PI_SWARM_EXPERIENCE_LIBRARY: process.env.PI_SWARM_EXPERIENCE_LIBRARY ?? path.join(RUNS_ROOT, "library"),
          ...(isPlanMode ? {} : { PI_SWARM_CHECK: checkJsonPath }),
          ...(fs.existsSync(guidancePath) && !isPlanMode
            ? { PI_SWARM_PLANNER_GUIDANCE: process.env.PI_SWARM_PLANNER_GUIDANCE ?? guidancePath }
            : {}),
        },
        stdio: ["ignore", "pipe", "pipe"],
      },
    );

    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString("utf8");
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString("utf8");
    });
    child.on("close", (code) => {
      const elapsedSec = ((Date.now() - t0) / 1000).toFixed(1);
      const summary = summarizeExistingRun(idx, manifestMap);
      console.log(
        `[${new Date().toISOString()}] FINISHED ${slug} in ${elapsedSec}s (exit=${code}, status=${summary?.status ?? "NO_RUN_JSON"}, trees=${summary?.treesCount ?? 1}, branches=${summary?.verifiedBranches ?? 0}/${summary?.totalBranches ?? 4})`,
      );
      if (code !== 0 && stderr.trim()) {
        console.error(`[${slug} stderr]: ${stderr.trim().slice(-600)}`);
      }
      resolve({ code, elapsedSec, summary, stdout });
    });
  });
}

async function main() {
  validateGuidanceFile();
  const { start, end, limit, retryInterrupted, sessionFolder } = parseArgs(process.argv.slice(2));
  configureSessionFolder(sessionFolder);
  const manifest = loadManifest();
  const manifestMap = new Map(manifest.map((m) => [m.index, m]));
  let executedCount = 0;
  try { fs.rmSync(PAUSE_FLAG_PATH, { force: true }); } catch {}
  writeScoreboard(null);

  for (let idx = start; idx <= end; idx++) {
    if (executedCount >= limit) break;
    if (executedCount > 0 && fs.existsSync(PAUSE_FLAG_PATH)) {
      console.log(`[PAUSE] Graceful pause requested via ${PAUSE_FLAG_PATH}; stopping cleanly at task boundary.`);
      try { fs.rmSync(PAUSE_FLAG_PATH, { force: true }); } catch {}
      break;
    }
    validateGuidanceFile();
    const slug = `LCB_${idx}`;
    const outDir = path.join(RUNS_ROOT, slug, "out");
    const runJsonPath = path.join(outDir, "run.json");
    if (fs.existsSync(runJsonPath)) {
      try {
        const rawRun = JSON.parse(fs.readFileSync(runJsonPath, "utf8"));
        if (isZeroAttemptSetupFailure(rawRun)) {
          console.log(`[CLEANUP] Removing zero-attempt setup_failed directory for ${slug} (${rawRun.error ?? "setup_failed"})`);
          fs.rmSync(path.join(RUNS_ROOT, slug), { recursive: true, force: true });
        } else if (retryInterrupted && (
          rawRun?.status === "INTERRUPTED"
          || (rawRun?.status === "RUNNING" && !rawRun?.completedAt && !rawRun?.finishedAt)
          || isPreWorkerPlanningDrop(rawRun)
        )) {
          const archiveDir = path.join(RUNS_ROOT, slug, `archived-interrupted-${Date.now()}`);
          console.log(`[ARCHIVE] Moving interrupted/pre-worker-failed run ${slug}/out to ${archiveDir}`);
          fs.renameSync(outDir, archiveDir);
        }
      } catch {}
    }
    const existing = summarizeExistingRun(idx, manifestMap);
    if (existing) {
      console.log(`[SKIP] ${slug} already completed (${existing.status}, ${existing.verifiedBranches}/${existing.totalBranches} branches)`);
      continue;
    }
    if (fs.existsSync(outDir)) {
      console.log(`[SKIP] ${slug} has an existing output directory (${outDir}); skipping to avoid resampling.`);
      continue;
    }
    const taskMdPath = path.join(TASKS_ROOT, slug, "workspace", "task.md");
    if (!fs.existsSync(taskMdPath)) {
      console.error(`[ERROR] Missing prepared task ${taskMdPath}; run prepare_task.py first.`);
      process.exitCode = 1;
      break;
    }
    writeScoreboard(slug);
    ensureDockerImage("python:3.11-slim");
    await runSingleTask(idx, manifestMap);
    if (fs.existsSync(runJsonPath)) {
      const postRun = JSON.parse(fs.readFileSync(runJsonPath, "utf8"));
      if (isZeroAttemptSetupFailure(postRun)) {
        throw new Error(`Aborting benchmark loop: ${slug} failed in setup with zero provider attempts (${postRun.error ?? "setup_failed"})`);
      }
    }
    executedCount++;
    const board = writeScoreboard(null);
    console.log(
      `[SCOREBOARD] Solved ${board.solvedTasks}/${board.completedTasks} completed tasks (${board.verifiedBranchRuns}/${board.totalBranchRuns} branches, ${board.totalAssertionsVerified} test cases)`,
    );
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
