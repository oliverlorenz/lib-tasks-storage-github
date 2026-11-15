import type { Octokit } from '@octokit/rest';
import { beforeEach, describe, expect, test } from 'vitest';
import { mockDeep } from 'vitest-mock-extended';
import type { DeepMockProxy } from 'vitest-mock-extended';
import { mockGithubRepository } from './github-client.mocks.js';
import type { GithubIssuePayload } from './github-client.types.js';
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
