import type { Task } from '@oliverlorenz/lib-tasks';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { FakeGithubClient, toMockIssueId } from '../github-client/github-client.mocks.js';
import { GithubLabelsMapper } from '../github-labels/index.js';
import {
  GithubMilestoneMapper,
  GithubMilestoneStorage,
} from '../github-milestone-storage/index.js';
import { IssueMetadataService } from '../issue-metadata/index.js';
import { GithubTaskRelationsService } from './github-task-relations.service.js';
import { GithubTaskMapper } from './github-task.mapper.js';
import {
  createMockMilestoneDescription,
  mockFullTask,
  mockLabelPrefix,
  mockMinimalTask,
} from './github-task.mocks.js';
import { GithubTaskStorage } from './github-task-storage.service.js';

const mockTask: Task = mockMinimalTask;

let client: FakeGithubClient;
let storage: GithubTaskStorage;

beforeEach(() => {
  client = new FakeGithubClient();
  const metadataService = IssueMetadataService.createInstance();
  storage = new GithubTaskStorage(
    client,
    GithubTaskMapper.createInstance(mockLabelPrefix, metadataService),
    GithubLabelsMapper.fromLabelPrefix(mockLabelPrefix),
    metadataService,
    GithubTaskRelationsService.createInstance(client),
  );
});

