import type { Milestone } from '@oliverlorenz/lib-tasks';
import { beforeEach, describe, expect, test } from 'vitest';
import { FakeGithubClient } from '../github-client/github-client.mocks.js';
import { GithubMilestoneMapper } from './github-milestone.mapper.js';
import {
  createMockGithubMilestone,
  mockMilestone,
  mockMilestoneWithEpic,
} from './github-milestone.mocks.js';
import { GithubMilestoneStorage } from './github-milestone-storage.service.js';

let client: FakeGithubClient;
let storage: GithubMilestoneStorage;

beforeEach(() => {
  client = new FakeGithubClient();
  storage = new GithubMilestoneStorage(client, GithubMilestoneMapper.createInstance());
});

describe('GithubMilestoneStorage', () => {
  describe('createInstance', () => {
    test('rejects an invalid config', () => {
      expect(() =>
        GithubMilestoneStorage.createInstance({} as never, { owner: 'octo-owner', repo: ' ' }),
      ).toThrow('Invalid GitHub storage config: "repo" must not be empty');
    });
  });

  describe('create', () => {
    test('stores and returns the milestone', async () => {
      const created = await storage.create(mockMilestone);

      expect(created).toEqual(mockMilestone);
      await expect(storage.findById(mockMilestone.id)).resolves.toEqual(mockMilestone);
    });

    test('stores a milestone with an epic without loss', async () => {
      await storage.create(mockMilestoneWithEpic);

      await expect(storage.findById(mockMilestoneWithEpic.id)).resolves.toEqual(
        mockMilestoneWithEpic,
      );
    });

    test('creates a native GitHub milestone with title, state and due date', async () => {
      await storage.create(mockMilestone);

      expect(client.milestones).toEqual([
        expect.objectContaining({
          title: 'Beta release',
          state: 'open',
          due_on: '2026-12-01T12:00:00.000Z',
        }),
      ]);
    });

    test('creates a closed GitHub milestone for a missed milestone', async () => {
      const created = await storage.create({ ...mockMilestone, status: 'missed' });

      expect(created.status).toBe('missed');
      expect(client.milestones[0].state).toBe('closed');
    });
  });

  describe('findById', () => {
    test('returns undefined for an unknown id', async () => {
      const found = await storage.findById('unknown');

      expect(found).toBeUndefined();
    });

    test('finds closed milestones', async () => {
      await storage.create({ ...mockMilestone, status: 'reached' });

      const found = await storage.findById(mockMilestone.id);

      expect(found?.status).toBe('reached');
    });

    test('keeps the exact due date when GitHub normalizes the time of day', async () => {
      await storage.create(mockMilestone);
      client.milestones[0].due_on = '2026-12-01T08:00:00Z';

      const found = await storage.findById(mockMilestone.id);

      expect(found?.dueDate).toEqual(mockMilestone.dueDate);
    });

    test('reflects changes made in the GitHub UI', async () => {
      await storage.create(mockMilestone);
      client.milestones[0].title = 'Renamed on GitHub';
      client.milestones[0].due_on = '2026-12-24T08:00:00Z';
      client.milestones[0].state = 'closed';

      const found = await storage.findById(mockMilestone.id);

      expect(found).toEqual({
        ...mockMilestone,
        title: 'Renamed on GitHub',
        dueDate: new Date('2026-12-24T08:00:00Z'),
        status: 'reached',
      });
    });
  });

  describe('update', () => {
    test('closes the GitHub milestone when the milestone is reached', async () => {
      await storage.create(mockMilestone);

      await storage.update(mockMilestone.id, { status: 'reached' });

      expect(client.milestones[0].state).toBe('closed');
      await expect(storage.findById(mockMilestone.id)).resolves.toMatchObject({
        status: 'reached',
      });
    });

    test('distinguishes missed from reached milestones', async () => {
      await storage.create(mockMilestone);

      const updated = await storage.update(mockMilestone.id, { status: 'missed' });

      expect(updated?.status).toBe('missed');
      expect(client.milestones[0].state).toBe('closed');
    });

    test('reopens a closed milestone', async () => {
      await storage.create({ ...mockMilestone, status: 'reached' });

      const updated = await storage.update(mockMilestone.id, { status: 'open' });

      expect(updated?.status).toBe('open');
      expect(client.milestones[0].state).toBe('open');
    });

    test('merges the patch into the existing milestone', async () => {
      await storage.create(mockMilestoneWithEpic);
      const dueDate = new Date('2027-02-01T10:00:00.000Z');

      const updated = await storage.update(mockMilestoneWithEpic.id, { title: 'GA', dueDate });

      expect(updated).toEqual({ ...mockMilestoneWithEpic, title: 'GA', dueDate });
      expect(client.milestones).toHaveLength(1);
      expect(client.milestones[0].due_on).toBe('2027-02-01T12:00:00.000Z');
    });

    test('removes the epicId when patched to undefined', async () => {
      await storage.create(mockMilestoneWithEpic);

      const updated = await storage.update(mockMilestoneWithEpic.id, { epicId: undefined });

      expect(updated).not.toHaveProperty('epicId');
    });

    test('returns undefined for an unknown id', async () => {
      const updated = await storage.update('unknown', { status: 'reached' });

      expect(updated).toBeUndefined();
    });
  });

  describe('delete', () => {
    test('removes an existing milestone and returns true', async () => {
      await storage.create(mockMilestone);

      const deleted = await storage.delete(mockMilestone.id);

      expect(deleted).toBe(true);
      expect(client.milestones).toEqual([]);
    });

    test('returns false for an unknown id', async () => {
      const deleted = await storage.delete('unknown');

      expect(deleted).toBe(false);
    });
  });

  describe('list', () => {
    test('returns all managed milestones regardless of state', async () => {
      const reached: Milestone = { ...mockMilestoneWithEpic, status: 'reached' };
      await storage.create(mockMilestone);
      await storage.create(reached);

      const results = await storage.list();

      expect(results).toEqual([mockMilestone, reached]);
    });

    test('ignores milestones without a metadata block', async () => {
      client.milestones.push(
        createMockGithubMilestone({ description: 'Hand-written', due_on: '2026-12-01T08:00:00Z' }),
      );

      const results = await storage.list();

      expect(results).toEqual([]);
    });

    test('returns independent copies that do not leak mutations back into storage', async () => {
      await storage.create(mockMilestone);

      const results = await storage.list();
      results[0].title = 'mutated';

      await expect(storage.findById(mockMilestone.id)).resolves.toEqual(mockMilestone);
    });
  });
});
