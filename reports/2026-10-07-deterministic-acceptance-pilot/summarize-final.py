"""Inspect fixed recorded evidence; no provider calls, exports or memory writes."""
import collections
import datetime
import hashlib
import json
import uuid
from pathlib import Path
from evaluator import decide, file_hash, fingerprint, make_scope

FOLDER = Path(__file__).resolve().parent
ROOT = FOLDER.parent.parent

def read(p):
    return json.loads(Path(p).read_text())

def once(p, value):
    with Path(p).open('x') as f:
        json.dump(value, f, indent=2)
        f.write('\n')

def native_text(attempt):
    return ''.join(c.get('choices', [{}])[0].get('delta', {}).get('content') or ''
                   for r in attempt['requests'] for c in r['chunks'] if c.get('choices'))

def aggregate_usage(attempts):
    available = [a['usage']['tokens'] for a in attempts if a['usage']['tokens'] is not None]
    complete = len(available) == len(attempts)
    return {'tokens': sum(available) if complete else None,
            'availableTokenSubtotal': sum(a['usage']['measuredPositiveTokenSubtotal'] or 0 for a in attempts),
            'tokenReason': None if complete else 'Not all attempts have native usage'}

def main():
    frozen = read(FOLDER/'frozen.json')
    for p, expected in frozen['files'].items():
        assert file_hash(p) == expected, 'Frozen file changed: ' + p
    for case in frozen['cases']:
        assert fingerprint(case['workspace']) == case['artifactSha256']
    done = read(FOLDER/'live/completed.json')
    assert len(done['arms']) == 24 and done['initialReviews'] == 24
    golden = {x['id']:x for x in read(FOLDER/'golden.json')['cases']}
    catalogs = read(FOLDER/'catalogs.json')
    mapping = catalogs['artifactMapping']
    rows, attempts, blind = [], [], []
    for arm in done['arms']:
        case = next(x for x in frozen['cases'] if x['id'] == arm['caseId'])
        receipt = read(case['receiptFile'])
        catalog = [] if case['id']=='Q6' else catalogs['qualifying'][mapping[case['id']]]
        assert make_scope(case, catalog) == case['scope'], 'Scope changed'
        review = arm['finalVerdict'].copy()
        review['identity'] = {k:review.get(k) for k in ('treeId','branchId','revisionId')}
        decision = decide(case['scope'], receipt, review)
        assert not decision['integrityErrors']
        row = {'caseId':case['id'],'repeat':arm['repeat'],'checkStatus':receipt['status'],
               'review':arm['finalVerdict'],'attempts':arm['attempts'],**decision,
               'expectedCandidate':golden[case['id']]['expectedCandidateDecision']}
        assert row['candidate'] == row['expectedCandidate']
        row['kind'] = golden[case['id']]['kind']
        rows.append(row)
        for number in range(1, arm['attempts']+1):
            name = f"{case['id']}-{arm['arm']}-{number}.json"
            attempt = read(FOLDER/'live'/name)
            assert attempt['inputsUnchanged']
            assert attempt['actualSession']['provider'] == frozen['provider']
            assert attempt['actualSession']['model'] == frozen['model']
            assert attempt['actualSession']['thinkingLevel'] == frozen['expectedSession']['thinkingLevel']
            assert attempt['settings'] == frozen['expectedSession']['settings']
            assert attempt['toolCalls'] == 0
            if attempt['inputReceipt']['submitted']:
                assert attempt['nativePayloadReceipt']['exactInput']
            if attempt['status']=='COMPLETED':
                assert native_text(attempt).strip() == attempt['response']
            attempts.append(attempt)
            prompt=case['prompts']['repeat1']
            task = prompt.split('\nTASK:\n',1)[1].split('\nCHECK EVIDENCE',1)[0]
            source = prompt.split('CURRENT ARTIFACT SNAPSHOT:\n',1)[1].split('\nDIFF STATUS:',1)[0]
            evidence = prompt.split('CHECK EVIDENCE (source-linked to this exact revision):\n',1)[1].split('\nWORKER SUMMARY',1)[0]
            blind.append({'id':uuid.uuid4().hex,'task':task,'source':source,'checkEvidence':json.loads(evidence),
                          'response':attempt['response'],'status':attempt['status'],
                          'provenanceFile':name,'finalAttempt':number==arm['finalAttempt']})
    def count(policy):
        outcomes=collections.Counter(r[policy] for r in rows)
        return {'decisions':dict(outcomes),
                'falseAccepts':sum(r['kind']=='bug' and r[policy] in ('ACCEPT','WOULD_ACCEPT') for r in rows),
                'falseRejects':sum(r['kind']=='correct' and r[policy]=='REJECT' for r in rows),
                'unknownCorrect':sum(r['kind']=='correct' and r[policy]=='UNKNOWN' for r in rows),
                'unacceptedCorrect':sum(r['kind']=='correct' and r[policy] not in ('ACCEPT','WOULD_ACCEPT') for r in rows)}
    variation=[]
    for case in frozen['cases']:
        rs=[r for r in rows if r['caseId']==case['id']]
        raws=[read(FOLDER/'live'/f"{case['id']}-repeat{r['repeat']}-{r['attempts']}.json")['response'] for r in rs]
        variation.append({'caseId':case['id'],'currentDecisions':[r['current'] for r in rs],
                          'candidateDecisions':[r['candidate'] for r in rs],
                          'reviewDecisions':[r['review']['decision'] for r in rs],
                          'uniqueFinalTexts':len(set(raws))})
    start=read(FOLDER/'live/started.json')['startedAt']
    wall=(datetime.datetime.fromisoformat(done['finishedAt'].replace('Z','+00:00'))-
          datetime.datetime.fromisoformat(start.replace('Z','+00:00'))).total_seconds()*1000
    result={'status':'MECHANICAL_LIVE_COMPLETE','rows':rows,'current':count('current'),'candidate':count('candidate'),
            'variation':variation,'initialReviews':24,'recoveries':done['recoveryReviews'],'attempts':len(attempts),
            'failedAttempts':sum(a['status']!='COMPLETED' for a in attempts),
            **aggregate_usage(attempts),
            'providerInvocations':sum(a['usage']['providerInvocations'] for a in attempts),
            'httpRequests':None,'httpReason':'SDK stream invocations do not measure HTTP retries',
            'elapsedMs':round(wall),'sumAttemptElapsedMs':sum(a['elapsedMs'] for a in attempts),
            'toolCalls':sum(a['toolCalls'] for a in attempts),'costUsd':0,
            'costSource':'user-confirmed free NVIDIA NIM access; billing assumption, not measured pricing',
            'scope':'Fixed artifacts and stronger common tests. No runtime adoption, repair or speed claim.'}
    once(FOLDER/'comparison.json',result)
    (FOLDER/'blind').mkdir()
    mapping={x['id']:{k:x.pop(k) for k in ['provenanceFile','finalAttempt']} for x in blind}
    once(FOLDER/'blind-map.json',mapping)
    blind.sort(key=lambda x:x['id'])
    once(FOLDER/'blind/reviews.json',blind)
    once(FOLDER/'blind/rubric.json',{'purpose':'Grade explanation truth separately from acceptance; acceptance-policy labels and repetition order hidden.',
       'fields':['failedRequirementCorrect','realSourceCondition','accurateCause','appropriateRepairTarget','contradictedSourceClaims','inventedExecutionClaims'],
       'groundedBugDiagnosis':'All first four true, no contradictions or invented execution. Mark source-derived examples reasoning, not execution.',
       'correctOrUnchecked':'No unjustified blocker/contradicted source or invented execution; UNKNOWN without checks is appropriate.',
       'instructions':'Read every raw response, including malformed and recovered responses. Cite the exact unsupported or grounded phrase, distinguish style from factual error.'})
    print(json.dumps({k:v for k,v in result.items() if k not in ('rows','variation')}))

if __name__=='__main__':
    main()
