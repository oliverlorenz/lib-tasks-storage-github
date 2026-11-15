import { describe, expect, test } from 'vitest';
import { GithubLabelsMapper } from './github-labels.mapper.js';

describe('GithubLabelsMapper', () => {
  describe('fromLabelPrefix', () => {
    test('derives all reserved label names from the prefix', () => {
      const labels = GithubLabelsMapper.fromLabelPrefix('todo');

      expect(labels).toEqual({
        marker: 'todo',
        epic: 'todo:epic',
        inProgress: 'todo:in-progress',
        blocked: 'todo:blocked',
      });
    });
  });

  describe('isReservedLabel', () => {
    test.each(['todo', 'todo:epic', 'todo:anything'])('treats "%s" as reserved', (labelName) => {
      expect(GithubLabelsMapper.isReservedLabel('todo', labelName)).toBe(true);
    });

    test.each(['chores', 'todo-list', 'my:todo'])('treats "%s" as a regular tag', (labelName) => {
      expect(GithubLabelsMapper.isReservedLabel('todo', labelName)).toBe(false);
    });
  });
});
