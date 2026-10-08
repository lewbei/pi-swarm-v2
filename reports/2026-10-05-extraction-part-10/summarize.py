"""Read-only summary: separate upstream fidelity, local preservation and lifecycle."""
import copy
import hashlib
import json
import re
from pathlib import Path

here = Path(__file__).resolve().parent
root = here.parents[1]
live = here / 'live'
report = json.loads((live / 'run/run.json').read_text())
inv = json.loads((live / 'invocation.json').read_text())
traces = [json.loads(path.read_text()) for path in sorted((live / 'trace').glob('*.json'))]
events = [json.loads(line) for line in (live / 'run/events.jsonl').read_text().splitlines()]
branch_a = next(branch for branch in report['trees'][0]['branches'] if branch['id'] == 'A')
revision = branch_a['revisions'][-1]
receipt = revision['memoryRemembers'][0]
record = next(record for record in report['memoryRecords'] if record['id'] == receipt['memoryId'])
trace_a = next(trace for trace in traces if trace['identity'] == {'tree': 'T1', 'branch': 'A', 'revision': 'A2', 'role': 'worker'})
native_start = next(event for event in trace_a['events'] if event['type'] == 'tool_execution_start' and event['toolName'] == 'memory_remember')
assert native_start['args']['tags'] == record['tags']
assert record['tags'] != ['Part8TagOnlyProbe', ' boundary label ']
assert branch_a['status'] == 'FAILED' and revision['acceptanceStatus'] == 'REJECTED'
assert not revision['memoryRecalls'] and not report['memoryForgets']
assert report['champion']['branchId'] != 'A'
terminal = [i for i, event in enumerate(events) if event['type'] == 'branch_end']
board = [i for i, event in enumerate(events) if event['type'] == 'evidence_board_finalized']
selection = [i for i, event in enumerate(events) if event['type'] == 'tree_champion_selected']
assert len(terminal) == 4 and len(board) == len(selection) == 1 and max(terminal) < board[0] < selection[0]
requests = [request for trace in traces for request in trace['requests']]
assert all(request['provider'] == 'nvidia-diffusiongemma' and request['model'] == 'google/diffusiongemma-26b-a4b-it' for request in requests)
usage_messages = [event['message']['usage'] for trace in traces for event in trace['events']
                  if event['type'] == 'message_end' and event['message'].get('usage')]
