import { beforeEach, describe, expect, test } from 'vitest';
import { FakeGithubClient } from '../github-client/github-client.mocks.js';
import { GithubLabelsMapper } from '../github-labels/index.js';
import { IssueMetadataService } from '../issue-metadata/index.js';
import {
  GithubTaskMapper,
  GithubTaskRelationsService,
  GithubTaskStorage,
} from '../github-task-storage/index.js';
import { mockLabelPrefix, mockMinimalTask } from '../github-task-storage/github-task.mocks.js';
import { GithubEpicMapper } from './github-epic.mapper.js';
import { mockFullEpic, mockMinimalEpic } from './github-epic.mocks.js';
import { GithubEpicStorage } from './github-epic-storage.service.js';

let client: FakeGithubClient;
let storage: GithubEpicStorage;

beforeEach(() => {
  client = new FakeGithubClient();
  storage = new GithubEpicStorage(
    client,
    GithubEpicMapper.createInstance(mockLabelPrefix),
    GithubLabelsMapper.fromLabelPrefix(mockLabelPrefix),
  );
});

describe('GithubEpicStorage', () => {
  describe('createInstance', () => {
    test('rejects an invalid config', () => {
      expect(() =>
        GithubEpicStorage.createInstance({} as never, {
          owner: 'octo-owner',
          repo: 'octo-tasks',
          labelPrefix: ' ',
        }),
      ).toThrow('Invalid GitHub storage config: "labelPrefix" must not be empty');
    });
  });

  describe('create', () => {
    test('stores and returns the epic', async () => {
      const created = await storage.create(mockMinimalEpic);

      expect(created).toEqual(mockMinimalEpic);
      await expect(storage.findById(mockMinimalEpic.id)).resolves.toEqual(mockMinimalEpic);
    });

    test('stores an epic with all optional fields without loss', async () => {
      await storage.create(mockFullEpic);

      await expect(storage.findById(mockFullEpic.id)).resolves.toEqual(mockFullEpic);
    });

    test('creates an issue with the marker and epic labels and the visible description', async () => {
      await storage.create(mockFullEpic);

      expect(client.issues[0]).toMatchObject({
        title: 'Garden makeover',
        state: 'open',
        labels: [{ name: 'lib-tasks' }, { name: 'lib-tasks:epic' }],
      });
      expect(client.issues[0].body).toMatch(/^Everything \*\*outside\*\* --> including the shed\./);
    });

    test('creates a closed issue for a closed epic', async () => {
      await storage.create({ ...mockMinimalEpic, status: 'closed' });

      expect(client.issues[0]).toMatchObject({ state: 'closed', state_reason: 'completed' });
    });
  });

  describe('findById', () => {
    test('returns undefined for an unknown id', async () => {
      const found = await storage.findById('unknown');

      expect(found).toBeUndefined();
    });

    test('finds closed epics', async () => {
      await storage.create({ ...mockMinimalEpic, status: 'closed' });

      const found = await storage.findById(mockMinimalEpic.id);

      expect(found?.status).toBe('closed');
    });

    test('ignores issues without the epic label', async () => {
      await storage.create(mockMinimalEpic);
      client.issues[0].labels = [{ name: 'lib-tasks' }];

      const found = await storage.findById(mockMinimalEpic.id);

      expect(found).toBeUndefined();
    });

    test('ignores issues without the marker label', async () => {
      await storage.create(mockMinimalEpic);
      client.issues[0].labels = [{ name: 'lib-tasks:epic' }];

      const found = await storage.findById(mockMinimalEpic.id);

      expect(found).toBeUndefined();
    });

    test('reflects changes made in the GitHub UI', async () => {
      await storage.create(mockFullEpic);
      client.issues[0].title = 'Renamed on GitHub';
      client.issues[0].body =
        client.issues[0].body?.replace(mockFullEpic.description ?? '', 'New description') ?? null;
      client.issues[0].state = 'closed';

      const found = await storage.findById(mockFullEpic.id);

      expect(found).toEqual({
        ...mockFullEpic,
        title: 'Renamed on GitHub',
        description: 'New description',
        status: 'closed',
      });
    });
  });

  describe('update', () => {
    test('merges the patch into an existing epic', async () => {
      await storage.create(mockFullEpic);

      const updated = await storage.update(mockFullEpic.id, { title: 'Garden', color: '#000000' });

      expect(updated).toEqual({ ...mockFullEpic, title: 'Garden', color: '#000000' });
      expect(client.issues).toHaveLength(1);
    });

    test('closes the issue when the epic is closed', async () => {
      await storage.create(mockMinimalEpic);

      await storage.update(mockMinimalEpic.id, { status: 'closed' });

      expect(client.issues[0]).toMatchObject({ state: 'closed', state_reason: 'completed' });
      await expect(storage.findById(mockMinimalEpic.id)).resolves.toMatchObject({
        status: 'closed',
      });
    });

    test('removes optional fields patched to undefined', async () => {
      await storage.create(mockFullEpic);

      const updated = await storage.update(mockFullEpic.id, {
        description: undefined,
        targetDate: undefined,
      });

      expect(updated).not.toHaveProperty('description');
      expect(updated).not.toHaveProperty('targetDate');
    });

    test('keeps labels and assignees added in the GitHub UI', async () => {
      await storage.create(mockMinimalEpic);
      client.issues[0].labels.push({ name: 'garden' }, { name: 'lib-tasks:blocked' });
      client.issues[0].assignees = [
        { login: 'octocat' } as NonNullable<(typeof client.issues)[0]['assignees']>[number],
      ];

      await storage.update(mockMinimalEpic.id, { title: 'Renamed' });

      expect(client.issues[0].labels).toEqual([
        { name: 'lib-tasks' },
        { name: 'lib-tasks:epic' },
        { name: 'garden' },
      ]);
      expect(client.issues[0].assignees?.map((assignee) => assignee.login)).toEqual(['octocat']);
    });

    test('returns undefined for an unknown id', async () => {
      const updated = await storage.update('unknown', { status: 'closed' });

      expect(updated).toBeUndefined();
    });
  });

  describe('delete', () => {
    test('removes an existing epic and returns true', async () => {
      await storage.create(mockMinimalEpic);

      const deleted = await storage.delete(mockMinimalEpic.id);

      expect(deleted).toBe(true);
      expect(client.issues).toEqual([]);
    });

    test('returns false for an unknown id', async () => {
      const deleted = await storage.delete('unknown');

      expect(deleted).toBe(false);
    });
  });

  describe('list', () => {
    test('returns all epics regardless of state', async () => {
      const closedEpic = { ...mockFullEpic, status: 'closed' as const };
      await storage.create(mockMinimalEpic);
      await storage.create(closedEpic);

      const results = await storage.list();

      expect(results).toEqual([mockMinimalEpic, closedEpic]);
    });

    test('keeps epics and tasks in the same repository apart', async () => {
      const metadataService = IssueMetadataService.createInstance();
      const taskStorage = new GithubTaskStorage(
        client,
        GithubTaskMapper.createInstance(mockLabelPrefix, metadataService),
        GithubLabelsMapper.fromLabelPrefix(mockLabelPrefix),
        metadataService,
        GithubTaskRelationsService.createInstance(client),
      );
      await storage.create(mockMinimalEpic);
      await taskStorage.create({ ...mockMinimalTask, epicId: mockMinimalEpic.id });

      const epics = await storage.list();
      const tasks = await taskStorage.list();

      expect(epics).toEqual([mockMinimalEpic]);
      expect(tasks).toEqual([{ ...mockMinimalTask, epicId: mockMinimalEpic.id }]);
    });

    test('ignores epic issues without valid metadata', async () => {
      client.seedIssue({
        title: 'Hand-written epic',
        body: 'No metadata',
        state: 'open',
        state_reason: null,
        labels: [{ name: 'lib-tasks' }, { name: 'lib-tasks:epic' }],
        assignees: [],
      });

      const results = await storage.list();

      expect(results).toEqual([]);
    });

    test('returns independent copies that do not leak mutations back into storage', async () => {
      await storage.create(mockMinimalEpic);

      const results = await storage.list();
      results[0].title = 'mutated';

      await expect(storage.findById(mockMinimalEpic.id)).resolves.toEqual(mockMinimalEpic);
    });
  });
});
