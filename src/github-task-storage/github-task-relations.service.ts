import type { Task, TaskId } from '@oliverlorenz/lib-tasks';
import type { GithubClient, GithubIssue } from '../github-client/index.js';
import type { TaskRelationChange } from './github-task.types.js';

type IssuesByTaskId = ReadonlyMap<TaskId, GithubIssue>;

export class GithubTaskRelationsService {
  public static createInstance(client: GithubClient): GithubTaskRelationsService {
    return new GithubTaskRelationsService(client);
  }

  constructor(private readonly client: GithubClient) {}

  public hasRelationChanges(previous: Task | undefined, current: Task): boolean {
    const previousBlockingIds = this.toBlockingTaskIds(previous);
    const currentBlockingIds = this.toBlockingTaskIds(current);
    return (
      previous?.parentId !== current.parentId ||
      previousBlockingIds.size !== currentBlockingIds.size ||
      [...currentBlockingIds].some((taskId) => !previousBlockingIds.has(taskId))
    );
  }

  public async mirrorRelations(change: TaskRelationChange): Promise<void> {
    if (!this.hasRelationChanges(change.previous, change.current)) {
      return;
    }
    const issuesByTaskId: IssuesByTaskId = new Map(
      change.managedIssues.map((managed) => [managed.task.id, managed.issue]),
    );
    await this.mirrorParent(change, issuesByTaskId);
    await this.mirrorBlockedBy(change, issuesByTaskId);
  }

  private async mirrorParent(
    { issue, previous, current }: TaskRelationChange,
    issuesByTaskId: IssuesByTaskId,
  ): Promise<void> {
    if (previous?.parentId === current.parentId) {
      return;
    }
    const previousParent = this.findOtherIssue(issue, previous?.parentId, issuesByTaskId);
    if (previousParent !== undefined) {
      await this.client.removeSubIssue(previousParent.number, issue.id);
    }
    const currentParent = this.findOtherIssue(issue, current.parentId, issuesByTaskId);
    if (currentParent !== undefined) {
      await this.client.addSubIssue(currentParent.number, issue.id);
    }
  }

  private async mirrorBlockedBy(
    { issue, previous, current }: TaskRelationChange,
    issuesByTaskId: IssuesByTaskId,
  ): Promise<void> {
    const previousBlockingIds = this.toBlockingTaskIds(previous);
    const currentBlockingIds = this.toBlockingTaskIds(current);
    for (const taskId of previousBlockingIds) {
      const blockingIssue = this.findOtherIssue(issue, taskId, issuesByTaskId);
      if (!currentBlockingIds.has(taskId) && blockingIssue !== undefined) {
        await this.client.removeBlockedByDependency(issue.number, blockingIssue.id);
      }
    }
    for (const taskId of currentBlockingIds) {
      const blockingIssue = this.findOtherIssue(issue, taskId, issuesByTaskId);
      if (!previousBlockingIds.has(taskId) && blockingIssue !== undefined) {
        await this.client.addBlockedByDependency(issue.number, blockingIssue.id);
      }
    }
  }

  private toBlockingTaskIds(task: Task | undefined): ReadonlySet<TaskId> {
    return new Set(
      (task?.dependencies ?? [])
        .filter((dependency) => dependency.type === 'finish_to_start')
        .map((dependency) => dependency.taskId),
    );
  }

  private findOtherIssue(
    issue: GithubIssue,
    taskId: TaskId | undefined,
    issuesByTaskId: IssuesByTaskId,
  ): GithubIssue | undefined {
    const otherIssue = taskId === undefined ? undefined : issuesByTaskId.get(taskId);
    return otherIssue?.number === issue.number ? undefined : otherIssue;
  }
}
