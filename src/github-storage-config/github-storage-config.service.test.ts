import { describe, expect, test } from 'vitest';
import { mockGithubStorageConfig } from './github-storage-config.mocks.js';
import {
  DEFAULT_LABEL_PREFIX,
  GithubStorageConfigService,
} from './github-storage-config.service.js';

describe('GithubStorageConfigService', () => {
  describe('resolveConfigOrFail', () => {
    test('applies the default label prefix when none is given', () => {
      const resolved = GithubStorageConfigService.resolveConfigOrFail(mockGithubStorageConfig);

      expect(resolved).toEqual({
        owner: 'octo-owner',
        repo: 'octo-tasks',
        labelPrefix: DEFAULT_LABEL_PREFIX,
      });
    });

    test('keeps a custom label prefix', () => {
      const resolved = GithubStorageConfigService.resolveConfigOrFail({
        ...mockGithubStorageConfig,
        labelPrefix: 'todo',
      });

      expect(resolved.labelPrefix).toBe('todo');
    });

    test('trims surrounding whitespace', () => {
      const resolved = GithubStorageConfigService.resolveConfigOrFail({
        owner: ' octo-owner ',
        repo: ' octo-tasks ',
        labelPrefix: ' todo ',
      });

      expect(resolved).toEqual({ owner: 'octo-owner', repo: 'octo-tasks', labelPrefix: 'todo' });
    });

    test.each(['owner', 'repo', 'labelPrefix'] as const)('throws when %s is empty', (fieldName) => {
      const config = { ...mockGithubStorageConfig, labelPrefix: 'todo', [fieldName]: '  ' };

      expect(() => GithubStorageConfigService.resolveConfigOrFail(config)).toThrow(
        `Invalid GitHub storage config: "${fieldName}" must not be empty`,
      );
    });
  });
});
