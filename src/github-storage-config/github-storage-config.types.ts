export type GithubStorageConfig = {
  owner: string;
  repo: string;
  labelPrefix?: string;
};

export type ResolvedGithubStorageConfig = Required<GithubStorageConfig>;
