"""Launch one authorized synthetic ordinary-tag diagnostic; never log credentials."""
import datetime
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import time

root = Path(__file__).resolve().parents[2]
report = Path(__file__).resolve().parent
live = report / 'live'
live.mkdir(exist_ok=False)
sdk = '/home/lewbei/.nvm/versions/node/v22.23.1/lib/node_modules/@earendil-works/pi-coding-agent/dist/index.js'
sources = ['pi_swarm.mjs', 'tests/diagnostics/worker-native-forget-sdk.mjs', 'tests/diagnostics/worker-ordinary-tags-retry-sdk.mjs', 'tests/diagnostics/merge-intervals-sdk.mjs']
hashes = {name: hashlib.sha256((root / name).read_bytes()).hexdigest() for name in sources}
assert hashes['pi_swarm.mjs'] == (report / 'runtime.sha256').read_text().split()[0]
for name in sources:
    target = report / 'launch-source' / name
    target.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(root / name, target)
env_settings = {
    'PI_SWARM_SDK_MODULE': str(root / sources[1]),
    'PI_SWARM_REAL_SDK_MODULE': sdk,
    'PI_SWARM_TRACE_DIR': str(live / 'trace'),
    'PI_SWARM_DIAGNOSTIC_MODE': 'first-revision-repair',
    'PI_SWARM_CHECK': str(root / 'tests/fixtures/merge-intervals/check.json'),
    'PI_SWARM_MAX_TREES': '1', 'PI_SWARM_MAX_EXPANSIONS': '3',
    'PI_SWARM_MAX_STAGNANT_EXPANSIONS': '1', 'PI_SWARM_NVIDIA_NIM_FREE': '1',
}
unset = ['PI_PROVIDER', 'PI_MODEL', 'PI_SWARM_MAX_ROUNDS']
argv = ['node', 'pi_swarm.mjs', str(root / 'tests/fixtures/merge-intervals/workspace'), str(live / 'run'), 'Implement task.md.']
inv = {
    'scope': 'Fresh current-source ordinary-tag O1-O4 diagnostic with explicitly named initial forget request; no corrected arguments or fallback claims',
    'cwd': str(root), 'argv': argv, 'unset': unset, 'env': env_settings,
    'credentialSource': 'NVIDIA_API_KEY from .env; values omitted',
    'runtimeSha256': hashes['pi_swarm.mjs'], 'launchSourceHashes': hashes,
    'interventions': 'Existing Part9 ordinary-tag memory preflight and controlled A1 failure. New payload hook names memory_forget only for the initial T1/A/A2 Step3 generation. Native results and coding requests return to ordinary selection. O1-O4 remains strict; no prose execution or injected repair.',
    'status': 'PREPARED',
}
inv_file = live / 'invocation.json'
inv_file.write_text(json.dumps(inv, indent=2) + '\n')
env = os.environ.copy()
for name in unset:
    env.pop(name, None)
env.update(env_settings)
start = time.monotonic()
inv['startedAt'] = datetime.datetime.now(datetime.timezone.utc).isoformat()
with (live / 'console.txt').open('w') as output:
    process = subprocess.Popen(argv, cwd=root, env=env, stdout=output, stderr=subprocess.STDOUT)
    inv.update(status='RUNNING', pid=process.pid)
    inv_file.write_text(json.dumps(inv, indent=2) + '\n')
    print(json.dumps({'status': 'RUNNING', 'pid': process.pid, 'live': str(live)}), flush=True)
    code = process.wait()
inv.update(status='FINISHED', exitCode=code, elapsedMs=round((time.monotonic() - start) * 1000), finishedAt=datetime.datetime.now(datetime.timezone.utc).isoformat())
inv['launchSourcesUnchanged'] = all(hashlib.sha256((root / name).read_bytes()).hexdigest() == digest for name, digest in hashes.items())
inv['runtimeUnchanged'] = inv['launchSourcesUnchanged'] and hashes['pi_swarm.mjs'] == (report / 'runtime.sha256').read_text().split()[0]
inv_file.write_text(json.dumps(inv, indent=2) + '\n')
print(json.dumps({key: inv[key] for key in ['status', 'exitCode', 'elapsedMs', 'runtimeUnchanged', 'launchSourcesUnchanged']}), flush=True)
