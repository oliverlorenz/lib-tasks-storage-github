import type { RestEndpointMethodTypes } from '@octokit/rest';

type GithubIssueResponse = RestEndpointMethodTypes['issues']['get']['response']['data'];
type GithubMilestoneResponse =
  RestEndpointMethodTypes['issues']['getMilestone']['response']['data'];

export type GithubRepository = {
  owner: string;
  repo: string;
};

export type GithubIssue = Pick<
  GithubIssueResponse,
  'id' | 'number' | 'node_id' | 'title' | 'body' | 'state' | 'state_reason' | 'labels' | 'assignees'
>;

export type GithubIssueState = 'open' | 'closed';

export type GithubIssueStateReason = 'completed' | 'not_planned';

export type GithubIssuePayload = {
  title: string;
  body: string;
  state: GithubIssueState;
  stateReason?: GithubIssueStateReason;
  labels: string[];
  assignees: string[];
  milestone: number | null;
};

export type GithubIssueListFilter = {
  labels: string[];
  state: GithubIssueState | 'all';
};

export type GithubMilestone = Pick<
  GithubMilestoneResponse,
  'number' | 'title' | 'description' | 'state' | 'due_on'
>;

export type GithubMilestoneState = 'open' | 'closed';

export type GithubMilestonePayload = {
  title: string;
  description: string;
  state: GithubMilestoneState;
  dueOn: string;
};

export interface GithubClient {
  listIssues(filter: GithubIssueListFilter): Promise<GithubIssue[]>;
  createIssue(payload: GithubIssuePayload): Promise<GithubIssue>;
  updateIssue(issueNumber: number, payload: GithubIssuePayload): Promise<GithubIssue>;
  deleteIssue(nodeId: string): Promise<void>;
  listMilestones(): Promise<GithubMilestone[]>;
  createMilestone(payload: GithubMilestonePayload): Promise<GithubMilestone>;
  updateMilestone(
    milestoneNumber: number,
    payload: GithubMilestonePayload,
  ): Promise<GithubMilestone>;
  deleteMilestone(milestoneNumber: number): Promise<void>;
  addSubIssue(parentIssueNumber: number, subIssueId: number): Promise<void>;
  removeSubIssue(parentIssueNumber: number, subIssueId: number): Promise<void>;
  addBlockedByDependency(issueNumber: number, blockingIssueId: number): Promise<void>;
  removeBlockedByDependency(issueNumber: number, blockingIssueId: number): Promise<void>;
}
