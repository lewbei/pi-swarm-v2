// Guard: the production NIM model cannot change without updating the recorded
// receipt and the decision log. Prevents a silent model substitution.
import { readFile } from 'node:fs/promises';

export function approvedModelFromReceipt(receipt) {
  return receipt?.approvedModel ?? null;
}

export function configuredModelFromSource(source) {
  const match = source.match(/const DIFFUSIONGEMMA_MODEL = "([^"]+)"/);
  return match ? match[1] : null;
}

export async function checkNimModelGuard({ runtimePath, receiptPath, decisionLogPath }) {
  const [source, receiptText, decisionText] = await Promise.all([
    readFile(runtimePath, 'utf8'),
    readFile(receiptPath, 'utf8'),
    readFile(decisionLogPath, 'utf8'),
  ]);
  const receipt = JSON.parse(receiptText);
  const approved = approvedModelFromReceipt(receipt);
  const configured = configuredModelFromSource(source);
  const substitutionRecorded = decisionText.includes(approved) || decisionText.includes('model substitution');
  if (!configured || !approved) {
    return { ok: false, reason: 'missing configured or approved model', configured, approved };
  }
  if (configured !== approved) {
    return {
      ok: false,
      reason: 'runtime model differs from the approved receipt; record a decision and update the receipt before changing it',
      configured, approved, substitutionRecorded,
    };
  }
  if (receipt.status !== 'ACTIVE') {
    return { ok: false, reason: 'model receipt status is not ACTIVE', configured, approved,
      status: receipt.status, substitutionRecorded };
  }
  if (!substitutionRecorded) {
    return { ok: false, reason: 'substitution decision is not recorded in the decision log',
      configured, approved, status: receipt.status, substitutionRecorded };
  }
  return { ok: true, configured, approved, status: receipt.status, substitutionRecorded };
}
