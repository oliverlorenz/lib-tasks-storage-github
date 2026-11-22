import type {
  GithubClient,
  GithubIssue,
  GithubIssueListFilter,
  GithubIssuePayload,
  GithubMilestone,
  GithubMilestonePayload,
} from './github-client.types.js';

export const mockGithubRepository = { owner: 'octo-owner', repo: 'octo-tasks' };

export function toMockIssueId(issueNumber: number): number {
  return 1000 + issueNumber;
}

export class FakeGithubClient implements GithubClient {
  public readonly issues: GithubIssue[] = [];
  public readonly milestones: GithubMilestone[] = [];
  public readonly milestoneNumberByIssueNumber = new Map<number, number | null>();
  public readonly parentNumberBySubIssueId = new Map<number, number>();
  public readonly blockingIssueIdsByIssueNumber = new Map<number, Set<number>>();
  private nextIssueNumber = 1;

  public listIssues(filter: GithubIssueListFilter): Promise<GithubIssue[]> {
    const matching = this.issues.filter(
      (issue) =>
        (filter.state === 'all' || issue.state === filter.state) &&
        filter.labels.every((label) => this.labelNamesOf(issue).includes(label)),
    );
    return Promise.resolve(structuredClone(matching));
  }

  public createIssue(payload: GithubIssuePayload): Promise<GithubIssue> {
    const issueNumber = this.nextIssueNumber++;
    const issue = this.toIssue(issueNumber, payload);
    this.issues.push(issue);
    return Promise.resolve(structuredClone(issue));
  }

  public updateIssue(issueNumber: number, payload: GithubIssuePayload): Promise<GithubIssue> {
    const index = this.issues.findIndex((issue) => issue.number === issueNumber);
    if (index === -1) {
      return Promise.reject(
        new Error(`GitHub API request failed: issue #${issueNumber} not found`),
      );
    }
    const issue = this.toIssue(issueNumber, payload);
    this.issues[index] = issue;
    return Promise.resolve(structuredClone(issue));
  }

  public deleteIssue(nodeId: string): Promise<void> {
    const index = this.issues.findIndex((issue) => issue.node_id === nodeId);
    if (index !== -1) {
      this.issues.splice(index, 1);
    }
    return Promise.resolve();
  }

  public listMilestones(): Promise<GithubMilestone[]> {
    return Promise.resolve(structuredClone(this.milestones));
  }

  public createMilestone(payload: GithubMilestonePayload): Promise<GithubMilestone> {
    const milestoneNumber =
      Math.max(0, ...this.milestones.map((milestone) => milestone.number)) + 1;
    const milestone = this.toMilestone(milestoneNumber, payload);
    this.milestones.push(milestone);
    return Promise.resolve(structuredClone(milestone));
  }

  public updateMilestone(
    milestoneNumber: number,
    payload: GithubMilestonePayload,
  ): Promise<GithubMilestone> {
    const index = this.milestones.findIndex((milestone) => milestone.number === milestoneNumber);
    if (index === -1) {
      return Promise.reject(
        new Error(`GitHub API request failed: milestone #${milestoneNumber} not found`),
      );
    }
    const milestone = this.toMilestone(milestoneNumber, payload);
    this.milestones[index] = milestone;
    return Promise.resolve(structuredClone(milestone));
  }

  public deleteMilestone(milestoneNumber: number): Promise<void> {
    const index = this.milestones.findIndex((milestone) => milestone.number === milestoneNumber);
    if (index !== -1) {
      this.milestones.splice(index, 1);
    }
    return Promise.resolve();
  }

  public addSubIssue(parentIssueNumber: number, subIssueId: number): Promise<void> {
    this.parentNumberBySubIssueId.set(subIssueId, parentIssueNumber);
    return Promise.resolve();
  }

  public removeSubIssue(parentIssueNumber: number, subIssueId: number): Promise<void> {
    if (this.parentNumberBySubIssueId.get(subIssueId) === parentIssueNumber) {
      this.parentNumberBySubIssueId.delete(subIssueId);
    }
    return Promise.resolve();
  }

  public addBlockedByDependency(issueNumber: number, blockingIssueId: number): Promise<void> {
    const blockingIssueIds = this.blockingIssueIdsByIssueNumber.get(issueNumber) ?? new Set();
    blockingIssueIds.add(blockingIssueId);
    this.blockingIssueIdsByIssueNumber.set(issueNumber, blockingIssueIds);
    return Promise.resolve();
  }

  public removeBlockedByDependency(issueNumber: number, blockingIssueId: number): Promise<void> {
    this.blockingIssueIdsByIssueNumber.get(issueNumber)?.delete(blockingIssueId);
    return Promise.resolve();
  }

  public seedIssue(issue: Omit<GithubIssue, 'id' | 'number' | 'node_id'>): GithubIssue {
    const issueNumber = this.nextIssueNumber++;
    const seeded: GithubIssue = {
      ...issue,
      id: toMockIssueId(issueNumber),
      number: issueNumber,
      node_id: `I_node_${issueNumber}`,
    };
    this.issues.push(seeded);
    return seeded;
  }

  private toIssue(issueNumber: number, payload: GithubIssuePayload): GithubIssue {
    this.milestoneNumberByIssueNumber.set(issueNumber, payload.milestone);
    return {
      id: toMockIssueId(issueNumber),
      number: issueNumber,
      node_id: `I_node_${issueNumber}`,
      title: payload.title,
      body: payload.body,
      state: payload.state,
      state_reason: payload.stateReason ?? null,
      labels: payload.labels.map((name) => ({ name })),
      assignees: payload.assignees.map(
        (login) => ({ login }) as NonNullable<GithubIssue['assignees']>[number],
      ),
    };
  }

  private toMilestone(milestoneNumber: number, payload: GithubMilestonePayload): GithubMilestone {
    return {
      number: milestoneNumber,
      title: payload.title,
      description: payload.description,
      state: payload.state,
      due_on: payload.dueOn,
    };
  }

  private labelNamesOf(issue: GithubIssue): string[] {
    return issue.labels.map((label) => (typeof label === 'string' ? label : (label.name ?? '')));
  }
}
