import type { Task } from '@oliverlorenz/lib-tasks';
import type { GithubIssue } from '../github-client/index.js';

export type MappingResult<T> = { ok: true; value: T } | { ok: false; reason: string };

export type ManagedTaskIssue = {
  issue: GithubIssue;
  task: Task;
};

export type TaskRelationChange = {
  issue: GithubIssue;
  previous?: Task;
  current: Task;
  managedIssues: ManagedTaskIssue[];
};
