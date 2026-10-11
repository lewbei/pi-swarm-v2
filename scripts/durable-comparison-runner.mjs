import { createHash, randomUUID } from "node:crypto";
import { mkdir, open, readFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

const sha256Pattern = /^[a-f0-9]{64}$/;
const expectedArmIds = ["baseline", "pi_swarm"];
const checkerDigest = "sha256:da047cb8f9d1d98e5c070f5300ba9f7274e33b8fc0e5be5ed88740aed1b95ba9";
const Q1_LIMITS = Object.freeze({ totalPhysicalAttempts: 24, attemptsPerRollingMinute: 10,
  minimumDispatchSpacingMs: 6_000, maximumInflight: 1, maximumRetries: 0, deadlineMs: 1_200_000 });
const hash = value => createHash("sha256").update(value).digest("hex");

function validateManifest(manifest) {
  if (!manifest || typeof manifest !== "object" || Array.isArray(manifest)) throw new Error("Comparison manifest must be an object");
  if (!sha256Pattern.test(manifest.sourceIdentitySha256 || "") || !sha256Pattern.test(manifest.taskSha256 || "")) {
    throw new Error("Comparison manifest must bind the exact source and task SHA-256 identities");
  }
  if (manifest.model?.provider !== "nvidia-diffusiongemma"
    || manifest.model?.id !== "google/diffusiongemma-26b-a4b-it"
    || manifest.model?.api !== "openai-completions"
    || !sha256Pattern.test(manifest.decodingSettingsSha256 || "")
    || manifest.checkerImageDigest !== checkerDigest || !sha256Pattern.test(manifest.parserSha256 || "")
    || !sha256Pattern.test(manifest.authorizationReceiptSha256 || "")) {
    throw new Error("Comparison manifest must bind the authorized model, decoding, checker, parser, and run authorization");
  }
  if (!Array.isArray(manifest.arms) || manifest.arms.length !== 2
    || manifest.arms.some((arm, index) => arm?.id !== expectedArmIds[index]
      || !sha256Pattern.test(arm.promptSha256 || "") || !sha256Pattern.test(arm.systemPromptSha256 || "")
      || !sha256Pattern.test(arm.stateIdentitySha256 || ""))
    || manifest.arms[0].stateIdentitySha256 === manifest.arms[1].stateIdentitySha256) {
    throw new Error("Comparison arms must be baseline then pi_swarm, each with prompt, system, and independent-state hashes");
  }
  const limits = manifest.limits;
  if (!limits || Object.entries(Q1_LIMITS).some(([key, value]) => limits[key] !== value)) {
    throw new Error("Comparison manifest must preserve the authorized Q1 attempt, spacing, inflight, retry, and deadline limits");
  }
  if (!Number.isInteger(manifest.remainingAttemptBudget) || manifest.remainingAttemptBudget < 0
    || manifest.remainingAttemptBudget > Q1_LIMITS.totalPhysicalAttempts
    || !sha256Pattern.test(manifest.accountingReceiptSha256 || "")) {
    throw new Error("Comparison manifest must bind reconciled remaining attempts to an accounting receipt");
  }
  return manifest;
}

async function syncDirectory(directory) {
  const handle = await open(directory, "r");
  try { await handle.sync(); } finally { await handle.close(); }
}

async function writeExclusiveDurable(file, bytes) {
  const handle = await open(file, "wx", 0o600);
  try {
    await handle.writeFile(bytes);
    await handle.sync();
  } finally { await handle.close(); }
}

async function appendDurable(journalPath, record) {
  const handle = await open(journalPath, "a", 0o600);
  try {
    await handle.writeFile(JSON.stringify(record) + "\n");
    await handle.sync();
  } finally { await handle.close(); }
}

export async function prepareDurableComparisonRun({ outputDirectory, manifest, now = () => new Date().toISOString() }) {
  validateManifest(manifest);
  const directory = path.resolve(outputDirectory);
  await mkdir(directory, { recursive: false, mode: 0o700 });
  await syncDirectory(path.dirname(directory));
  const frozen = { ...manifest, schemaVersion: 1, state: "PREPARED_NO_DISPATCH", createdAtUtc: now() };
  const manifestText = JSON.stringify(frozen, null, 2) + "\n";
  const manifestPath = path.join(directory, "RUN_MANIFEST.json");
  const journalPath = path.join(directory, "attempt-journal.jsonl");
  await writeExclusiveDurable(manifestPath, manifestText);
  await writeExclusiveDurable(journalPath, JSON.stringify({ event: "comparison_prepared", atUtc: frozen.createdAtUtc,
    manifestSha256: hash(manifestText), sourceIdentitySha256: frozen.sourceIdentitySha256,
    taskSha256: frozen.taskSha256 }) + "\n");
  await syncDirectory(directory);
  return { directory, manifestPath, journalPath, manifestSha256: hash(manifestText), manifest: frozen };
}

export async function runDurableTwoArmComparison({ outputDirectory, manifest, dispatchArm, now = () => new Date().toISOString() }) {
  if (typeof dispatchArm !== "function") throw new Error("An explicit submission adapter is required; no implicit provider adapter is available");
  validateManifest(manifest);
  if (manifest.remainingAttemptBudget < 2) throw new Error("Two-arm comparison needs at least two reconciled physical attempts remaining");
  const prepared = await prepareDurableComparisonRun({ outputDirectory, manifest, now });
  const outcomes = [];
  for (const arm of prepared.manifest.arms) {
    const attemptId = randomUUID();
    const base = { attemptId, armId: arm.id, promptSha256: arm.promptSha256,
      systemPromptSha256: arm.systemPromptSha256, stateIdentitySha256: arm.stateIdentitySha256 };
    await appendDurable(prepared.journalPath, { event: "attempt_prepared", atUtc: now(), ...base });
    await appendDurable(prepared.journalPath, { event: "submission_may_begin", atUtc: now(), ...base });
    let receipt;
    try {
      receipt = await dispatchArm({ attemptId, arm, manifest: prepared.manifest });
    } catch (error) {
      await appendDurable(prepared.journalPath, { event: "submission_outcome_uncertain", atUtc: now(), ...base,
        errorCode: typeof error?.code === "string" ? error.code : "ADAPTER_ERROR" });
      throw error;
    }
    const receiptText = JSON.stringify(receipt);
    if (typeof receiptText !== "string") throw new Error("Submission adapter must return a JSON-serializable receipt");
    const receiptPath = path.join(prepared.directory, `arm-${arm.id}-${attemptId}.receipt.json`);
    await writeExclusiveDurable(receiptPath, receiptText + "\n");
    await syncDirectory(prepared.directory);
    const receiptBytes = Buffer.byteLength(receiptText + "\n");
    await appendDurable(prepared.journalPath, { event: "submission_returned", atUtc: now(), ...base,
      receiptFile: path.basename(receiptPath), receiptBytes, receiptSha256: hash(receiptText + "\n") });
    outcomes.push({ attemptId, armId: arm.id, receiptPath, receipt });
  }
  await appendDurable(prepared.journalPath, { event: "comparison_complete", atUtc: now(), attempts: outcomes.length });
  return { ...prepared, outcomes };
}

function parseCli(argv) {
  const values = {};
  for (let index = 0; index < argv.length; index += 2) {
    const key = argv[index], value = argv[index + 1];
    if (!key?.startsWith("--") || !value || values[key]) throw new Error("Usage: durable-comparison-runner.mjs --manifest FILE --output-directory NEW_DIR");
    values[key] = value;
  }
  if (Object.keys(values).length !== 2 || !values["--manifest"] || !values["--output-directory"]) {
    throw new Error("Usage: durable-comparison-runner.mjs --manifest FILE --output-directory NEW_DIR");
  }
  return values;
}

const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : null;
if (invokedPath && pathToFileURL(invokedPath).href === import.meta.url) {
  try {
    const options = parseCli(process.argv.slice(2));
    const manifest = JSON.parse(await readFile(options["--manifest"], "utf8"));
    const prepared = await prepareDurableComparisonRun({ outputDirectory: options["--output-directory"], manifest });
    process.stdout.write(JSON.stringify({ status: "PREPARED_NO_DISPATCH", directory: prepared.directory,
      manifestSha256: prepared.manifestSha256, journalPath: prepared.journalPath }) + "\n");
  } catch (error) {
    process.stderr.write((error instanceof Error ? error.message : String(error)) + "\n");
    process.exitCode = 1;
  }
}
