import type { Task, TaskStatus } from '@oliverlorenz/lib-tasks';
import { describe, expect, test } from 'vitest';
import { IssueMetadataService } from '../issue-metadata/index.js';
import { GithubTaskMapper } from './github-task.mapper.js';
import {
  createMockIssueFromPayload,
  mockFullTask,
  mockLabelPrefix,
  mockMinimalTask,
} from './github-task.mocks.js';
import type { GithubIssue } from '../github-client/index.js';

const mapper = GithubTaskMapper.createInstance(mockLabelPrefix);
const metadataService = IssueMetadataService.createInstance();

function roundTrip(task: Task): Task {
  return mapper.fromIssueOrFail(createMockIssueFromPayload(mapper.toIssuePayloadOrFail(task)));
}

function issueWithMetadata(metadata: Record<string, unknown>): GithubIssue {
  const payload = mapper.toIssuePayloadOrFail(mockMinimalTask);
  return createMockIssueFromPayload({
    ...payload,
    body: metadataService.buildIssueBody(undefined, metadata),
  });
}

describe('GithubTaskMapper', () => {
  describe('round trip', () => {
    test('maps a task with all optional fields to an issue and back without loss', () => {
      expect(roundTrip(mockFullTask)).toEqual(mockFullTask);
    });

    test('maps a minimal task to an issue and back without adding fields', () => {
      expect(roundTrip(mockMinimalTask)).toEqual(mockMinimalTask);
    });

    test.each<TaskStatus>(['todo', 'in_progress', 'blocked', 'done', 'cancelled'])(
      'preserves status "%s"',
      (status) => {
        expect(roundTrip({ ...mockMinimalTask, status }).status).toBe(status);
      },
    );
  });

  describe('toIssuePayload', () => {
    test.each([
      { status: 'todo', state: 'open', stateReason: undefined, statusLabel: undefined },
      {
        status: 'in_progress',
        state: 'open',
        stateReason: undefined,
        statusLabel: 'lib-tasks:in-progress',
      },
      {
        status: 'blocked',
        state: 'open',
        stateReason: undefined,
        statusLabel: 'lib-tasks:blocked',
      },
      { status: 'done', state: 'closed', stateReason: 'completed', statusLabel: undefined },
      { status: 'cancelled', state: 'closed', stateReason: 'not_planned', statusLabel: undefined },
    ] as const)(
      'maps status $status to state $state',
      ({ status, state, stateReason, statusLabel }) => {
        const payload = mapper.toIssuePayloadOrFail({
          ...mockMinimalTask,
          status,
          tags: ['chores'],
        });

        expect(payload.state).toBe(state);
        expect(payload.stateReason).toBe(stateReason);
        expect(payload.labels).toEqual(
          statusLabel === undefined
            ? ['lib-tasks', 'chores']
            : ['lib-tasks', statusLabel, 'chores'],
        );
      },
    );

    test('keeps native fields out of the metadata block', () => {
      const payload = mapper.toIssuePayloadOrFail(mockFullTask);

      const metadata = metadataService.extractMetadataOrFail(payload.body);
      expect(Object.keys(metadata)).not.toEqual(
        expect.arrayContaining(['title', 'description', 'status', 'tags', 'assignees']),
      );
      expect(metadata).toMatchObject({ id: mockFullTask.id, milestoneId: 'milestone-1' });
    });

    test('puts the description in the visible part of the body', () => {
      const payload = mapper.toIssuePayloadOrFail(mockFullTask);

      expect(payload.body.startsWith('Use the **drying rack** --> not the dryer.\n\n')).toBe(true);
    });

    test('sets the given milestone number', () => {
      const payload = mapper.toIssuePayloadOrFail(mockFullTask, 7);

      expect(payload.milestone).toBe(7);
    });

    test('clears the milestone when no number is given', () => {
      const payload = mapper.toIssuePayloadOrFail(mockFullTask);

      expect(payload.milestone).toBeNull();
    });

    test('maps assignees to GitHub logins', () => {
      const payload = mapper.toIssuePayloadOrFail(mockFullTask);

      expect(payload.assignees).toEqual(['octocat']);
    });

    test('uses a custom label prefix', () => {
      const customMapper = GithubTaskMapper.createInstance('todo');

      const payload = customMapper.toIssuePayloadOrFail({ ...mockMinimalTask, status: 'blocked' });

      expect(payload.labels).toEqual(['todo', 'todo:blocked']);
    });

    test('returns undefined when a tag collides with a reserved label', () => {
      const payload = mapper.toIssuePayload({ ...mockMinimalTask, tags: ['lib-tasks:epic'] });

      expect(payload).toBeUndefined();
    });
  });

  describe('toIssuePayloadOrFail', () => {
    test('throws a descriptive error when a tag collides with a reserved label', () => {
      expect(() =>
        mapper.toIssuePayloadOrFail({ ...mockMinimalTask, tags: ['lib-tasks'] }),
      ).toThrow(
        `Failed to map task "${mockMinimalTask.id}" to an issue: tag "lib-tasks" collides with the reserved label prefix "lib-tasks"`,
      );
    });
  });

  describe('fromIssue', () => {
    test('treats a closed issue without state reason as done', () => {
      const issue = createMockIssueFromPayload(mapper.toIssuePayloadOrFail(mockMinimalTask));

      const task = mapper.fromIssueOrFail({ ...issue, state: 'closed', state_reason: null });

      expect(task.status).toBe('done');
    });

    test('treats an issue closed as duplicate as cancelled', () => {
      const issue = createMockIssueFromPayload(mapper.toIssuePayloadOrFail(mockMinimalTask));

      const task = mapper.fromIssueOrFail({ ...issue, state: 'closed', state_reason: 'duplicate' });

      expect(task.status).toBe('cancelled');
    });

    test('prefers blocked over in progress when both labels are present', () => {
      const issue = createMockIssueFromPayload(mapper.toIssuePayloadOrFail(mockMinimalTask));

      const task = mapper.fromIssueOrFail({
        ...issue,
        labels: ['lib-tasks', 'lib-tasks:in-progress', 'lib-tasks:blocked'],
      });

      expect(task.status).toBe('blocked');
    });

    test('accepts labels given as plain strings and skips labels without a name', () => {
      const issue = createMockIssueFromPayload(mapper.toIssuePayloadOrFail(mockMinimalTask));

      const task = mapper.fromIssueOrFail({
        ...issue,
        labels: ['lib-tasks', 'chores', {}, { name: '' }],
      });

      expect(task.tags).toEqual(['chores']);
    });

    test('excludes reserved labels from the tags', () => {
      const issue = createMockIssueFromPayload(mapper.toIssuePayloadOrFail(mockMinimalTask));

      const task = mapper.fromIssueOrFail({
        ...issue,
        labels: [{ name: 'lib-tasks' }, { name: 'lib-tasks:epic' }, { name: 'chores' }],
      });

      expect(task.tags).toEqual(['chores']);
    });

    test('treats missing assignees as an empty list', () => {
      const issue = createMockIssueFromPayload(mapper.toIssuePayloadOrFail(mockMinimalTask));

      const task = mapper.fromIssueOrFail({ ...issue, assignees: null });

      expect(task.assignees).toEqual([]);
    });

    test('reflects title changes made in the GitHub UI', () => {
      const issue = createMockIssueFromPayload(mapper.toIssuePayloadOrFail(mockMinimalTask));

      const task = mapper.fromIssueOrFail({ ...issue, title: 'Renamed on GitHub' });

      expect(task.title).toBe('Renamed on GitHub');
    });

    test('returns undefined for an issue without metadata block', () => {
      const issue = createMockIssueFromPayload(mapper.toIssuePayloadOrFail(mockMinimalTask));

      const task = mapper.fromIssue({ ...issue, body: 'A regular issue' });

      expect(task).toBeUndefined();
    });

    test('returns undefined for an issue with invalid metadata', () => {
      const task = mapper.fromIssue(issueWithMetadata({ id: 1 }));

      expect(task).toBeUndefined();
    });
  });

  describe('fromIssueOrFail', () => {
    test('throws a descriptive error for an issue without metadata block', () => {
      const issue = createMockIssueFromPayload(mapper.toIssuePayloadOrFail(mockMinimalTask));

      expect(() => mapper.fromIssueOrFail({ ...issue, body: null })).toThrow(
        'Failed to map issue #42 to a task: issue body contains no valid metadata block',
      );
    });

    test('names the offending field for invalid metadata', () => {
      const metadata = metadataService.extractMetadataOrFail(
        mapper.toIssuePayloadOrFail(mockMinimalTask).body,
      );

      expect(() =>
        mapper.fromIssueOrFail(issueWithMetadata({ ...metadata, priority: 'high' })),
      ).toThrow(
        'Failed to map issue #42 to a task: metadata field "priority" must be a finite number',
      );
    });
  });
});
