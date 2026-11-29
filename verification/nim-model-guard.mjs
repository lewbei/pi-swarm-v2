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

function substitutionDecisionRecorded(decisionText, approved) {
  return decisionText.split(/\r?\n/).some(line => {
    const columns = line.split("\t");
    if (columns.length < 5) return false;
    const status = columns[4].trim().toLowerCase();
    const decision = columns.slice(1, 4).join(" ");
    if (status !== "verified" || !decision.includes(approved)) return false;
    if (/\b(?:reject|denied|blocked|refused|not authori[sz]ed)\b/i.test(decision)) return false;
    return /\b(?:authori[sz]|substitut|changed|wired|approved)\b/i.test(decision);
  });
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
  const substitutionRecorded = substitutionDecisionRecorded(decisionText, approved);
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