assert sum(row['totalTokens'] for row in usage_messages) == report['usage']['tokens']['total']
raw_usages = [chunk['usage'] for request in requests for chunk in request['chunks'] if chunk.get('usage')]
assert len(raw_usages) == len(requests)
assert sum(row['total_tokens'] for row in raw_usages) == report['usage']['tokens']['total']
assert all('completion_tokens_details' not in row and 'prompt_tokens_details' not in row for row in raw_usages)
sdk_usage = copy.deepcopy(report['usage'])
# Do not edit the raw run. Show unavailable provider breakdowns separately from SDK defaults.
provider_measurements = {
    'input': sum(row['prompt_tokens'] for row in raw_usages),
    'output': sum(row['completion_tokens'] for row in raw_usages),
    'total': sum(row['total_tokens'] for row in raw_usages),
    'reasoning': None, 'cacheRead': None, 'cacheWrite': None,
    'missingBreakdownReason': 'NVIDIA responses omit separate reasoning/cache breakdowns. SDK default zeros are not measured provider breakdowns.',
}
probes = [json.loads(path.read_text()) for path in sorted(here.glob('probe-*.json'))]
assert len(probes) == 9 and all(not probe['exact'] and probe['status'] == 200 for probe in probes)
summary = {
    'scope': 'Original exact-whitespace Part8 L1-L4; one new full run and nine direct upstream probes',
    'acceptance': 'NOT_VERIFIED', 'nativeExactTagResult': 'OBSERVED_FAILURE',
    'runtimeSha256': inv['runtimeSha256'], 'runtimeUnchanged': inv['runtimeUnchanged'],
    'launchSourcesUnchanged': inv['launchSourcesUnchanged'],
    'expectedTags': ['Part8TagOnlyProbe', ' boundary label '], 'actualTags': record['tags'],
    'expectedBoundaryCodepoints': [ord(char) for char in ' boundary label '],
    'actualBoundaryCodepoints': [ord(char) for char in record['tags'][1]],
    'memoryId': record['id'], 'memoryRecordSha256': record['recordSha256'],
    'receiptOutcome': receipt['outcome'], 'sourceTrust': record['trust'], 'sourceScope': record['scope'],
    'lifecycle': {'remember': 'Actual native success with wrong requested tag', 'recall': 'NOT_EXECUTED',
                  'forget': 'NOT_EXECUTED', 'omission': 'NOT_EXECUTED', 'A2Repair': 'NOT_EXECUTED'},
    'gates': {'L1': 'NOT_SATISFIED: upstream tag differs; preserved unchanged by SDK and source',
              'L2': 'NOT_VERIFIED: strict Step1 guard stops continuation',
              'L3': 'NOT_SATISFIED for exact A2 repair; separate C1 champion independently PASS116',
              'L4': 'Trace/source/hash/model/measurement evidence retained; provider breakdowns unavailable'},
    'provider': report['provider'], 'model': report['model'], 'allRolesSameModel': True,
    'sdk': {'name': '@earendil-works/pi-coding-agent', 'version': '1.0.0', 'entry': trace_a['sdkEntry']},
    'elapsedMs': inv['elapsedMs'], 'providerRequests': len(requests), 'attempts': len(traces),
    'sdkReportedUsage': sdk_usage, 'providerMeasuredTokens': provider_measurements,
    'directProbes': [{'name': probe['name'], 'elapsedMs': probe['elapsedMs'], 'status': probe['status'],
                      'exact': probe['exact'], 'actualTags': probe['nativeCalls'][0]['parsed']['tags']} for probe in probes],
    'directProbeScope': 'No native tool execution, SDK callbacks, memory, repair or review authority',
    'champion': report['champion'], 'championScope': 'Separate coding outcome; does not satisfy original exact-tag memory gates',
    'replay': json.loads((live / 'champion-replay.json').read_text()),
    'selectionJournal': {'terminalIndexes': terminal, 'boardIndex': board[0], 'selectionIndex': selection[0]},
    'branches': [{'id': branch['id'], 'status': branch['status'], 'finalRevision': branch['revisions'][-1]['id'],
                  'checks': branch['revisions'][-1]['checks']['status'], 'review': branch['revisions'][-1]['verdict']['decision']}
                 for branch in report['trees'][0]['branches']],
    'memoryCounts': {'diagnostics': len(report['diagnosticMemory']), 'verifiedSolutionMemories': len(report['verifiedMemory']),
                     'manualNote': 'Own private unverified; never promoted to verified solution memory'},
    'classifications': {
        'exactWhitespaceCapability': 'known limitation in this hosted compatibility test: observed wrong native tag, original lifecycle not passed',
        'diagnosticGuardAndExclusion': 'expected behavior: failed A branch remains ineligible',
        'B2EmptyReply': 'safely handled external failure: bounded recovery succeeded, subsequent checks/review rejected its files',
        'C1ReviewPrefix': 'safely handled external failure: malformed first review recovered with fresh exact review',
        'BStagnated': 'expected behavior under repeated coarse FAIL+REJECT state',
        'generationVersusHostedParser': 'unverified observation: native response locates failure upstream of SDK but does not distinguish these causes',
        'providerTokenBreakdowns': 'known limitation: missing details remain null here; raw SDK defaults retained separately',
    },
    'unresolvedRuntimeDefectsInExactTagScope': [],
}
test_output = (here / 'final-confirmation.txt').read_text()
counts = {field: int(re.search(r'^# ' + field + r' (\d+)$', test_output, re.MULTILINE).group(1))
          for field in ['tests', 'pass', 'fail', 'skipped']}
assert counts == {'tests': 79, 'pass': 79, 'fail': 0, 'skipped': 0}
summary['tests'] = counts
(here / 'verification-summary.json').write_text(json.dumps(summary, indent=2) + '\n')
print(json.dumps({'acceptance': summary['acceptance'], 'actualTags': record['tags'], 'elapsedMs': inv['elapsedMs'],
                  'providerRequests': len(requests), 'sdkTotalTokens': sdk_usage['tokens']['total'],
                  'terminalIndexes': terminal, 'boardIndex': board[0], 'selectionIndex': selection[0]}, indent=2))
