import { createHash, randomBytes } from 'node:crypto';
import { readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parse } from 'acorn';

export function approvedModelFromReceipt(receipt) {
  return receipt?.approvedModel ?? null;
}

function walk(node, visit) {
  if (!node || typeof node !== 'object') return;
  if (typeof node.type === 'string') visit(node);
  for (const [key, value] of Object.entries(node)) {
    if (key === 'loc' || key === 'start' || key === 'end') continue;
    if (Array.isArray(value)) {
      for (const child of value) walk(child, visit);
    } else if (value && typeof value === 'object') {
      walk(value, visit);
    }
  }
}

export function configuredModelFromSource(source) {
  try {
    const ast = parse(source, { ecmaVersion: 'latest', sourceType: 'module', allowHashBang: true });
    let configured = null;
    walk(ast, node => {
      if (node.type === 'VariableDeclarator' && node.id?.type === 'Identifier'
        && node.id.name === 'DIFFUSIONGEMMA_MODEL' && node.init?.type === 'Literal'
        && typeof node.init.value === 'string') configured = node.init.value;
    });
    return configured;
  } catch {
    return null;
  }
}

async function configuredModelFromRuntime(runtimePath) {
  const keys = ["NVIDIA_API_KEY", "PI_PROVIDER", "PI_MODEL", "PI_CODING_AGENT_DIR"];
  const saved = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  let configDir = null;
  try {
    process.env.NVIDIA_API_KEY = randomBytes(32).toString("hex");
    delete process.env.PI_PROVIDER;
    delete process.env.PI_MODEL;
    const runtime = await import(`${pathToFileURL(runtimePath).href}?nim-model-guard=${Date.now()}`);
    if (typeof runtime.configureDiffusionGemma !== "function") return null;
    configDir = await runtime.configureDiffusionGemma();
    if (!configDir) return null;
    const config = JSON.parse(await readFile(path.join(configDir, "models.json"), "utf8"));
    const provider = Object.values(config.providers || {})[0];
    const selected = process.env.PI_MODEL || provider?.models?.[0]?.id || null;
    const available = Array.isArray(provider?.models) ? provider.models.map(model => model.id) : [];
    return selected && available.includes(selected) ? selected : null;
  } catch {
    return null;
  } finally {
    if (configDir) await rm(configDir, { recursive: true, force: true }).catch(() => {});
    for (const key of keys) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  }
}

export async function checkNimModelGuard({ runtimePath, receiptPath, authorizationPath }) {
  const [source, receiptText, authorizationText] = await Promise.all([
    readFile(runtimePath, 'utf8'),
    readFile(receiptPath, 'utf8'),
    readFile(authorizationPath, 'utf8'),
  ]);
  const receipt = JSON.parse(receiptText);
  const authorization = JSON.parse(authorizationText);
  const approved = approvedModelFromReceipt(receipt);
  const configured = await configuredModelFromRuntime(runtimePath);
  const runtimeSha256 = createHash('sha256').update(source).digest('hex');
  if (!configured || !approved) {
    return { ok: false, reason: 'missing configured or approved model', configured, approved };
  }
  if (configured !== approved) {
    return { ok: false, reason: 'runtime model differs from the approved receipt', configured, approved };
  }
  if (receipt.status !== 'ACTIVE' || authorization.status !== 'ACTIVE') {
    return { ok: false, reason: 'model receipt or authorization is not ACTIVE', configured, approved,
      receiptStatus: receipt.status, authorizationStatus: authorization.status };
  }
  if (authorization.schemaVersion !== 1 || authorization.decision !== 'AUTHORIZED') {
    return { ok: false, reason: 'model substitution authorization is missing or not AUTHORIZED', configured, approved };
  }
  if (authorization.approvedModel !== approved) {
    return { ok: false, reason: 'model substitution authorization names a different model', configured, approved,
      authorizedModel: authorization.approvedModel };
  }
  const authorizedAt = authorization.authorizedAt;
  const timestamp = typeof authorizedAt === 'string' ? Date.parse(authorizedAt) : NaN;
  if (!Number.isFinite(timestamp) || timestamp > Date.now()) {
    return { ok: false, reason: 'model substitution authorization has an invalid or future timestamp',
      configured, approved, authorizedAt };
  }
  if (typeof authorization.authorizedBy !== 'string' || !authorization.authorizedBy.trim()) {
    return { ok: false, reason: 'model substitution authorization is missing its authorizer', configured, approved };
  }
  if (!receipt.substitution?.from
    || authorization.fromModel !== receipt.substitution.from
    || receipt.substitution.to !== approved
    || authorization.authorizedBy !== receipt.substitution.authorizedBy
    || Date.parse(receipt.substitution.decidedAt) !== timestamp) {
    return { ok: false, reason: 'model substitution authorization does not match the receipt provenance',
      configured, approved };
  }
  if (authorization.runtimeSha256 !== runtimeSha256) {
    return { ok: false, reason: 'model substitution authorization is bound to a different runtime hash',
      configured, approved, runtimeSha256, authorizedRuntimeSha256: authorization.runtimeSha256 };
  }
  return { ok: true, configured, approved, status: receipt.status, runtimeSha256,
    authorizedAt: authorization.authorizedAt };
}
