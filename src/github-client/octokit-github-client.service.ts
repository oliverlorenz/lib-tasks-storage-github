import type { Octokit } from '@octokit/rest';
import type {
  GithubClient,
  GithubIssue,
  GithubIssueListFilter,
  GithubIssuePayload,
  GithubMilestone,
  GithubMilestonePayload,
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

  public async createMilestone(payload: GithubMilestonePayload): Promise<GithubMilestone> {
    const response = await this.request('create milestone', () =>
      this.octokit.rest.issues.createMilestone({
        ...this.repository,
        ...this.toMilestoneParameters(payload),
      }),
    );
    return response.data;
  }

  public async updateMilestone(
    milestoneNumber: number,
    payload: GithubMilestonePayload,
  ): Promise<GithubMilestone> {
    const response = await this.request(`update milestone #${milestoneNumber}`, () =>
      this.octokit.rest.issues.updateMilestone({
        ...this.repository,
        milestone_number: milestoneNumber,
        ...this.toMilestoneParameters(payload),
      }),
    );
    return response.data;
  }

  public async deleteMilestone(milestoneNumber: number): Promise<void> {
    await this.request(`delete milestone #${milestoneNumber}`, () =>
      this.octokit.rest.issues.deleteMilestone({
        ...this.repository,
        milestone_number: milestoneNumber,
      }),
    );
  }

  public async addSubIssue(parentIssueNumber: number, subIssueId: number): Promise<void> {
    await this.request(`add sub-issue ${subIssueId} to issue #${parentIssueNumber}`, () =>
      this.octokit.rest.issues.addSubIssue({
        ...this.repository,
        issue_number: parentIssueNumber,
        sub_issue_id: subIssueId,
        replace_parent: true,
      }),
    );
  }

  public async removeSubIssue(parentIssueNumber: number, subIssueId: number): Promise<void> {
    await this.requestIgnoringNotFound(
      `remove sub-issue ${subIssueId} from issue #${parentIssueNumber}`,
      () =>
        this.octokit.rest.issues.removeSubIssue({
          ...this.repository,
          issue_number: parentIssueNumber,
          sub_issue_id: subIssueId,
        }),
    );
  }

  public async addBlockedByDependency(issueNumber: number, blockingIssueId: number): Promise<void> {
    await this.request(`add blocked-by ${blockingIssueId} to issue #${issueNumber}`, () =>
      this.octokit.rest.issues.addBlockedByDependency({
        ...this.repository,
        issue_number: issueNumber,
        issue_id: blockingIssueId,
      }),
    );
  }

  public async removeBlockedByDependency(
    issueNumber: number,
    blockingIssueId: number,
  ): Promise<void> {
    await this.requestIgnoringNotFound(
      `remove blocked-by ${blockingIssueId} from issue #${issueNumber}`,
      () =>
        this.octokit.rest.issues.removeDependencyBlockedBy({
          ...this.repository,
          issue_number: issueNumber,
          issue_id: blockingIssueId,
        }),
    );
  }

  private toMilestoneParameters(payload: GithubMilestonePayload): {
    title: string;
    description: string;
    state: GithubMilestonePayload['state'];
    due_on: string;
  } {
    return {
      title: payload.title,
      description: payload.description,
      state: payload.state,
      due_on: payload.dueOn,
    };
  }

  private async requestIgnoringNotFound(
    operation: string,
    call: () => Promise<unknown>,
  ): Promise<void> {
    try {
      await call();
    } catch (error) {
      if (!this.isNotFoundError(error)) {
        throw this.toRequestError(operation, error);
      }
    }
  }

  private isNotFoundError(error: unknown): boolean {
    return typeof error === 'object' && error !== null && 'status' in error && error.status === 404;
  }

  private async request<T>(operation: string, call: () => Promise<T>): Promise<T> {
    try {
      return await call();
    } catch (error) {
      throw this.toRequestError(operation, error);
    }
  }

  private toRequestError(operation: string, error: unknown): Error {
    const reason = error instanceof Error ? error.message : String(error);
    return new Error(
      `GitHub API request failed (${operation} in ${this.repository.owner}/${this.repository.repo}): ${reason}`,
      { cause: error },
    );
  }
}
