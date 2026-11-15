import type { RestEndpointMethodTypes } from '@octokit/rest';

type GithubIssueResponse = RestEndpointMethodTypes['issues']['get']['response']['data'];

export type GithubIssue = Pick<
  GithubIssueResponse,
  | 'number'
  | 'node_id'
  | 'title'
  | 'body'
  | 'state'
  | 'state_reason'
  | 'labels'
  | 'assignees'
  | 'pull_request'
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

export type MappingResult<T> = { ok: true; value: T } | { ok: false; reason: string };
