"""Run the frozen Q1-Q3 oracle smoke with the pinned cached image and safe staging."""
import copy
import hashlib
import json
import os
import shutil
import stat
import subprocess
import sys
import tempfile
from pathlib import Path


REPO = Path(__file__).resolve().parents[2]
REPORT = Path(__file__).resolve().parent
PILOT = REPO / "reports/2026-10-07-deterministic-acceptance-pilot"
OUT = REPORT / os.environ.get("PI_SWARM_PREFLIGHT_OUTPUT", "verified-run-20261010-cleanup-fixed")
MANIFEST_PATH = REPORT / "TASK_MANIFEST.json"
EXPECTED_MANIFEST_SHA = "9db1c28918460ea46506669cbf156bb1b07d62fa80481ef88c0292151b72448c"
IMAGE_DIGEST = "sha256:da047cb8f9d1d98e5c070f5300ba9f7274e33b8fc0e5be5ed88740aed1b95ba9"
IMAGE_REF = "python@" + IMAGE_DIGEST
SOURCE_FIXTURES = Path("/workspace/.cloud-setup/artifact-copies")
USER = "65534:65534"


def sha(data):
    return hashlib.sha256(data).hexdigest()


def digest_file(path):
    return sha(Path(path).read_bytes())


def run(command, *, timeout=30):
    return subprocess.run(command, capture_output=True, text=True, timeout=timeout)


def summarize_process(result):
    return {"exitCode": result.returncode,
            "stdout": result.stdout[-1000:], "stderr": result.stderr[-1500:]}


def restricted_command(*, image, argv, mount=None, workdir=None):
    command = ["docker", "run", "--rm", "--pull=never", "--network", "none",
               "--read-only", "--user", USER, "--cap-drop", "ALL",
               "--security-opt", "no-new-privileges", "--memory", "256m",
               "--cpus", "1", "--pids-limit", "64",
               "--tmpfs", "/tmp:rw,nosuid,nodev,size=32m"]
    if mount:
        command.extend(["-v", str(Path(mount).resolve()) + ":/workspace:ro"])
    if workdir:
        command.extend(["-w", workdir])
    command.extend([image, *argv])
    return command


def copy_readable_tree(source, target):
    source, target = Path(source), Path(target)
    target.mkdir(mode=0o700, parents=True)
    rows = []
    for path in sorted(source.rglob("*")):
        relative = path.relative_to(source)
        destination = target / relative
        info = path.lstat()
        if stat.S_ISLNK(info.st_mode):
            raise RuntimeError(f"symlink in frozen fixture: {relative}")
        if stat.S_ISDIR(info.st_mode):
            destination.mkdir(mode=0o700)
            continue
        if not stat.S_ISREG(info.st_mode):
            raise RuntimeError(f"non-regular frozen fixture: {relative}")
        destination.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        shutil.copyfile(path, destination)
        os.chmod(destination, 0o444)
        content_hash = digest_file(path)
        if digest_file(destination) != content_hash:
            raise RuntimeError(f"staged content mismatch: {relative}")
        rows.append({"path": str(relative), "sourceMode": oct(info.st_mode & 0o777),
                     "sourceSha256": content_hash, "stagedMode": "0444",
                     "stagedSha256": digest_file(destination)})
    for path in sorted((p for p in target.rglob("*") if p.is_dir()), reverse=True):
        os.chmod(path, 0o555)
    os.chmod(target, 0o555)
    return rows


def cleanup_staging(path):
    path = Path(path)
    for root, dirs, files in os.walk(path):
        os.chmod(root, 0o700)
        for name in files:
            os.chmod(Path(root) / name, 0o600)
    shutil.rmtree(path)


