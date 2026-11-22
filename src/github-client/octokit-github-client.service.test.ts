import type { Octokit } from '@octokit/rest';
import { beforeEach, describe, expect, test } from 'vitest';
import { mockDeep } from 'vitest-mock-extended';
import type { DeepMockProxy } from 'vitest-mock-extended';
import { mockGithubRepository } from './github-client.mocks.js';
import type { GithubIssuePayload, GithubMilestonePayload } from './github-client.types.js';
import { OctokitGithubClient } from './octokit-github-client.service.js';

const openPayload: GithubIssuePayload = {
  title: 'Wash laundry',
  body: 'body',
  state: 'open',
  labels: ['lib-tasks'],
  assignees: ['octocat'],
  milestone: null,
};

const closedPayload: GithubIssuePayload = {
  ...openPayload,
  state: 'closed',
  stateReason: 'not_planned',
  milestone: 7,
};

const milestonePayload: GithubMilestonePayload = {
  title: 'Beta release',
  description: 'meta',
  state: 'closed',
  dueOn: '2026-12-01T12:00:00.000Z',
};

let octokit: DeepMockProxy<Octokit>;
let client: OctokitGithubClient;

beforeEach(() => {
  octokit = mockDeep<Octokit>({ funcPropSupport: true });
  client = OctokitGithubClient.createInstance(octokit, mockGithubRepository);
});

