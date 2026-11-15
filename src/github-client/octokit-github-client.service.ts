import type { Octokit } from '@octokit/rest';
import type {
  GithubClient,
  GithubIssue,
  GithubIssueListFilter,
  GithubIssuePayload,
  GithubMilestone,
  GithubRepository,
} from './github-client.types.js';

const DELETE_ISSUE_MUTATION = `
  mutation DeleteIssue($issueId: ID!) {
    deleteIssue(input: { issueId: $issueId }) {
      clientMutationId
    }
  }
`;

export class OctokitGithubClient implements GithubClient {
  public static createInstance(
    octokit: Octokit,
    repository: GithubRepository,
  ): OctokitGithubClient {
    return new OctokitGithubClient(octokit, repository);
  }

  constructor(
    private readonly octokit: Octokit,
    private readonly repository: GithubRepository,
  ) {}

  public async listIssues(filter: GithubIssueListFilter): Promise<GithubIssue[]> {
    const issues = await this.request('list issues', () =>
      this.octokit.paginate(this.octokit.rest.issues.listForRepo, {
        ...this.repository,
        labels: filter.labels.join(','),
        state: filter.state,
        per_page: 100,
      }),
    );
    return issues.filter((issue) => issue.pull_request === undefined);
  }

  public async createIssue(payload: GithubIssuePayload): Promise<GithubIssue> {
    const response = await this.request('create issue', () =>
      this.octokit.rest.issues.create({
        ...this.repository,
        title: payload.title,
        body: payload.body,
        labels: payload.labels,
        assignees: payload.assignees,
        milestone: payload.milestone,
      }),
    );
    return payload.state === 'closed'
      ? this.updateIssue(response.data.number, payload)
      : response.data;
  }

  public async updateIssue(issueNumber: number, payload: GithubIssuePayload): Promise<GithubIssue> {
    const response = await this.request(`update issue #${issueNumber}`, () =>
      this.octokit.rest.issues.update({
        ...this.repository,
        issue_number: issueNumber,
        title: payload.title,
        body: payload.body,
        state: payload.state,
        ...(payload.stateReason === undefined ? {} : { state_reason: payload.stateReason }),
        labels: payload.labels,
        assignees: payload.assignees,
        milestone: payload.milestone,
      }),
    );
    return response.data;
  }

  public async deleteIssue(nodeId: string): Promise<void> {
    await this.request(`delete issue ${nodeId}`, () =>
      this.octokit.graphql(DELETE_ISSUE_MUTATION, { issueId: nodeId }),
    );
  }

  public async listMilestones(): Promise<GithubMilestone[]> {
    return this.request('list milestones', () =>
      this.octokit.paginate(this.octokit.rest.issues.listMilestones, {
        ...this.repository,
        state: 'all',
        per_page: 100,
      }),
    );
  }

  private async request<T>(operation: string, call: () => Promise<T>): Promise<T> {
    try {
      return await call();
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new Error(
        `GitHub API request failed (${operation} in ${this.repository.owner}/${this.repository.repo}): ${reason}`,
        { cause: error },
      );
    }
  }
}
