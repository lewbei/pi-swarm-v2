"""Bind report anomaly attribution to the actual controller attempt ledger."""
import json
from pathlib import Path
r = Path(__file__).resolve().parent
run = json.loads((r / 'live-2/run/run.json').read_text())
summary = json.loads((r / 'verification-summary.json').read_text())
text = (r / 'REPORT.md').read_text()
actual = [v['uid'] for t in run['trees'] for b in t['branches'] for v in b['revisions']
          for a in v['workerAttempts'] + v['verifierAttempts'] if a['status'] == 'EMPTY_REPLY']
assert actual == [a['revision'] for a in summary['nonBlockingAnomalies']]
assert 'Current C2 empty reply' not in text, 'C2 had one SUCCEEDED attempt; the recovered empty reply belonged to D1'
for revision in actual:
    assert 'Recovered empty reply: ' + revision in text, 'Name the actual source revision of the observed anomaly'
assert summary['acceptance'] == 'PASS' and summary['originalWhitespaceContract'] == 'NOT_VERIFIED'
print('PASS: report anomaly sources agree with actual attempts; separate scopes preserved')