def main():
    if OUT.exists():
        raise SystemExit(f"refusing to overwrite existing output: {OUT}")
    OUT.mkdir(mode=0o700)

    manifest_bytes = MANIFEST_PATH.read_bytes()
    if sha(manifest_bytes) != EXPECTED_MANIFEST_SHA:
        raise SystemExit("fixed TASK_MANIFEST.json hash mismatch")
    manifest = json.loads(manifest_bytes)
    if manifest.get("selection", {}).get("caseIds") != ["Q1", "Q2", "Q3"]:
        raise SystemExit("fixed manifest is not the authorized Q1-Q3 subset")
    source = manifest["evaluatedSource"]
    if source.get("sourceIdentitySha256") != "112a198b6c4880c4f54609cc9eaa7a239c702c2061e731e5f4bf887a4fa22801":
        raise SystemExit("manifest source identity mismatch")
    if digest_file(REPO / "pi_swarm.mjs") != source.get("runtimeSha256"):
        raise SystemExit("runtime bytes no longer match the fixed source manifest")

    sys.path.insert(0, str(PILOT))
    import execute

    start = json.loads((PILOT / "starting-state.json").read_text())
    catalogs = json.loads((PILOT / "catalogs.json").read_text())
    basis = json.loads((PILOT / "basis.json").read_text())
    for relative, expected in basis["files"].items():
        if execute.file_hash(PILOT / relative) != expected:
            raise SystemExit(f"frozen basis mismatch: {relative}")

    if start.get("dockerImageId") != IMAGE_DIGEST:
        raise SystemExit("frozen image digest does not match expected official Python digest")
    inspect = run(["docker", "image", "inspect", IMAGE_REF])
    if inspect.returncode:
        raise SystemExit("pinned image reference is not available in the local cache")
    image = json.loads(inspect.stdout)[0]
    repo_digests = image.get("RepoDigests") or []
    if IMAGE_REF not in repo_digests:
        raise SystemExit("local image RepoDigests do not bind the frozen digest")
    history = run(["docker", "history", "--no-trunc", "--format", "{{.CreatedBy}}", IMAGE_REF])
    if history.returncode:
        raise SystemExit("could not inspect cached image build history")
    (OUT / "image-history.txt").write_text(history.stdout)
    image_info = {"frozenRegistryReference": IMAGE_REF, "frozenDigest": IMAGE_DIGEST,
                  "localConfigImageId": image.get("Id"), "repoDigests": repo_digests,
                  "repoTags": image.get("RepoTags"), "created": image.get("Created"),
                  "os": image.get("Os"), "architecture": image.get("Architecture"),
                  "configuredUser": image.get("Config", {}).get("User"),
                  "labels": image.get("Config", {}).get("Labels"),
                  "historySha256": digest_file(OUT / "image-history.txt"),
                  "provenanceBasis": "frozen CLOUD_HANDOFF.md pins python@sha256 digest; local RepoDigest matches; no pull or tag substitution"}

    version_probe = run(restricted_command(image=IMAGE_REF,
                                          argv=["python", "-B", "-c", "import platform; print(platform.python_version())"]))
    if version_probe.returncode or version_probe.stdout.strip() != "3.11.16":
        raise SystemExit("pinned image Python version probe did not match the recorded runtime")

    # Reproduce the old raw-digest invocation safely; --pull=never prevents network access.
    bare_digest_probe = run(["docker", "run", "--rm", "--pull=never", IMAGE_DIGEST, "python", "--version"])
    source_items = {item["id"]: item for item in start["cases"]}
    source_roots, stage_map, staged_manifest = {}, {}, {}
    temp_root = Path(tempfile.mkdtemp(prefix="pi-swarm-q123-stage-"))
    try:
        for case_id in manifest["selection"]["caseIds"]:
            item = source_items[case_id]
            fixture = SOURCE_FIXTURES / case_id
            if execute.fingerprint(fixture) != item["artifactSha256"]:
                raise SystemExit(f"relocated fixture fingerprint mismatch: {case_id}")
            original_root_mode = oct(fixture.stat().st_mode & 0o777)
            staged = temp_root / case_id
            staged_rows = copy_readable_tree(fixture, staged)
            source_roots[str(fixture.resolve())] = fixture
            stage_map[str(fixture.resolve())] = staged
            staged_manifest[case_id] = {"sourceWorkspace": str(fixture),
                                        "sourceArtifactFingerprint": item["artifactSha256"],
                                        "sourceRootMode": original_root_mode,
                                        "stagedWorkspace": str(staged),
                                        "stagedRootMode": oct(staged.stat().st_mode & 0o777),
                                        "files": staged_rows}

        (OUT / "staged-workspace-map.json").write_text(json.dumps(staged_manifest, indent=2) + "\n")

        # Verify the original host path fails for the configured unprivileged user,
        # then verify the byte-identical disposable staging copy is readable.
        original_probe = run(restricted_command(image=IMAGE_REF,
            argv=["python", "-B", "-c", "open('/workspace/solution.py','rb').close(); print('readable')"],
            mount=SOURCE_FIXTURES / "Q1", workdir="/workspace"))
        staged_probe = run(restricted_command(image=IMAGE_REF,
            argv=["python", "-B", "-c", "open('/workspace/solution.py','rb').close(); print('readable')"],
            mount=stage_map[str((SOURCE_FIXTURES / "Q1").resolve())], workdir="/workspace"))
        if original_probe.returncode == 0 or staged_probe.returncode != 0:
            raise SystemExit("read-permission reproduction/fix probe did not show expected red/green results")

        image_for_runner = dict(start)
        image_for_runner["dockerImageId"] = IMAGE_REF
        runner = REPORT / "docker-harness-readable" / "child.py"
        if digest_file(runner) != execute.file_hash(PILOT / "child.py"):
            raise SystemExit("readable runner copy is not byte-identical to frozen child.py")
        execute.FOLDER = runner.parent

        real_docker_execution = execute.docker_execution
        real_popen = execute.subprocess.Popen
        executed_commands = []

        def pull_never_popen(command, *args, **kwargs):
            actual = list(command)
            if len(actual) >= 2 and actual[0] == "docker" and actual[1] == "run":
                actual.insert(2, "--pull=never")
                executed_commands.append(actual)
            return real_popen(actual, *args, **kwargs)

        def staged_docker_execution(workspace, function, catalog, _start):
            key = str(Path(workspace).resolve())
            if key not in stage_map:
                raise RuntimeError("Docker workspace was not in the fixed staging map")
            result = real_docker_execution(stage_map[key], function, catalog, image_for_runner)
            if not executed_commands:
                raise RuntimeError("actual Docker command was not captured")
            result["command"] = executed_commands[-1]
            return result

        execute.subprocess.Popen = pull_never_popen
        execute.docker_execution = staged_docker_execution
        rows = []
        try:
            for case_id in manifest["selection"]["caseIds"]:
                original = copy.deepcopy(source_items[case_id])
                original["workspace"] = str(source_roots[str((SOURCE_FIXTURES / case_id).resolve())])
                family = catalogs["artifactMapping"][case_id]
                receipt = execute.observe(original, catalogs["qualifying"][family],
                                          execute.FUNCTIONS[family], start, "qualifying")
                expected = catalogs["expectedCandidateDecision"][case_id]
                decision = execute.decide(receipt["scope"], receipt, None)["candidate"]
                execution = receipt.get("execution") or {}
                infrastructure_ok = (execution.get("exitCode") == 0
                    and execution.get("error") is None and not execution.get("outputLimited")
                    and receipt.get("required", 0) > 0
                    and receipt.get("completed") == receipt.get("required")
                    and not receipt.get("completionErrors")
                    and receipt.get("evidenceIntegrity") is True)
                staged = stage_map[str((SOURCE_FIXTURES / case_id).resolve())]
                if execute.fingerprint(source_roots[str((SOURCE_FIXTURES / case_id).resolve())]) != original["artifactSha256"]:
                    raise RuntimeError(f"source fixture changed during run: {case_id}")
                if any(digest_file(source_roots[str((SOURCE_FIXTURES / case_id).resolve())] / row["path"])
                       != digest_file(staged / row["path"]) for row in staged_manifest[case_id]["files"]):
                    raise RuntimeError(f"staging bytes changed during run: {case_id}")
                receipt_path = OUT / f"{case_id}.receipt.json"
                receipt_path.write_text(json.dumps(receipt, separators=(",", ":"), ensure_ascii=False) + "\n")
                rows.append({"caseId": case_id, "artifactSha256": original["artifactSha256"],
                    "family": family, "expectedCandidateDecision": expected,
                    "actualCandidateDecision": decision, "receiptStatus": receipt.get("status"),
                    "completed": receipt.get("completed"), "required": receipt.get("required"),
                    "failedCheckCount": len(receipt.get("failures", [])),
                    "executionExitCode": execution.get("exitCode"), "executionError": execution.get("error"),
                    "outputLimited": execution.get("outputLimited"),
                    "infrastructureStatus": "PASS" if infrastructure_ok else "FAIL",
                    "knownSolutionDecisionMatch": decision == expected,
                    "receiptPath": str(receipt_path.relative_to(REPORT)),
                    "receiptSha256": digest_file(receipt_path), "elapsedMs": execution.get("elapsedMs")})
        finally:
            execute.subprocess.Popen = real_popen
            execute.docker_execution = real_docker_execution

        all_valid = all(row["infrastructureStatus"] == "PASS" and row["knownSolutionDecisionMatch"] for row in rows)
        if not all_valid:
            status = "FAIL"
        else:
            status = "PASS_KNOWN_SOLUTION_CHECKER_SANITY"
        summary = {"schemaVersion": 1, "status": status,
            "lane": "offline known-solution/checker sanity; not model solving or benchmark performance",
            "modelCalls": 0, "taskManifestSha256": sha(manifest_bytes),
            "sourceIdentitySha256": source["sourceIdentitySha256"],
            "sourceCommitBoundByManifest": source["localCommit"],
            "sourceTreeBoundByManifest": source["localTree"],
            "runtimeSha256": source["runtimeSha256"],
            "image": image_info, "imagePythonVersion": version_probe.stdout.strip(),
            "bareDigestReferenceProbe": summarize_process(bare_digest_probe),
            "originalArtifactReadProbe": summarize_process(original_probe),
            "byteIdenticalStagingReadProbe": summarize_process(staged_probe),
            "containerUser": USER, "network": "none", "pullPolicy": "never",
            "stagingPolicy": "disposable copy; content SHA-256s identical; dirs 0555 and files 0444; frozen sources untouched",
            "candidateMeaning": "Q1/Q2 expected WOULD_ACCEPT; intentionally defective Q3 expected REJECT",
            "cases": rows, "runnerAdapter": str(Path(__file__).name),
            "runnerAdapterSha256": digest_file(__file__),
            "limits": ["fixed Q1-Q3 qualifying catalogs only; one fresh container per case",
                       "known-solution/checker sanity only; no held-out or model-solving claim",
                       "the pinned local image digest was matched by Docker RepoDigests; no image was pulled"]}
        summary_path = OUT / "SUMMARY.json"
        summary_path.write_text(json.dumps(summary, indent=2) + "\n")
        print(json.dumps({"status": status, "cases": len(rows),
                          "infrastructurePasses": sum(x["infrastructureStatus"] == "PASS" for x in rows),
                          "expectedDecisionMatches": sum(x["knownSolutionDecisionMatch"] for x in rows),
                          "summary": str(summary_path.relative_to(REPO)),
                          "summarySha256": digest_file(summary_path)}))
        if status != "PASS_KNOWN_SOLUTION_CHECKER_SANITY":
            raise SystemExit(1)
    finally:
        cleanup_staging(temp_root)


if __name__ == "__main__":
    main()
