export const pinnedOfflineDockerImage = Object.freeze({
  reference: "python:3.11-slim",
  registryDigest: "python@sha256:da047cb8f9d1d98e5c070f5300ba9f7274e33b8fc0e5be5ed88740aed1b95ba9",
  indexDigest: "sha256:da047cb8f9d1d98e5c070f5300ba9f7274e33b8fc0e5be5ed88740aed1b95ba9",
  platformManifestDigest: "sha256:174bec68e0451bffabbb08c7d5d21c6b253f772d81d52b9558af97bb3159b761",
  configDigest: "sha256:274d131132dbdc6058ed77088525d77adaf0749a6d99f2cf7d42feb9a10737c8",
  os: "linux",
  architecture: "amd64",
});

const acceptedImageIds = new Set([
  pinnedOfflineDockerImage.indexDigest,
  pinnedOfflineDockerImage.platformManifestDigest,
  pinnedOfflineDockerImage.configDigest,
]);

function imageIdentityDetails(image) {
  const value = image && typeof image === "object" && !Array.isArray(image) ? image : {};
  const expected = {
    reference: pinnedOfflineDockerImage.reference,
    registryDigest: pinnedOfflineDockerImage.registryDigest,
    indexDigest: pinnedOfflineDockerImage.indexDigest,
    platformManifestDigest: pinnedOfflineDockerImage.platformManifestDigest,
    configDigest: pinnedOfflineDockerImage.configDigest,
    platform: `${pinnedOfflineDockerImage.os}/${pinnedOfflineDockerImage.architecture}`,
  };
  const actual = {
    id: value.Id ?? null,
    repoDigests: Object.hasOwn(value, "RepoDigests") ? value.RepoDigests : null,
    os: value.Os ?? null,
    architecture: value.Architecture ?? null,
  };
  return `expected=${JSON.stringify(expected)} actual=${JSON.stringify(actual)}`;
}

const rejection = (reason, image) => `${reason}; ${imageIdentityDetails(image)}`;

export function pinnedOfflineDockerImageProblem(image) {
  if (!image || typeof image !== "object" || Array.isArray(image)) {
    return rejection("Docker image inspection did not return an image object", image);
  }
  if (!acceptedImageIds.has(image.Id)) {
    return rejection("Docker image ID does not match a pinned index, platform-manifest, or config digest", image);
  }
  if (!Array.isArray(image.RepoDigests) || !image.RepoDigests.includes(pinnedOfflineDockerImage.registryDigest)) {
    return rejection("Docker image does not retain the exact immutable registry digest", image);
  }
  if (image.Os !== pinnedOfflineDockerImage.os || image.Architecture !== pinnedOfflineDockerImage.architecture) {
    return rejection("Docker image does not match the pinned OS and architecture", image);
  }
  return null;
}
