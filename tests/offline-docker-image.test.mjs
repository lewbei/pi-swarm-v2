import assert from "node:assert/strict";
import { test } from "node:test";
import { pinnedOfflineDockerImage, pinnedOfflineDockerImageProblem } from "../scripts/offline-docker-image.mjs";

const inspectedImage = overrides => ({
  Id: pinnedOfflineDockerImage.configDigest,
  RepoDigests: [pinnedOfflineDockerImage.registryDigest],
  Os: "linux",
  Architecture: "amd64",
  ...overrides,
});

test("accepts the exact config digest reported by Docker versions using config IDs", () => {
  assert.equal(pinnedOfflineDockerImage.configDigest,
    "sha256:274d131132dbdc6058ed77088525d77adaf0749a6d99f2cf7d42feb9a10737c8");
  assert.equal(pinnedOfflineDockerImageProblem(inspectedImage({})), null);
});

test("accepts the exact index digest reported by Docker 29 while requiring its pinned amd64 RepoDigest", () => {
  const image = inspectedImage({ Id: pinnedOfflineDockerImage.indexDigest });
  assert.equal(image.Id, "sha256:da047cb8f9d1d98e5c070f5300ba9f7274e33b8fc0e5be5ed88740aed1b95ba9");
  assert.equal(pinnedOfflineDockerImageProblem(image), null);
});

test("accepts only the exact amd64 platform manifest digest from the pinned index", () => {
  const image = inspectedImage({ Id: pinnedOfflineDockerImage.platformManifestDigest });
  assert.equal(image.Id, "sha256:174bec68e0451bffabbb08c7d5d21c6b253f772d81d52b9558af97bb3159b761");
  assert.equal(pinnedOfflineDockerImageProblem(image), null);
});

test("rejects an unrelated image ID even when it is tagged with the pinned RepoDigest", () => {
  const problem = pinnedOfflineDockerImageProblem(inspectedImage({ Id: "sha256:deadbeef" }));
  assert.match(problem, /does not match a pinned index, platform-manifest, or config digest/);
});

test("rejects a missing or different registry digest even when the config ID matches", () => {
  for (const repoDigests of [undefined, [], ["python@sha256:deadbeef"]]) {
    const problem = pinnedOfflineDockerImageProblem(inspectedImage({ RepoDigests: repoDigests }));
    assert.match(problem, /does not retain the exact immutable registry digest/);
  }
});

test("rejects the pinned bytes when the inspected platform is not Linux amd64", () => {
  for (const platform of [{ Os: "linux", Architecture: "arm64" }, { Os: "windows", Architecture: "amd64" }]) {
    const problem = pinnedOfflineDockerImageProblem(inspectedImage(platform));
    assert.match(problem, /does not match the pinned OS and architecture/);
  }
});

test("rejects malformed inspection metadata", () => {
  assert.match(pinnedOfflineDockerImageProblem(null), /did not return an image object/);
  assert.match(pinnedOfflineDockerImageProblem([]), /did not return an image object/);
  const malformedRepoDigests = pinnedOfflineDockerImageProblem(inspectedImage({ RepoDigests: "bad" }));
  assert.match(malformedRepoDigests, /"repoDigests":"bad"/);
});

test("rejection diagnostics include the full pinned chain and actual image metadata", () => {
  const actual = inspectedImage({ Id: "sha256:deadbeef", RepoDigests: ["python@sha256:beadfeed"],
    Os: "linux", Architecture: "arm64" });
  const problem = pinnedOfflineDockerImageProblem(actual);
  for (const identity of [pinnedOfflineDockerImage.indexDigest, pinnedOfflineDockerImage.platformManifestDigest,
    pinnedOfflineDockerImage.configDigest, pinnedOfflineDockerImage.registryDigest, "sha256:deadbeef",
    "python@sha256:beadfeed", "linux", "arm64", "amd64"]) {
    assert.ok(problem.includes(identity), `diagnostic must include ${identity}`);
  }
  assert.match(problem, /expected=.* actual=/);
});