describe('GithubTaskStorage', () => {
  describe('createInstance', () => {
    test('rejects an invalid config', () => {
      expect(() =>
        GithubTaskStorage.createInstance({} as never, { owner: '', repo: 'octo-tasks' }),
      ).toThrow('Invalid GitHub storage config: "owner" must not be empty');
    });
  });

  describe('create', () => {
    test('stores and returns the task', async () => {
      const created = await storage.create(mockTask);

      expect(created).toEqual(mockTask);
      await expect(storage.findById(mockTask.id)).resolves.toEqual(mockTask);
    });

    test('stores a task with all optional fields without loss', async () => {
      client.milestones.push({
        number: 7,
        title: 'Beta',
        description: createMockMilestoneDescription('milestone-1'),
        state: 'open',
        due_on: null,
      });

      await storage.create(mockFullTask);

      await expect(storage.findById(mockFullTask.id)).resolves.toEqual(mockFullTask);
    });

    test('creates the issue with the marker label and without milestone', async () => {
      await storage.create(mockTask);

      expect(client.issues[0].labels).toEqual([{ name: 'lib-tasks' }]);
      expect(client.milestoneNumberByIssueNumber.get(client.issues[0].number)).toBeNull();
    });

    test('creates a closed issue for a done task', async () => {
      await storage.create({ ...mockTask, status: 'done' });

      expect(client.issues[0]).toMatchObject({ state: 'closed', state_reason: 'completed' });
    });

    test('links the native GitHub milestone matching the milestoneId', async () => {
      client.milestones.push({
        number: 3,
        title: 'Other',
        description: createMockMilestoneDescription('milestone-other'),
        state: 'open',
        due_on: null,
      });
      client.milestones.push({
        number: 7,
        title: 'Beta',
        description: createMockMilestoneDescription('milestone-1'),
        state: 'open',
        due_on: null,
      });

      const created = await storage.create({ ...mockTask, milestoneId: 'milestone-1' });

      expect(created.milestoneId).toBe('milestone-1');
      expect(client.milestoneNumberByIssueNumber.get(client.issues[0].number)).toBe(7);
    });

    test('links a milestone created by GithubMilestoneStorage', async () => {
      const milestoneStorage = new GithubMilestoneStorage(
        client,
        GithubMilestoneMapper.createInstance(),
      );
      await milestoneStorage.create({
        id: 'milestone-1',
        title: 'Beta',
        dueDate: new Date('2026-12-01T00:00:00.000Z'),
        status: 'open',
      });

      await storage.create({ ...mockTask, milestoneId: 'milestone-1' });

      expect(client.milestoneNumberByIssueNumber.get(client.issues[0].number)).toBe(
        client.milestones[0].number,
      );
    });

    test('throws a descriptive error when the milestone does not exist', async () => {
      client.milestones.push({
        number: 3,
        title: 'Unmanaged',
        description: null,
        state: 'open',
        due_on: null,
      });

      await expect(storage.create({ ...mockTask, milestoneId: 'missing' })).rejects.toThrow(
        'Failed to resolve milestone "missing": no GitHub milestone with this id exists in the repository',
      );
      expect(client.issues).toHaveLength(0);
    });

    test('rejects tags colliding with reserved labels', async () => {
      await expect(storage.create({ ...mockTask, tags: ['lib-tasks:epic'] })).rejects.toThrow(
        'collides with the reserved label prefix',
      );
    });
  });

  describe('findById', () => {
    test('returns undefined for an unknown id', async () => {
      const found = await storage.findById('unknown');

      expect(found).toBeUndefined();
    });

    test('finds closed tasks', async () => {
      await storage.create({ ...mockTask, status: 'cancelled' });

      const found = await storage.findById(mockTask.id);

      expect(found?.status).toBe('cancelled');
    });

    test('ignores issues without the marker label', async () => {
      const created = await storage.create(mockTask);
      client.issues[0].labels = [{ name: 'chores' }];

      const found = await storage.findById(created.id);

      expect(found).toBeUndefined();
    });

    test('ignores managed issues without valid metadata', async () => {
      client.seedIssue({
        title: 'Hand-written issue',
        body: 'No metadata',
        state: 'open',
        state_reason: null,
        labels: [{ name: 'lib-tasks' }],
        assignees: [],
      });

      const results = await storage.list();

      expect(results).toEqual([]);
    });

    test('reflects changes made in the GitHub UI', async () => {
      await storage.create(mockTask);
      client.issues[0].title = 'Renamed on GitHub';
      client.issues[0].state = 'closed';

      const found = await storage.findById(mockTask.id);

      expect(found).toMatchObject({ title: 'Renamed on GitHub', status: 'done' });
    });
  });

  describe('update', () => {
    test('merges the patch into an existing task', async () => {
      await storage.create(mockTask);

      const updated = await storage.update(mockTask.id, { title: 'Updated title' });

      expect(updated?.title).toBe('Updated title');
      expect(updated?.status).toBe(mockTask.status);
    });

    test('returns undefined for an unknown id', async () => {
      const updated = await storage.update('unknown', { title: 'x' });

      expect(updated).toBeUndefined();
    });

    test('updates the existing issue instead of creating a new one', async () => {
      await storage.create(mockTask);

      await storage.update(mockTask.id, { status: 'blocked', tags: ['chores'] });

      expect(client.issues).toHaveLength(1);
      expect(client.issues[0].labels).toEqual([
        { name: 'lib-tasks' },
        { name: 'lib-tasks:blocked' },
        { name: 'chores' },
      ]);
    });

    test('closes the issue when the task is completed', async () => {
      await storage.create(mockTask);

      await storage.update(mockTask.id, {
        status: 'done',
        completedAt: new Date('2026-11-03T10:00:00.000Z'),
      });

      expect(client.issues[0].state).toBe('closed');
      await expect(storage.findById(mockTask.id)).resolves.toMatchObject({
        status: 'done',
        completedAt: new Date('2026-11-03T10:00:00.000Z'),
      });
    });

    test('removes optional fields patched to undefined', async () => {
      await storage.create({ ...mockTask, deadline: new Date('2026-12-01T00:00:00.000Z') });

      const updated = await storage.update(mockTask.id, { deadline: undefined });

      expect(updated).not.toHaveProperty('deadline');
    });

    test('clears the native milestone when the milestoneId is removed', async () => {
      client.milestones.push({
        number: 7,
        title: 'Beta',
        description: createMockMilestoneDescription('milestone-1'),
        state: 'open',
        due_on: null,
      });
      await storage.create({ ...mockTask, milestoneId: 'milestone-1' });

      await storage.update(mockTask.id, { milestoneId: undefined });

      expect(client.milestoneNumberByIssueNumber.get(client.issues[0].number)).toBeNull();
    });

    test('throws a descriptive error when the patched milestone does not exist', async () => {
      await storage.create(mockTask);

      await expect(storage.update(mockTask.id, { milestoneId: 'missing' })).rejects.toThrow(
        'Failed to resolve milestone "missing"',
      );
    });
  });

  describe('delete', () => {
    test('removes an existing task and returns true', async () => {
      await storage.create(mockTask);

      const deleted = await storage.delete(mockTask.id);

      expect(deleted).toBe(true);
      await expect(storage.findById(mockTask.id)).resolves.toBeUndefined();
      expect(client.issues).toHaveLength(0);
    });

    test('returns false for an unknown id', async () => {
      const deleted = await storage.delete('unknown');

      expect(deleted).toBe(false);
    });
  });

  describe('list', () => {
    test('returns all tasks when no query is given', async () => {
      await storage.create(mockTask);
      await storage.create({ ...mockTask, id: 'task-2' });

      const results = await storage.list();

      expect(results).toHaveLength(2);
    });

    test('filters by status', async () => {
      await storage.create({ ...mockTask, id: 'task-1', status: 'todo' });
      await storage.create({ ...mockTask, id: 'task-2', status: 'done' });

      const results = await storage.list({ status: ['done'] });

      expect(results.map((task) => task.id)).toEqual(['task-2']);
    });

    test('filters by mixed open and closed statuses', async () => {
      await storage.create({ ...mockTask, id: 'task-1', status: 'todo' });
      await storage.create({ ...mockTask, id: 'task-2', status: 'done' });
      await storage.create({ ...mockTask, id: 'task-3', status: 'in_progress' });

      const results = await storage.list({ status: ['in_progress', 'done'] });

      expect(results.map((task) => task.id)).toEqual(['task-2', 'task-3']);
    });

    test('distinguishes open statuses via status labels', async () => {
      await storage.create({ ...mockTask, id: 'task-1', status: 'todo' });
      await storage.create({ ...mockTask, id: 'task-2', status: 'blocked' });

      const results = await storage.list({ status: ['blocked'] });

      expect(results.map((task) => task.id)).toEqual(['task-2']);
    });

    test('filters by assignee', async () => {
      await storage.create({ ...mockTask, id: 'task-1', assignees: ['alice'] });
      await storage.create({ ...mockTask, id: 'task-2', assignees: ['bob'] });

      const results = await storage.list({ assignee: 'alice' });

      expect(results.map((task) => task.id)).toEqual(['task-1']);
    });

    test('filters by tag', async () => {
      await storage.create({ ...mockTask, id: 'task-1', tags: ['urgent'] });
      await storage.create({ ...mockTask, id: 'task-2', tags: ['later'] });

      const results = await storage.list({ tag: 'urgent' });

      expect(results.map((task) => task.id)).toEqual(['task-1']);
    });

    test('filters by a tag containing a comma', async () => {
      await storage.create({ ...mockTask, id: 'task-1', tags: ['a,b'] });
      await storage.create({ ...mockTask, id: 'task-2', tags: ['a'] });

      const results = await storage.list({ tag: 'a,b' });

      expect(results.map((task) => task.id)).toEqual(['task-1']);
    });

    test('combines tag and assignee filters with AND semantics', async () => {
      await storage.create({ ...mockTask, id: 'task-1', tags: ['urgent'], assignees: ['alice'] });
      await storage.create({ ...mockTask, id: 'task-2', tags: ['urgent'], assignees: ['bob'] });
      await storage.create({ ...mockTask, id: 'task-3', tags: ['later'], assignees: ['alice'] });

      const results = await storage.list({ tag: 'urgent', assignee: 'alice' });

      expect(results.map((task) => task.id)).toEqual(['task-1']);
    });

    test('filters by parentId and returns only direct children, not grandchildren', async () => {
      await storage.create({ ...mockTask, id: 'a' });
      await storage.create({ ...mockTask, id: 'b', parentId: 'a' });
      await storage.create({ ...mockTask, id: 'c', parentId: 'b' });

      const results = await storage.list({ parentId: 'a' });

      expect(results.map((task) => task.id)).toEqual(['b']);
    });

    test('filters by dependsOnTaskId to find direct successors', async () => {
      await storage.create({ ...mockTask, id: 'waschen' });
      await storage.create({
        ...mockTask,
        id: 'aufhaengen',
        dependencies: [{ taskId: 'waschen', type: 'finish_to_start' }],
      });
      await storage.create({ ...mockTask, id: 'unrelated' });

      const results = await storage.list({ dependsOnTaskId: 'waschen' });

      expect(results.map((task) => task.id)).toEqual(['aufhaengen']);
    });

    test('filters by epicId', async () => {
      await storage.create({ ...mockTask, id: 'task-1', epicId: 'epic-1' });
      await storage.create({ ...mockTask, id: 'task-2', epicId: 'epic-2' });

      const results = await storage.list({ epicId: 'epic-1' });

      expect(results.map((task) => task.id)).toEqual(['task-1']);
    });

    test('filters by milestoneId', async () => {
      client.milestones.push(
        {
          number: 1,
          title: 'M1',
          description: createMockMilestoneDescription('milestone-1'),
          state: 'open',
          due_on: null,
        },
        {
          number: 2,
          title: 'M2',
          description: createMockMilestoneDescription('milestone-2'),
          state: 'open',
          due_on: null,
        },
      );
      await storage.create({ ...mockTask, id: 'task-1', milestoneId: 'milestone-1' });
      await storage.create({ ...mockTask, id: 'task-2', milestoneId: 'milestone-2' });

      const results = await storage.list({ milestoneId: 'milestone-1' });

      expect(results.map((task) => task.id)).toEqual(['task-1']);
    });

    test('excludes epic issues', async () => {
      await storage.create(mockTask);
      client.seedIssue({
        ...client.issues[0],
        labels: [{ name: 'lib-tasks' }, { name: 'lib-tasks:epic' }],
      });

      const results = await storage.list();

      expect(results).toHaveLength(1);
    });

    test('returns independent copies that do not leak mutations back into storage', async () => {
      await storage.create(mockTask);

      const results = await storage.list();
      results[0].title = 'mutated';
      results[0].tags.push('mutated-tag');

      const stored = await storage.findById(mockTask.id);
      expect(stored?.title).toBe(mockTask.title);
      expect(stored?.tags).toEqual(mockTask.tags);
    });
  });

  describe('native relations', () => {
    const parentTask: Task = { ...mockTask, id: 'task-parent', title: 'Parent' };
    const otherParentTask: Task = { ...mockTask, id: 'task-other-parent', title: 'Other parent' };
    const blockingTask: Task = { ...mockTask, id: 'task-blocking', title: 'Blocking' };
    const childTask: Task = { ...mockTask, id: 'task-child', title: 'Child' };

    function issueNumberOf(taskId: string): number {
      const issue = client.issues.find((candidate) => candidate.body?.includes(`"id":"${taskId}"`));
      if (issue === undefined) {
        throw new Error(`no issue for ${taskId}`);
      }
      return issue.number;
    }

    test('links a sub-task as sub-issue of its parent issue on create', async () => {
      await storage.create(parentTask);

      await storage.create({ ...childTask, parentId: parentTask.id });

      expect(client.parentNumberBySubIssueId.get(toMockIssueId(issueNumberOf(childTask.id)))).toBe(
        issueNumberOf(parentTask.id),
      );
    });

    test('moves the sub-issue when the parentId changes', async () => {
      await storage.create(parentTask);
      await storage.create(otherParentTask);
      await storage.create({ ...childTask, parentId: parentTask.id });

      await storage.update(childTask.id, { parentId: otherParentTask.id });

      expect(client.parentNumberBySubIssueId.get(toMockIssueId(issueNumberOf(childTask.id)))).toBe(
        issueNumberOf(otherParentTask.id),
      );
    });

    test('removes the sub-issue relation when the parentId is removed', async () => {
      await storage.create(parentTask);
      await storage.create({ ...childTask, parentId: parentTask.id });

      await storage.update(childTask.id, { parentId: undefined });

      expect(client.parentNumberBySubIssueId.size).toBe(0);
    });

    test('mirrors only finish_to_start dependencies as blocked-by relations', async () => {
      await storage.create(blockingTask);
      await storage.create(parentTask);

      await storage.create({
        ...childTask,
        dependencies: [
          { taskId: blockingTask.id, type: 'finish_to_start' },
          { taskId: parentTask.id, type: 'start_to_start' },
        ],
      });

      expect(client.blockingIssueIdsByIssueNumber.get(issueNumberOf(childTask.id))).toEqual(
        new Set([toMockIssueId(issueNumberOf(blockingTask.id))]),
      );
    });

    test('removes the blocked-by relation when the dependency type changes', async () => {
      await storage.create(blockingTask);
      await storage.create({
        ...childTask,
        dependencies: [{ taskId: blockingTask.id, type: 'finish_to_start' }],
      });

      await storage.update(childTask.id, {
        dependencies: [{ taskId: blockingTask.id, type: 'finish_to_finish' }],
      });

      expect(client.blockingIssueIdsByIssueNumber.get(issueNumberOf(childTask.id))).toEqual(
        new Set(),
      );
    });

    test('adds a blocked-by relation for a dependency added on update', async () => {
      await storage.create(blockingTask);
      await storage.create(childTask);

      await storage.update(childTask.id, {
        dependencies: [{ taskId: blockingTask.id, type: 'finish_to_start' }],
      });

      expect(client.blockingIssueIdsByIssueNumber.get(issueNumberOf(childTask.id))).toEqual(
        new Set([toMockIssueId(issueNumberOf(blockingTask.id))]),
      );
    });

    test('swaps the blocked-by relation when a dependency is replaced by another', async () => {
      await storage.create(blockingTask);
      await storage.create(parentTask);
      await storage.create({
        ...childTask,
        dependencies: [{ taskId: blockingTask.id, type: 'finish_to_start' }],
      });

      await storage.update(childTask.id, {
        dependencies: [{ taskId: parentTask.id, type: 'finish_to_start' }],
      });

      expect(client.blockingIssueIdsByIssueNumber.get(issueNumberOf(childTask.id))).toEqual(
        new Set([toMockIssueId(issueNumberOf(parentTask.id))]),
      );
    });

    test('skips references to unknown or the same task but keeps them in the metadata', async () => {
      const task: Task = {
        ...childTask,
        parentId: 'task-unknown',
        dependencies: [
          { taskId: 'task-unknown', type: 'finish_to_start' },
          { taskId: childTask.id, type: 'finish_to_start' },
        ],
      };

      await storage.create(task);
      await storage.update(task.id, { parentId: childTask.id, dependencies: [] });

      expect(client.parentNumberBySubIssueId.size).toBe(0);
      expect(client.blockingIssueIdsByIssueNumber.size).toBe(0);
      await expect(storage.findById(task.id)).resolves.toEqual({
        ...task,
        parentId: childTask.id,
        dependencies: [],
      });
    });

    test('does not touch relations when an update leaves them unchanged', async () => {
      await storage.create(parentTask);
      await storage.create({ ...childTask, parentId: parentTask.id });
      const addSubIssue = vi.spyOn(client, 'addSubIssue');
      const removeSubIssue = vi.spyOn(client, 'removeSubIssue');

      await storage.update(childTask.id, { title: 'Renamed child' });

      expect(addSubIssue).not.toHaveBeenCalled();
      expect(removeSubIssue).not.toHaveBeenCalled();
    });

    test('does not list issues on create when the task has no relations', async () => {
      const listIssues = vi.spyOn(client, 'listIssues');

      await storage.create(childTask);

      expect(listIssues).not.toHaveBeenCalled();
    });
  });
});