describe('OctokitGithubClient', () => {
  describe('listIssues', () => {
    test('paginates issues with comma-separated labels and state', async () => {
      octokit.paginate.mockResolvedValue([]);

      await client.listIssues({ labels: ['lib-tasks', 'chores'], state: 'open' });

      expect(octokit.paginate).toHaveBeenCalledWith(octokit.rest.issues.listForRepo, {
        owner: 'octo-owner',
        repo: 'octo-tasks',
        labels: 'lib-tasks,chores',
        state: 'open',
        per_page: 100,
      });
    });

    test('excludes pull requests', async () => {
      octokit.paginate.mockResolvedValue([
        { number: 1 },
        { number: 2, pull_request: { url: 'https://api.github.com/pulls/2' } },
      ]);

      const issues = await client.listIssues({ labels: ['lib-tasks'], state: 'all' });

      expect(issues.map((issue) => issue.number)).toEqual([1]);
    });
  });

  describe('createIssue', () => {
    test('creates an open issue with a single request', async () => {
      octokit.rest.issues.create.mockResolvedValue({ data: { number: 5 } } as never);

      const issue = await client.createIssue(openPayload);

      expect(issue.number).toBe(5);
      expect(octokit.rest.issues.create).toHaveBeenCalledWith({
        owner: 'octo-owner',
        repo: 'octo-tasks',
        title: 'Wash laundry',
        body: 'body',
        labels: ['lib-tasks'],
        assignees: ['octocat'],
        milestone: null,
      });
      expect(octokit.rest.issues.update).not.toHaveBeenCalled();
    });

    test('closes the issue right after creating it for a closed payload', async () => {
      octokit.rest.issues.create.mockResolvedValue({ data: { number: 5, state: 'open' } } as never);
      octokit.rest.issues.update.mockResolvedValue({
        data: { number: 5, state: 'closed' },
      } as never);

      const issue = await client.createIssue(closedPayload);

      expect(issue.state).toBe('closed');
      expect(octokit.rest.issues.update).toHaveBeenCalledWith(
        expect.objectContaining({ issue_number: 5, state: 'closed', state_reason: 'not_planned' }),
      );
    });
  });

  describe('updateIssue', () => {
    test('sends all payload fields including the state reason', async () => {
      octokit.rest.issues.update.mockResolvedValue({ data: { number: 5 } } as never);

      await client.updateIssue(5, closedPayload);

      expect(octokit.rest.issues.update).toHaveBeenCalledWith({
        owner: 'octo-owner',
        repo: 'octo-tasks',
        issue_number: 5,
        title: 'Wash laundry',
        body: 'body',
        state: 'closed',
        state_reason: 'not_planned',
        labels: ['lib-tasks'],
        assignees: ['octocat'],
        milestone: 7,
      });
    });

    test('omits the state reason for open issues', async () => {
      octokit.rest.issues.update.mockResolvedValue({ data: { number: 5 } } as never);

      await client.updateIssue(5, openPayload);

      expect(octokit.rest.issues.update).toHaveBeenCalledWith(
        expect.not.objectContaining({ state_reason: expect.anything() }),
      );
    });
  });

  describe('deleteIssue', () => {
    test('deletes the issue via the GraphQL deleteIssue mutation', async () => {
      octokit.graphql.mockResolvedValue({});

      await client.deleteIssue('I_node_5');

      expect(octokit.graphql).toHaveBeenCalledWith(expect.stringContaining('deleteIssue'), {
        issueId: 'I_node_5',
      });
    });
  });

  describe('listMilestones', () => {
    test('paginates all milestones regardless of state', async () => {
      octokit.paginate.mockResolvedValue([{ number: 1 }]);

      const milestones = await client.listMilestones();

      expect(milestones).toEqual([{ number: 1 }]);
      expect(octokit.paginate).toHaveBeenCalledWith(octokit.rest.issues.listMilestones, {
        owner: 'octo-owner',
        repo: 'octo-tasks',
        state: 'all',
        per_page: 100,
      });
    });
  });

  describe('createMilestone', () => {
    test('creates the milestone with all payload fields', async () => {
      octokit.rest.issues.createMilestone.mockResolvedValue({ data: { number: 3 } } as never);

      const milestone = await client.createMilestone(milestonePayload);

      expect(milestone.number).toBe(3);
      expect(octokit.rest.issues.createMilestone).toHaveBeenCalledWith({
        owner: 'octo-owner',
        repo: 'octo-tasks',
        title: 'Beta release',
        description: 'meta',
        state: 'closed',
        due_on: '2026-12-01T12:00:00.000Z',
      });
    });
  });

  describe('updateMilestone', () => {
    test('updates the milestone by number with all payload fields', async () => {
      octokit.rest.issues.updateMilestone.mockResolvedValue({ data: { number: 3 } } as never);

      await client.updateMilestone(3, milestonePayload);

      expect(octokit.rest.issues.updateMilestone).toHaveBeenCalledWith({
        owner: 'octo-owner',
        repo: 'octo-tasks',
        milestone_number: 3,
        title: 'Beta release',
        description: 'meta',
        state: 'closed',
        due_on: '2026-12-01T12:00:00.000Z',
      });
    });
  });

  describe('deleteMilestone', () => {
    test('deletes the milestone via REST', async () => {
      octokit.rest.issues.deleteMilestone.mockResolvedValue({} as never);

      await client.deleteMilestone(3);

      expect(octokit.rest.issues.deleteMilestone).toHaveBeenCalledWith({
        owner: 'octo-owner',
        repo: 'octo-tasks',
        milestone_number: 3,
      });
    });
  });

  describe('addSubIssue', () => {
    test('adds the sub-issue by id and replaces an existing parent', async () => {
      octokit.rest.issues.addSubIssue.mockResolvedValue({} as never);

      await client.addSubIssue(5, 1006);

      expect(octokit.rest.issues.addSubIssue).toHaveBeenCalledWith({
        owner: 'octo-owner',
        repo: 'octo-tasks',
        issue_number: 5,
        sub_issue_id: 1006,
        replace_parent: true,
      });
    });
  });

  describe('removeSubIssue', () => {
    test('removes the sub-issue by id', async () => {
      octokit.rest.issues.removeSubIssue.mockResolvedValue({} as never);

      await client.removeSubIssue(5, 1006);

      expect(octokit.rest.issues.removeSubIssue).toHaveBeenCalledWith({
        owner: 'octo-owner',
        repo: 'octo-tasks',
        issue_number: 5,
        sub_issue_id: 1006,
      });
    });

    test('ignores a relation that no longer exists', async () => {
      octokit.rest.issues.removeSubIssue.mockRejectedValue(
        Object.assign(new Error('Not Found'), { status: 404 }),
      );

      await expect(client.removeSubIssue(5, 1006)).resolves.toBeUndefined();
    });

    test('wraps other errors', async () => {
      octokit.rest.issues.removeSubIssue.mockRejectedValue(
        Object.assign(new Error('Forbidden'), { status: 403 }),
      );

      await expect(client.removeSubIssue(5, 1006)).rejects.toThrow(
        'GitHub API request failed (remove sub-issue 1006 from issue #5 in octo-owner/octo-tasks): Forbidden',
      );
    });
  });

  describe('addBlockedByDependency', () => {
    test('adds the blocking issue by id', async () => {
      octokit.rest.issues.addBlockedByDependency.mockResolvedValue({} as never);

      await client.addBlockedByDependency(5, 1007);

      expect(octokit.rest.issues.addBlockedByDependency).toHaveBeenCalledWith({
        owner: 'octo-owner',
        repo: 'octo-tasks',
        issue_number: 5,
        issue_id: 1007,
      });
    });
  });

  describe('removeBlockedByDependency', () => {
    test('removes the blocking issue by id', async () => {
      octokit.rest.issues.removeDependencyBlockedBy.mockResolvedValue({} as never);

      await client.removeBlockedByDependency(5, 1007);

      expect(octokit.rest.issues.removeDependencyBlockedBy).toHaveBeenCalledWith({
        owner: 'octo-owner',
        repo: 'octo-tasks',
        issue_number: 5,
        issue_id: 1007,
      });
    });

    test('ignores a relation that no longer exists', async () => {
      octokit.rest.issues.removeDependencyBlockedBy.mockRejectedValue({ status: 404 });

      await expect(client.removeBlockedByDependency(5, 1007)).resolves.toBeUndefined();
    });

    test('wraps non-object rejections', async () => {
      octokit.rest.issues.removeDependencyBlockedBy.mockRejectedValue('boom');

      await expect(client.removeBlockedByDependency(5, 1007)).rejects.toThrow(
        'GitHub API request failed (remove blocked-by 1007 from issue #5 in octo-owner/octo-tasks): boom',
      );
    });
  });

  describe('error handling', () => {
    test('wraps GitHub errors with operation and repository', async () => {
      const cause = new Error('Validation Failed');
      octokit.rest.issues.update.mockRejectedValue(cause);

      const result = client.updateIssue(5, openPayload);

      await expect(result).rejects.toThrow(
        'GitHub API request failed (update issue #5 in octo-owner/octo-tasks): Validation Failed',
      );
      await expect(result).rejects.toMatchObject({ cause });
    });

    test('wraps non-Error rejections', async () => {
      octokit.graphql.mockRejectedValue('insufficient permissions');

      await expect(client.deleteIssue('I_node_5')).rejects.toThrow(
        'GitHub API request failed (delete issue I_node_5 in octo-owner/octo-tasks): insufficient permissions',
      );
    });
  });
});
