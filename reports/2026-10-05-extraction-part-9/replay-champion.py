"""Independent exported-check replay; no provider calls or artifact changes."""
import datetime
import hashlib
import json
from pathlib import Path
import stat
import subprocess
import sys
import time

live = Path(sys.argv[1]).resolve()
root = Path(__file__).resolve().parents[2]
report = json.loads((live / 'run/run.json').read_text())
assert report['status'] == 'VERIFIED_CANDIDATE'

def fingerprint(directory):
    digest = hashlib.sha256()
    def visit(folder):
        for p in sorted(folder.iterdir()):
            info = p.lstat()
            assert stat.S_ISDIR(info.st_mode) or stat.S_ISREG(info.st_mode)
            isdir = stat.S_ISDIR(info.st_mode)
            row = [str(p.relative_to(directory)), stat.S_IMODE(info.st_mode), 'dir' if isdir else 'file', 0 if isdir else info.st_size]
            digest.update((json.dumps(row, ensure_ascii=False, separators=(',', ':')) + '\n').encode())
            if isdir: visit(p)
            else: digest.update(p.read_bytes())
    visit(directory)
    return digest.hexdigest()

champion, checks = live / 'run/champion', live / 'run/checks'
before = {'champion': fingerprint(champion), 'checks': fingerprint(checks)}
assert before == {'champion': report['champion']['sha256'], 'checks': report['check']['sha256']}
argv = ['docker','run','--rm','--pull','never','--network','none','--read-only','--pids-limit','32','--memory','256m','--cpus','1','--user','1000:1000','--security-opt','no-new-privileges','--cap-drop','ALL','--ulimit','fsize=1048576:1048576','--tmpfs','/tmp:rw,noexec,nosuid,size=16m','--env','PYTHONDONTWRITEBYTECODE=1','--mount',f'type=bind,src={champion},dst=/work,readonly','--mount',f'type=bind,src={checks},dst=/checks,readonly','--workdir','/work',report['check']['imageId'],'python','/checks/check.py']
start = time.monotonic()
result = subprocess.run(argv, capture_output=True, text=True, timeout=30)
after = {'champion': fingerprint(champion), 'checks': fingerprint(checks)}
runtime = hashlib.sha256((root / 'pi_swarm.mjs').read_bytes()).hexdigest()
proof = {'scope': 'Independent network-disabled Docker replay of exported champion ' + report['champion']['revisionId'], 'argv': argv, 'finishedAt': datetime.datetime.now(datetime.timezone.utc).isoformat(), 'elapsedMs': round((time.monotonic()-start)*1000), 'exitCode': result.returncode, 'stdout':result.stdout, 'stderr':result.stderr, 'hashesBefore': before, 'hashesAfter': after, 'expectedChampionSha256':report['champion']['sha256'], 'expectedChecksSha256': report['check']['sha256'], 'runtimeSha256':runtime, 'acceptance':'PASS' if result.returncode == 0 and 'PASS 116/116' in result.stdout and before == after else 'FAIL'}
(live / 'champion-replay.json').write_text(json.dumps(proof,indent=2)+'\n')
print(json.dumps({k:proof[k] for k in ['scope','exitCode','stdout','acceptance']},indent=2))
assert proof['acceptance'] == 'PASS'
assert runtime == (live.parent / 'runtime.sha256').read_text().strip().split()[0]
