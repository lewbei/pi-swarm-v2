import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { chmod, cp, lstat, readFile, readdir, readlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Preserved run.json files can retain the absolute root used by the source
// machine. Tests resolve only that exact prefix to the corresponding checkout
// path; the archived JSON bytes are never rewritten.
export const HISTORICAL_CHECKOUT_ROOT = "/home/lewbei/deep_learning/pi-swarm-v2";
export const CURRENT_CHECKOUT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const CLOUD_PACKAGE_RECEIPT = path.join(CURRENT_CHECKOUT_ROOT, "docs/cloud-package.json");
let modeManifestPromise;

async function modeManifest() {
  modeManifestPromise ??= (async () => {
    const receipt = JSON.parse(await readFile(CLOUD_PACKAGE_RECEIPT, "utf8"));
    assert.equal(receipt.originalRoot, HISTORICAL_CHECKOUT_ROOT,
      "permission restoration must use the checked-in receipt for this exact historical checkout");
    return {
      files: new Map(receipt.files.map(item => [item.path, item])),
      directories: new Map(receipt.directoryModes.map(item => [item.path, item.originalMode])),
    };
  })();
  return modeManifestPromise;
}

export function resolveHistoricalArtifactPath(value) {
  assert.equal(typeof value, "string", "historical artifact path must be a string");
  const normalized = path.normalize(value);
  if (normalized !== HISTORICAL_CHECKOUT_ROOT
    && !normalized.startsWith(HISTORICAL_CHECKOUT_ROOT + path.sep)) return value;

  const relative = path.relative(HISTORICAL_CHECKOUT_ROOT, normalized);
  const mapped = path.resolve(CURRENT_CHECKOUT_ROOT, relative);
  const withinCheckout = mapped === CURRENT_CHECKOUT_ROOT
    || mapped.startsWith(CURRENT_CHECKOUT_ROOT + path.sep);
  assert.ok(withinCheckout, "historical path mapping must stay inside the checkout");
  return mapped;
}

// Copy selected historical evidence into a disposable test directory, verify
// its bytes against the cloud package receipt, and restore only the copied
// files/directories to their recorded modes. The checked-in archive is never
// chmod'd or rewritten.
export async function copyHistoricalArtifactForTest(value, destination) {
  const source = path.resolve(resolveHistoricalArtifactPath(value));
  const relativeRoot = path.relative(CURRENT_CHECKOUT_ROOT, source);
  assert.ok(relativeRoot && !relativeRoot.startsWith(`..${path.sep}`) && relativeRoot !== ".."
    && !path.isAbsolute(relativeRoot), "historical artifact copy must stay inside the checkout");
  const destinationPath = path.resolve(destination);
  const manifest = await modeManifest();
  const isUntrackedPycache = candidatePath => {
    const relative = path.relative(CURRENT_CHECKOUT_ROOT, candidatePath).split(path.sep).join("/");
    if (!relative.split("/").includes("__pycache__")) return false;
    return !manifest.directories.has(relative) && !manifest.files.has(relative);
  };
  await cp(source, destinationPath, {
    recursive: true,
    dereference: false,
    preserveTimestamps: true,
    filter: candidatePath => !isUntrackedPycache(candidatePath),
  });

  const applyRecordedMode = async (sourcePath, destinationPath) => {
    if (isUntrackedPycache(sourcePath)) return;
    const relative = path.relative(CURRENT_CHECKOUT_ROOT, sourcePath).split(path.sep).join("/");
    const info = await lstat(sourcePath);
    if (info.isSymbolicLink()) {
      const receipt = manifest.files.get(relative);
      assert.equal(receipt?.kind, "symlink", `missing symlink receipt for ${relative}`);
      const target = await readlink(sourcePath);
      assert.equal(target, receipt.target, `historical symlink target changed for ${relative}`);
      assert.equal(await readlink(destinationPath), target, `copied historical symlink changed for ${relative}`);
      assert.equal(createHash("sha256").update(target).digest("hex"), receipt.sha256,
        `historical symlink bytes changed for ${relative}`);
      return;
    }
    if (info.isDirectory()) {
      const recordedMode = manifest.directories.get(relative);
      assert.ok(recordedMode, `missing directory mode receipt for ${relative}`);
      for (const name of await readdir(sourcePath)) {
        await applyRecordedMode(path.join(sourcePath, name), path.join(destinationPath, name));
      }
      await chmod(destinationPath, Number.parseInt(recordedMode, 8));
      return;
    }
    assert.ok(info.isFile(), `unsupported historical artifact type at ${relative}`);
    const receipt = manifest.files.get(relative);
    assert.equal(receipt?.kind, "file", `missing file receipt for ${relative}`);
    const sourceBytes = await readFile(sourcePath);
    const bytes = await readFile(destinationPath);
    assert.deepEqual(bytes, sourceBytes, `copied historical artifact bytes changed for ${relative}`);
    assert.equal(bytes.length, receipt.bytes, `historical artifact size changed for ${relative}`);
    assert.equal(createHash("sha256").update(bytes).digest("hex"), receipt.sha256,
      `historical artifact bytes changed for ${relative}`);
    await chmod(destinationPath, Number.parseInt(receipt.originalMode, 8));
  };

  await applyRecordedMode(source, destinationPath);
  return destinationPath;
}

// Build a derived in-memory report view for read-only inspectors. This maps
// filesystem locations only; it leaves the saved receipt and its bytes intact.
export function relocateHistoricalReportForTest(report) {
  const view = structuredClone(report);
  const visit = value => {
    if (Array.isArray(value)) {
      for (let index = 0; index < value.length; index++) value[index] = visit(value[index]);
      return value;
    }
    if (value && typeof value === "object") {
      for (const [key, nested] of Object.entries(value)) value[key] = visit(nested);
      return value;
    }
    if (typeof value === "string" && path.isAbsolute(value)) return resolveHistoricalArtifactPath(value);
    return value;
  };
  return visit(view);
}

// Copy one saved run and its referenced baseline into a disposable test view.
// The archived JSON remains unchanged; only paths in the temporary run.json
// are rebased so inspectors fingerprint receipt-mode copies after cloud transfer.
export async function copyHistoricalRunForTest(value, destination) {
  const source = path.resolve(resolveHistoricalArtifactPath(value));
  const destinationPath = path.resolve(destination);
  await copyHistoricalArtifactForTest(source, destinationPath);

  const runFile = path.join(destinationPath, "run", "run.json");
  const report = relocateHistoricalReportForTest(JSON.parse(await readFile(runFile, "utf8")));
  assert.equal(typeof report.workspace, "string", "historical run must bind its original workspace");
  report.workspace = await copyHistoricalArtifactForTest(report.workspace,
    path.join(destinationPath, "_mode-restored-baseline"));

  const rebaseEvidencePath = value => {
    if (typeof value !== "string" || !path.isAbsolute(value)) return value;
    const resolved = path.resolve(value);
    if (resolved !== source && !resolved.startsWith(source + path.sep)) return value;
    return path.join(destinationPath, path.relative(source, resolved));
  };
  const rebase = value => {
    if (Array.isArray(value)) return value.map(rebase);
    if (value && typeof value === "object") {
      for (const key of Object.keys(value)) value[key] = rebase(value[key]);
      return value;
    }
    return rebaseEvidencePath(value);
  };
  const view = rebase(report);
  view.workspace = report.workspace;
  if (typeof view.check?.files === "string" && path.isAbsolute(view.check.files)) {
    const checkPath = path.resolve(view.check.files);
    if (!checkPath.startsWith(destinationPath + path.sep)) {
      view.check.files = await copyHistoricalArtifactForTest(view.check.files,
        path.join(destinationPath, "_mode-restored-checks"));
    }
  }
  await writeFile(runFile, JSON.stringify(view));
  return destinationPath;
}
