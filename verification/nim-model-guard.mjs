import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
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

export async function checkNimModelGuard({ runtimePath, receiptPath, authorizationPath }) {
  const [source, receiptText, authorizationText] = await Promise.all([
    readFile(runtimePath, 'utf8'),
    readFile(receiptPath, 'utf8'),
    readFile(authorizationPath, 'utf8'),
  ]);
  const receipt = JSON.parse(receiptText);
  const authorization = JSON.parse(authorizationText);
  const approved = approvedModelFromReceipt(receipt);
  const configured = configuredModelFromSource(source);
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
  if (authorization.fromModel !== receipt.substitution?.from
    || receipt.substitution?.to !== approved
    || Date.parse(receipt.substitution?.decidedAt) !== timestamp) {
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
