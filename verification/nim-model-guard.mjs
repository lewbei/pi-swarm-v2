import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';

export function approvedModelFromReceipt(receipt) {
  return receipt?.approvedModel ?? null;
}

export function configuredModelFromSource(source) {
  const match = source.match(/const DIFFUSIONGEMMA_MODEL = "([^"]+)"/);
  return match ? match[1] : null;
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
  if (authorization.runtimeSha256 !== runtimeSha256) {
    return { ok: false, reason: 'model substitution authorization is bound to a different runtime hash',
      configured, approved, runtimeSha256, authorizedRuntimeSha256: authorization.runtimeSha256 };
  }
  return { ok: true, configured, approved, status: receipt.status, runtimeSha256,
    authorizedAt: authorization.authorizedAt };
}
