const repository = process.env.NEXT_PUBLIC_RELEASE_REPOSITORY;

if (!repository || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository)) {
  throw new Error("NEXT_PUBLIC_RELEASE_REPOSITORY must be set to a GitHub owner/repository value");
}

export const releaseRepository = repository;
export const githubRepositoryUrl = `https://github.com/${repository}`;
export const githubApiReleasesUrl = `https://api.github.com/repos/${repository}/releases`;
