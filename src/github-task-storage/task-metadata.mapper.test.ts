import { describe, expect, test } from 'vitest';
import { mockFullTask, mockMinimalTask } from './github-task.mocks.js';
import { TaskMetadataMapper } from './task-metadata.mapper.js';

const validMetadata = TaskMetadataMapper.toMetadata(mockFullTask);

describe('TaskMetadataMapper', () => {
  describe('toMetadata', () => {
    test('omits fields that are mapped natively', () => {
      const metadata = TaskMetadataMapper.toMetadata(mockFullTask);

      expect(metadata).not.toHaveProperty('title');
      expect(metadata).not.toHaveProperty('description');
      expect(metadata).not.toHaveProperty('status');
      expect(metadata).not.toHaveProperty('tags');
      expect(metadata).not.toHaveProperty('assignees');
    });
  });

  describe('fromMetadata', () => {
    test('omits optional fields that are not present', () => {
      const result = TaskMetadataMapper.fromMetadata(
        TaskMetadataMapper.toMetadata(mockMinimalTask),
      );

      expect(result.ok && Object.keys(result.value)).not.toContain('deadline');
    });

    test.each([
      ['id', 42, 'metadata field "id" must be a string'],
      ['parentId', 42, 'metadata field "parentId" must be a string'],
      ['priority', Number.NaN, 'metadata field "priority" must be a finite number'],
      ['durationDays', '2', 'metadata field "durationDays" must be a finite number'],
      ['important', 'yes', 'metadata field "important" must be a boolean'],
      ['createdAt', '2026-11-01', 'metadata field "createdAt" must be a date'],
      ['deadline', 'tomorrow', 'metadata field "deadline" must be a date'],
      ['scheduleType', 'sometimes', 'metadata field "scheduleType" must be one of fixed, flexible'],
      ['dependencies', {}, 'metadata field "dependencies" must be an array'],
      ['links', 'https://example.com', 'metadata field "links" must be an array'],
    ])('rejects an invalid "%s"', (key, value, reason) => {
      const result = TaskMetadataMapper.fromMetadata({ ...validMetadata, [key]: value });

      expect(result).toEqual({ ok: false, reason });
    });

    test.each([
      ['a non-object entry', 'task-1'],
      ['a missing taskId', { type: 'finish_to_start' }],
      ['an unknown type', { taskId: 'task-1', type: 'whenever' }],
      ['a non-numeric lagDays', { taskId: 'task-1', type: 'finish_to_start', lagDays: '1' }],
    ])('rejects dependencies with %s', (_scenario, dependency) => {
      const result = TaskMetadataMapper.fromMetadata({
        ...validMetadata,
        dependencies: [dependency],
      });

      expect(result.ok).toBe(false);
    });

    test.each([
      ['a non-object entry', null],
      ['a missing url', { label: 'docs' }],
      ['a non-string label', { url: 'https://example.com', label: 1 }],
    ])('rejects links with %s', (_scenario, link) => {
      const result = TaskMetadataMapper.fromMetadata({ ...validMetadata, links: [link] });

      expect(result).toEqual({
        ok: false,
        reason: 'metadata field "links" must be an array of { url, label? }',
      });
    });
  });
});
