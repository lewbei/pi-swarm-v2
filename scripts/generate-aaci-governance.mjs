// Generate the Phase 8 coverage map and claims ledger from the verified
// verification modules, then run the Phase 6 lints. Reproducible artifact.
import { writeFileSync } from 'node:fs';
import { claimsLedgerLint, coverageLint, ARMS } from '../verification/phase6-harness.mjs';

const out = process.argv[2] ?? 'reports/2026-11-26-aaci-phase2';
const module = (path, symbol) => ({ implementation: `${path}#${symbol}` });
const omitted = (reason) => ({ scopedOmission: reason });

const PHASE7 = 'No held-out task family, independent sealed oracle or successful matched-budget comparison; G2 single-arm evidence only';

const patches = {
  P01: module('verification/phase4-manifest.mjs', 'compileManifest'),
  P02: module('verification/phase4-justification.mjs', 'groundedSupport'),
  P03: module('verification/phase4-decision.mjs', 'decide'),
  P04: module('verification/phase3-durable-store.mjs', 'consumeEvent'),
  P05: module('verification/phase3-resource-ledger.mjs', 'ResourceLedger'),
  P06: module('verification/phase4-peer.mjs', 'PeerTransport'),
  P07: module('verification/phase3-evaluator.mjs', 'evaluateAcceptanceAndCommit'),
  P08: module('verification/phase4-learning-isolation.mjs', 'ExposureRegistry'),
};

const layers = {
  V0: module('verification/phase5-acceptance.mjs', 'projectStatus'),
  V1: module('verification/phase4-justification.mjs', 'groundedSupport'),
  V2: module('verification/phase4-justification.mjs', 'invalidate'),
  V3: module('verification/phase4-decision.mjs', 'decide'),
  V4: module('verification/phase3-durable-store.mjs', 'consumeEvent'),
  V5: module('verification/phase3-evaluator.mjs', 'validateReceipt'),
  V6: module('verification/phase5-acceptance.mjs', 'userReceipt'),
  V7: module('verification/phase3-evaluator.mjs', 'evaluateAcceptanceAndCommit'),
  V8: module('verification/phase6-harness.mjs', 'accountFailure'),
  V9: module('verification/phase4-learning-isolation.mjs', 'ExposureRegistry'),
};

const capabilityIds = Array.from({ length: 23 }, (_, i) => `C${String(i + 1).padStart(2, '0')}`);
const capabilities = Object.fromEntries(capabilityIds.map((id) => [id, omitted(PHASE7)]));
const arms = Object.fromEntries(ARMS.map((a) => [a, omitted('matched-budget live comparison executed; both arms reached VERIFIED_CANDIDATE and no superiority claim was established')]));

const invariantOwners = {
  I01: 'verification/phase3-broker.mjs#Broker.authorise',
  I02: 'verification/phase3-evaluator.mjs#evaluateAcceptanceAndCommit',
  I03: 'verification/phase5-acceptance.mjs#userReceipt',
  I04: 'verification/phase3-evaluator.mjs#validateReceipt',
  I05: 'verification/phase4-justification.mjs#invalidate',
  I06: 'verification/phase3-resource-ledger.mjs#ResourceLedger',
  I07: 'verification/phase3-lease.mjs#LeaseTable',
  I08: 'verification/phase3-durable-store.mjs#consumeEvent',
  I09: 'verification/phase4-learning-isolation.mjs#ExperienceStore',
  I10: 'verification/phase4-peer.mjs#PeerTransport.receive',
  I11: 'verification/phase4-manifest.mjs#manifestAllowsAcceptance',
  I12: 'verification/phase4-learning-isolation.mjs#ExposureRegistry',
  I13: 'verification/phase6-harness.mjs#experimentalContract',
  I14: 'verification/phase4-justification.mjs#acceptanceFenced',
  I15: 'verification/phase4-manifest.mjs#compileManifest',
  I16: 'verification/phase4-justification.mjs#groundedSupport',
  I17: 'verification/phase3-evaluator.mjs#evaluateAcceptanceAndCommit',
  I18: 'verification/phase3-durable-store.mjs#consumeEvent',
  I19: 'verification/phase4-decision.mjs#DecisionLedger',
  I20: 'verification/phase3-resource-ledger.mjs#ResourceLedger',
  I21: 'verification/phase4-learning-isolation.mjs#ExposureRegistry.freshConfirmation',
};
const invariants = Object.fromEntries(
  Array.from({ length: 21 }, (_, i) => {
    const id = `I${String(i + 1).padStart(2, '0')}`;
    return [id, { implementation: invariantOwners[id] }];
  })
);

const coverage = { patches, layers, capabilities, arms, invariants };
writeFileSync(`${out}/coverage-map.json`, `${JSON.stringify(coverage, null, 2)}\n`);

const claims = [
  ['D01', 'Authority-derived manifest rejects omitted and duplicate criteria', 'DEVELOPMENT_TESTED', 'contract', 'yes', 'in-scope: verification module, no live run'],
  ['D02', 'Grounded fixed point and invalidation fence acceptance', 'DEVELOPMENT_TESTED', 'contract', 'yes', 'in-scope: verification module, no live run'],
  ['D03', 'Durable store commits event, state and outbox at one point', 'DEVELOPMENT_TESTED', 'contract', 'yes', 'in-scope: Node 22.23.1 crash-injection prototype'],
  ['D04', 'Matched regression gate has zero new failure names or causes', 'DEVELOPMENT_TESTED', 'contract', 'yes', 'in-scope: worktree pair at 5224b8a, 3 environment-blocked fixtures in both arms'],
  ['L04', 'Corrected runtime with Nemotron Bolt produced a verified candidate on LCB_0', 'LIVE_OBSERVED', 'live_single_arm', 'no', 'single arm, exposed task, development Docker oracle; 1 tree, 8 revisions, A2 passed 42/42 checks and verifier ACCEPT; no comparison or capability gain claimed'],
  ['L05', 'Corrected runtime outperforms the original under matched budget', 'UNRESOLVED', 'none', 'no', 'G3 matched arms both reached VERIFIED_CANDIDATE with 42/42 checks and verifier ACCEPT; comparative claim dropped by pre-registered narrowing rule'],
  ['L01', 'Revised logic solves more unseen tasks than the original', 'UNRESOLVED', 'none', 'no', PHASE7],
  ['L02', 'Cross-task experience improves transfer', 'UNRESOLVED', 'none', 'no', PHASE7],
  ['L03', 'Automatic policy improvement raises capability under equal budget', 'UNRESOLVED', 'none', 'no', PHASE7],
];
const ledger = ['id\tclaim\tstatus\tevidenceLevel\tmatched\tscope\n',
  ...claims.map((r) => `${r.join('\t')}\n`)].join('');
writeFileSync(`${out}/claims-ledger.tsv`, ledger);

const coverageResult = coverageLint(coverage);
const ledgerResult = claimsLedgerLint(claims.map(([id, claim, status, evidenceLevel, matched, scope]) => (
  { claim: id, status, evidenceLevel, matched: matched === 'yes', scope }
)));
console.log(JSON.stringify({ coverage: coverageResult, ledger: ledgerResult }, null, 2));
if (!coverageResult.ok || !ledgerResult.ok) process.exit(1);
