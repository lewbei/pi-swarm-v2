import { appendFile, lstat, mkdir, readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

function escapeRegExp(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function formatTypedValue(node) {
  if (node === null || node === undefined) return "None";
  if (typeof node !== "object") return String(node);
  switch (node.type) {
    case "int":
    case "float":
    case "bool":
      return String(node.value);
    case "NoneType":
      return "None";
    case "str":
      return JSON.stringify(node.value);
    case "list":
      return "[" + (node.items || []).map(formatTypedValue).join(", ") + "]";
    case "tuple": {
      const items = (node.items || []).map(formatTypedValue);
      return "(" + items.join(", ") + (items.length === 1 ? "," : "") + ")";
    }
    case "dict":
      return (
        "{" +
        (node.entries || [])
          .map(([k, v]) => `${formatTypedValue(k)}: ${formatTypedValue(v)}`)
          .join(", ") +
        "}"
      );
    default:
      return JSON.stringify(node);
  }
}

export function formatInputArgs(args) {
  if (!Array.isArray(args)) return formatTypedValue(args);
  return "(" + args.map(formatTypedValue).join(", ") + ")";
}

export function detectVerifierHallucinations({ checkStatus, verifierDecision, firstFailure, verdict }) {
  const hallucinations = [];
  if (!verdict) return hallucinations;
  const combinedText = [
    ...(Array.isArray(verdict.evidence) ? verdict.evidence : []),
    ...(Array.isArray(verdict.blockers) ? verdict.blockers : []),
  ].join("\n");

  if (
    /syntax\s*error|unbalanced\s+parenthes|unclosed\s+parenthes|indentation\s*error/i.test(combinedText) &&
    firstFailure &&
    firstFailure.invoked === true &&
    !firstFailure.exception
  ) {
    hallucinations.push({
      code: "HALLUCINATED_SYNTAX_ERROR",
      message:
        "Verifier claimed a syntax/parentheses error in solution.py, but the deterministic check receipt proves the module loaded and executed cleanly (invoked=true, exception=null).",
    });
  }

  if (firstFailure && firstFailure.expectedFormatted && firstFailure.actualFormatted) {
    const expected = firstFailure.expectedFormatted;
    const actual = firstFailure.actualFormatted;
    const criteria = Array.isArray(firstFailure.criteria) ? firstFailure.criteria : [];
    const receivedExpectedRegex = new RegExp(
      "received\\s+`?" + escapeRegExp(expected) + "`?(?!\\s*,)",
      "i"
    );
    const claimsTypeMismatchOnValueMismatch =
      /type\s+mismatch/i.test(combinedText) &&
      criteria.includes("value_mismatch") &&
      !criteria.includes("output_structure");
    if (
      (expected !== actual && receivedExpectedRegex.test(combinedText)) ||
      claimsTypeMismatchOnValueMismatch
    ) {
      hallucinations.push({
        code: "MISQUOTED_COUNTEREXAMPLE",
        message: `Verifier misquoted the executed counterexample or failure criterion: actual output was ${actual} (expected ${expected}) with criteria=${JSON.stringify(criteria)}.`,
      });
    }
  }

  if (checkStatus === "FAIL" && verifierDecision === "ACCEPT") {
    hallucinations.push({
      code: "CONTRADICTED_CHECK_STATUS",
      message: "Verifier returned ACCEPT despite deterministic check status FAIL.",
    });
  }

  return hallucinations;
}

export function buildWitnessFirstDiagnosis(caseReport) {
  const lines = [];
  lines.push("=== AUTHORITATIVE EXECUTED CHECK WITNESS (DETERMINISTIC GROUND TRUTH) ===");
  lines.push(`Case ID: ${caseReport.caseId} | Check Status: ${caseReport.checkStatus}`);
  if (caseReport.firstFailure) {
    const f = caseReport.firstFailure;
    lines.push(`First Failing Test ID: ${f.caseId} (family: ${f.family || "unknown"})`);
    lines.push(`Executed Input: ${f.inputFormatted}`);
    lines.push(`Expected Output: expected=${f.expectedFormatted}, actual=${f.actualFormatted}`);
    lines.push(`Failure Criteria: ${JSON.stringify(f.criteria || [])}`);
    if (f.exception) {
      lines.push(`Executed Exception: ${f.exception.type}: ${f.exception.message}`);
    } else {
      lines.push("Executed Exception: None (module loaded and function executed without syntax/runtime error)");
    }
  } else {
    lines.push("No failing test cases recorded.");
  }

  if (Array.isArray(caseReport.hallucinations) && caseReport.hallucinations.length > 0) {
    lines.push("");
    lines.push("!!! [WARNING: VERIFIER HALLUCINATION DETECTED] !!!");
    for (const h of caseReport.hallucinations) {
      lines.push(`- [${h.code}] ${h.message}`);
    }
    lines.push(
      "Repair Guidance: Ignore contradicted syntax/output claims in the verifier blocker below and repair the exact executed counterexample above."
    );
  }

  lines.push("");
  lines.push("=== UNVERIFIED VERIFIER BLOCKER (MODEL INTERPRETATION, NOT CERTIFIED) ===");
  lines.push(`Verifier Decision: ${caseReport.verifierDecision || "UNKNOWN"}`);
  const blockers = caseReport.verdict?.blockers || [];
  if (blockers.length > 0) {
    for (const b of blockers) lines.push(`BLOCKER: ${b}`);
  } else {
    lines.push("BLOCKER: None");
  }
  return lines.join("\n");
}

function classifyRevisionStage(revision) {
  const checksStatus = revision.checks?.status || "UNKNOWN";
  const decision = revision.verdict?.decision || "UNKNOWN";
  if (revision.status === "ACCEPTED" && checksStatus === "PASS" && decision === "ACCEPT") {
    return "VERIFIED_ACCEPTED";
  }
  if (revision.workerStatus === "FAILED") {
    return "WORKER_EXECUTION_ERROR";
  }
  if (checksStatus === "UNKNOWN" && revision.checks?.error) {
    return "CHECK_ARTIFACT_INTEGRITY_ERROR";
  }
  if (checksStatus === "FAIL") {
    return "CHECK_COUNTEREXAMPLE_FAILURE";
  }
  if (revision.verifierStatus === "FAILED" || revision.verdict?.protocolFailure) {
    return "VERIFIER_PROTOCOL_FAILURE";
  }
  if (checksStatus === "PASS" && decision === "REJECT") {
    return "VERIFIER_FALSE_BLOCKER_ON_PASS";
  }
  if (checksStatus === "NOT_RUN") {
    return "REVIEW_ONLY_UNVERIFIED";
  }
  return "UNKNOWN_REJECTION";
}

function extractFirstCheckLine(revision) {
  const raw = [revision.checks?.error, revision.checks?.stderr, revision.checks?.stdout, revision.error]
    .filter(v => typeof v === "string" && v.trim())
    .join("\n")
    .trim();
  if (!raw) return "No check output recorded";
  const nonEmpty = raw
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(Boolean);
  if (nonEmpty.length === 0) return "No check output recorded";
  const firstLine = nonEmpty[0];
  const lastLine = nonEmpty.at(-1);
  if (nonEmpty.length > 1 && /^Traceback \(most recent call last\):/i.test(firstLine)) {
    return `${firstLine} -> ${lastLine}`.slice(0, 240);
  }
  return firstLine.slice(0, 240);
}

function inspectSwarmRunObject(report, sourcePath) {
  const trees = (report.trees || []).map(tree => {
    const branches = (tree.branches || []).map(branch => {
      const revisions = (branch.revisions || []).map(rev => ({
        id: rev.id,
        parentRevisionId: rev.parentRevisionId,
        artifactSha256: rev.artifactSha256,
        parentArtifactSha256: rev.parentArtifactSha256,
        artifactChangedFromParent:
          Boolean(rev.artifactSha256 && rev.parentArtifactSha256) &&
          rev.artifactSha256 !== rev.parentArtifactSha256,
        workerStatus: rev.workerStatus,
        checkStatus: rev.checks?.status || "UNKNOWN",
        checkExitCode: rev.checks?.exitCode ?? null,
        verifierDecision: rev.verdict?.decision || "UNKNOWN",
        verifierStatus: rev.verifierStatus || "UNKNOWN",
        acceptanceStatus: rev.acceptanceStatus || rev.status || "UNKNOWN",
        primaryFailureStage: classifyRevisionStage(rev),
        firstFailureSummary: extractFirstCheckLine(rev),
        blockers: rev.verdict?.blockers || [],
      }));

      let stagnationCategory = null;
      if (branch.status === "STAGNATED") {
        if (revisions.length >= 2) {
          const prev = revisions.at(-2);
          const curr = revisions.at(-1);
          stagnationCategory =
            prev.artifactSha256 === curr.artifactSha256
              ? "STAGNATED_SAME_ARTIFACT"
              : "STAGNATED_SAME_FAILURE";
        } else {
          stagnationCategory = "STAGNATED_SINGLE_REVISION";
        }
      }

      return {
        id: branch.id,
        status: branch.status,
        reason: branch.reason || null,
        terminalRevisionId: branch.terminalRevisionId || null,
        stagnationCategory,
        revisions,
      };
    });

    const policyEval = (report.policyEvaluations || []).find(e => e.fromTreeId === tree.id) || null;
    return {
      id: tree.id,
      status: tree.status,
      champion: tree.champion ? `${tree.champion.branchId}/${tree.champion.revisionId}` : null,
      selectionKind: tree.selection?.kind || null,
      selectionReason: tree.selection?.reason || null,
      branches,
      policyEvaluation: policyEval
        ? {
            id: policyEval.id,
            decision: policyEval.decision?.outcome || policyEval.decision?.action || null,
            reason: policyEval.decision?.reason || null,
          }
        : null,
    };
  });

  return {
    kind: "SWARM_RUN",
    sourcePath,
    runStatus: report.status,
    provider: report.provider,
    model: report.model,
    trees,
  };
}

async function readJsonFile(filePath) {
  let raw;
  try {
    raw = await readFile(filePath, "utf8");
  } catch (err) {
    throw new Error(`Cannot inspect target (${filePath}): ${err.message}`);
  }
  try {
    return JSON.parse(raw);
  } catch (err) {
    throw new Error(`Invalid JSON in ${filePath}: ${err.message}`);
  }
}

function extractEmbeddedCheckEvidence(promptText) {
  if (typeof promptText !== "string") return null;
  const marker = "CHECK EVIDENCE (source-linked to this exact revision):\n";
  const start = promptText.indexOf(marker);
  if (start < 0) return null;
  const end = promptText.indexOf("\nWORKER SUMMARY (untrusted):", start);
  if (end < 0) return null;
  try {
    return JSON.parse(promptText.slice(start + marker.length, end));
  } catch {
    return null;
  }
}

async function inspectPilotDirectory(pilotDir) {
  const executablePath = path.join(pilotDir, "executable.json");
  const frozenPath = path.join(pilotDir, "frozen.json");
  const liveDir = path.join(pilotDir, "live");

  const executable = await readJsonFile(executablePath);
  let frozen = null;
  try {
    frozen = await readJsonFile(frozenPath);
  } catch {
    frozen = null;
  }

  let liveFiles = [];
  try {
    liveFiles = await readdir(liveDir);
  } catch {
    liveFiles = [];
  }

  let interruption = null;
  if (liveFiles.includes("interruption.json")) {
    const rawInt = await readJsonFile(path.join(liveDir, "interruption.json"));
    interruption = {
      status: rawInt.status,
      observedAt: rawInt.observedAt,
      completedInitialReviews: rawInt.completedInitialReviews,
      pendingSlot: rawInt.submittedSlotWithoutSavedResponse || null,
      unstartedInitialSlots: rawInt.unstartedInitialSlots,
      reason: rawInt.reason,
    };
  }

  const cases = [];
  for (const execCase of executable.cases || []) {
    const frozenCase = frozen?.cases?.find(c => c.id === execCase.id) || null;
    const embeddedEvidence = extractEmbeddedCheckEvidence(frozenCase?.prompts?.repeat1);

    let checkStatus = embeddedEvidence?.status || null;
    let rawFirstFailure = embeddedEvidence?.executedFailures?.[0] || null;
    let assertionFailureCount = embeddedEvidence?.assertionFailureCount ?? null;

    if (!checkStatus && execCase.receiptFile) {
      const receipt = await readJsonFile(execCase.receiptFile);
      checkStatus = receipt.status;
      rawFirstFailure = receipt.failures?.[0] || null;
      assertionFailureCount = Array.isArray(receipt.failures) ? receipt.failures.length : 0;
    }

    let firstFailure = null;
    if (rawFirstFailure) {
      firstFailure = {
        caseId: rawFirstFailure.caseId,
        family: rawFirstFailure.family || null,
        inputFormatted: formatInputArgs(rawFirstFailure.input),
        expectedFormatted: formatTypedValue(rawFirstFailure.expected),
        actualFormatted: formatTypedValue(rawFirstFailure.actual),
        exception: rawFirstFailure.exception || null,
        invoked: rawFirstFailure.invoked,
        criteria: rawFirstFailure.criteria || [],
      };
    }

    const finalFile = `${execCase.id}-repeat1-final.json`;
    let liveFinal = null;
    if (liveFiles.includes(finalFile)) {
      liveFinal = await readJsonFile(path.join(liveDir, finalFile));
    }

    const verdict = liveFinal?.finalVerdict || null;
    const verifierDecision = verdict?.decision || (liveFinal ? "UNKNOWN" : "NOT_RUN_INTERRUPTED");
    const hallucinations = detectVerifierHallucinations({
      checkStatus,
      verifierDecision,
      firstFailure,
      verdict,
    });

    cases.push({
      caseId: execCase.id,
      candidateGate: execCase.candidate,
      withheldStatus: execCase.withheldStatus,
      checkStatus,
      assertionFailureCount,
      verifierDecision,
      verdict,
      firstFailure,
      hallucinations,
    });
  }

  return {
    kind: "DETERMINISTIC_PILOT",
    sourcePath: pilotDir,
    executableStatus: executable.status,
    cases,
    interruption,
  };
}

export async function inspectProblem(targetPath) {
  const resolved = path.resolve(targetPath);
  let info;
  try {
    info = await lstat(resolved);
  } catch (err) {
    throw new Error(`Cannot inspect target (${resolved}): ${err.message}`);
  }

  if (info.isDirectory()) {
    try {
      await lstat(path.join(resolved, "executable.json"));
      return await inspectPilotDirectory(resolved);
    } catch {
      const runJson = path.join(resolved, "run.json");
      const data = await readJsonFile(runJson);
      return inspectSwarmRunObject(data, runJson);
    }
  }

  const data = await readJsonFile(resolved);
  if (data?.schemaVersion === 2 && Array.isArray(data.trees)) {
    return inspectSwarmRunObject(data, resolved);
  }
  if (Array.isArray(data?.cases) && typeof data?.qualifyingFreshContainers === "number") {
    return await inspectPilotDirectory(path.dirname(resolved));
  }
  throw new Error(`Unsupported diagnostic target schema in ${resolved}`);
}

export function formatProblemReport(report) {
  const lines = [];
  lines.push("================================================================================");
  lines.push(`ROOT-CAUSE DIAGNOSTIC REPORT (${report.kind})`);
  lines.push(`Source: ${report.sourcePath}`);
  lines.push("================================================================================");

  if (report.kind === "SWARM_RUN") {
    lines.push(
      `Run Status: ${report.runStatus} | Provider: ${report.provider} | Model: ${report.model}`
    );
    for (const tree of report.trees) {
      lines.push("");
      lines.push(
        `--- Tree ${tree.id} (${tree.status}) | Champion: ${tree.champion || "none"} ---`
      );
      if (tree.selectionReason) {
        lines.push(`Selection (${tree.selectionKind || "NONE"}): ${tree.selectionReason}`);
      }
      for (const branch of tree.branches) {
        const stagSuffix = branch.stagnationCategory ? ` -> ${branch.stagnationCategory}` : "";
        lines.push(
          `  Branch ${branch.id} [${branch.status}${stagSuffix}] (reason: ${branch.reason || "none"})`
        );
        for (const rev of branch.revisions) {
          const diffTag = rev.artifactChangedFromParent ? "edited-code" : "identical-artifact";
          lines.push(
            `    - ${rev.id} (from ${rev.parentRevisionId}, ${diffTag}): stage=${rev.primaryFailureStage} | checks=${rev.checkStatus} | review=${rev.verifierDecision}`
          );
          if (rev.primaryFailureStage !== "VERIFIED_ACCEPTED") {
            lines.push(`      Check/Error Witness: ${rev.firstFailureSummary}`);
            if (rev.blockers.length > 0) {
              lines.push(`      Verifier Blocker: ${rev.blockers[0].slice(0, 220)}`);
            }
          }
        }
      }
    }
    return lines.join("\n") + "\n";
  }

  if (report.kind === "DETERMINISTIC_PILOT") {
    lines.push(`Executable Gate Status: ${report.executableStatus}`);
    for (const c of report.cases) {
      lines.push("");
      lines.push(
        `--- Case ${c.caseId}: checks=${c.checkStatus} | candidateGate=${c.candidateGate} | withheld=${c.withheldStatus} | verifier=${c.verifierDecision} ---`
      );
      if (c.firstFailure) {
        lines.push(
          `  Executed Witness [${c.firstFailure.caseId}]: input=${c.firstFailure.inputFormatted} -> expected=${c.firstFailure.expectedFormatted}, actual=${c.firstFailure.actualFormatted} (criteria=${JSON.stringify(c.firstFailure.criteria)})`
        );
        if (c.firstFailure.exception) {
          lines.push(
            `  Executed Exception: ${c.firstFailure.exception.type}: ${c.firstFailure.exception.message}`
          );
        }
      }
      if (c.hallucinations.length > 0) {
        lines.push("  [WARNING: VERIFIER HALLUCINATION DETECTED]");
        for (const h of c.hallucinations) {
          lines.push(`    * ${h.code}: ${h.message}`);
        }
      }
      if (c.verdict?.blockers?.length) {
        lines.push(`  Verifier Blocker: ${c.verdict.blockers[0]}`);
      }
    }
    if (report.interruption) {
      const slot = report.interruption.pendingSlot;
      lines.push("");
      lines.push(
        `--- INTERRUPTED SLOT: ${slot?.caseId || "?"}/${slot?.repeat ? "repeat" + slot.repeat : "?"} (attempt ${slot?.logicalAttempt ?? "?"}) ---`
      );
      lines.push(
        `  Last Heartbeat Elapsed: ${slot?.lastHeartbeatElapsedMs ?? "?"}ms | Reason: ${report.interruption.reason}`
      );
      lines.push(
        "  Diagnostic Note: In-flight request was buffered in memory before session.prompt() completed. Use WriteAheadStepJournal to persist IN_FLIGHT receipts prior to provider invocation."
      );
    }
    return lines.join("\n") + "\n";
  }

  return JSON.stringify(report, null, 2) + "\n";
}

export class WriteAheadStepJournal {
  constructor(journalPath) {
    this.journalPath = path.resolve(journalPath);
  }

  async append(entry) {
    await mkdir(path.dirname(this.journalPath), { recursive: true });
    await appendFile(this.journalPath, JSON.stringify(entry) + "\n", "utf8");
    return entry;
  }

  async runWithJournal(meta, fn) {
    const startedAt = new Date().toISOString();
    const began = Date.now();
    await this.append({
      ...meta,
      status: "IN_FLIGHT",
      startedAt,
    });
    try {
      const result = await fn();
      await this.append({
        ...meta,
        status: "COMPLETED",
        startedAt,
        finishedAt: new Date().toISOString(),
        elapsedMs: Date.now() - began,
      });
      return result;
    } catch (error) {
      await this.append({
        ...meta,
        status: "FAILED",
        startedAt,
        finishedAt: new Date().toISOString(),
        elapsedMs: Date.now() - began,
        error: error?.message || String(error),
      });
      throw error;
    }
  }

  async readEntries() {
    const raw = await readFile(this.journalPath, "utf8");
    return raw
      .trim()
      .split(/\r?\n/)
      .filter(Boolean)
      .map(line => JSON.parse(line));
  }
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length < 1) {
    console.error("Usage: node tests/diagnostics/inspect-problem.mjs <RUN_DIR_OR_PILOT_PATH> [--json]");
    process.exitCode = 1;
    return;
  }
  const report = await inspectProblem(args[0]);
  if (args.includes("--json")) {
    process.stdout.write(JSON.stringify(report, null, 2) + "\n");
  } else {
    process.stdout.write(formatProblemReport(report));
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(err => {
    console.error(err.message || String(err));
    process.exitCode = 1;
  });
}
