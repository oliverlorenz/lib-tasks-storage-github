import type {
  GithubStorageConfig,
  ResolvedGithubStorageConfig,
} from './github-storage-config.types.js';

export const DEFAULT_LABEL_PREFIX = 'lib-tasks';

export class GithubStorageConfigService {
  public static resolveConfigOrFail(config: GithubStorageConfig): ResolvedGithubStorageConfig {
    const resolved: ResolvedGithubStorageConfig = {
      owner: config.owner.trim(),
      repo: config.repo.trim(),
      labelPrefix: (config.labelPrefix ?? DEFAULT_LABEL_PREFIX).trim(),
    };
    GithubStorageConfigService.assertNotEmpty('owner', resolved.owner);
    GithubStorageConfigService.assertNotEmpty('repo', resolved.repo);
    GithubStorageConfigService.assertNotEmpty('labelPrefix', resolved.labelPrefix);
    return resolved;
  }

  private static assertNotEmpty(fieldName: string, value: string): void {
    if (value === '') {
      throw new Error(`Invalid GitHub storage config: "${fieldName}" must not be empty`);
    }
  }
}
