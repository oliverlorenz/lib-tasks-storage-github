import type { Task, TaskStatus } from '@oliverlorenz/lib-tasks';
import { GithubLabelsMapper } from '../github-labels/index.js';
import type { GithubLabelNames } from '../github-labels/index.js';
import { IssueMetadataService } from '../issue-metadata/index.js';
import type {
  GithubIssue,
  GithubIssuePayload,
  GithubIssueState,
  GithubIssueStateReason,
} from '../github-client/index.js';
import type { MappingResult } from './github-task.types.js';
import { TaskMetadataMapper } from './task-metadata.mapper.js';

type GithubIssueStatus = {
  state: GithubIssueState;
  stateReason?: GithubIssueStateReason;
  statusLabel?: string;
};

export class GithubTaskMapper {
  public static createInstance(
    labelPrefix: string,
    metadataService: IssueMetadataService = IssueMetadataService.createInstance(),
  ): GithubTaskMapper {
    return new GithubTaskMapper(labelPrefix, metadataService);
  }

  constructor(
    private readonly labelPrefix: string,
    private readonly metadataService: IssueMetadataService,
  ) {
    this.labels = GithubLabelsMapper.fromLabelPrefix(labelPrefix);
  }

  private readonly labels: GithubLabelNames;

  public fromIssue(issue: GithubIssue): Task | undefined {
    const result = this.mapIssue(issue);
    return result.ok ? result.value : undefined;
  }

  public fromIssueOrFail(issue: GithubIssue): Task {
    const result = this.mapIssue(issue);
    if (!result.ok) {
      throw new Error(`Failed to map issue #${issue.number} to a task: ${result.reason}`);
    }
    return result.value;
  }

  public toIssuePayload(task: Task, milestoneNumber?: number): GithubIssuePayload | undefined {
    const result = this.mapTask(task, milestoneNumber);
    return result.ok ? result.value : undefined;
  }

  public toIssuePayloadOrFail(task: Task, milestoneNumber?: number): GithubIssuePayload {
    const result = this.mapTask(task, milestoneNumber);
    if (!result.ok) {
      throw new Error(`Failed to map task "${task.id}" to an issue: ${result.reason}`);
    }
    return result.value;
  }

  private mapIssue(issue: GithubIssue): MappingResult<Task> {
    const { description, metadata } = this.metadataService.parseIssueBody(issue.body);
    if (metadata === undefined) {
      return { ok: false, reason: 'issue body contains no valid metadata block' };
    }
    const fields = TaskMetadataMapper.fromMetadata(metadata);
    if (!fields.ok) {
      return fields;
    }
    const labelNames = this.toLabelNames(issue.labels);
    return {
      ok: true,
      value: {
        ...fields.value,
        title: issue.title,
        ...(description === undefined ? {} : { description }),
        status: this.toTaskStatus(issue, labelNames),
        tags: labelNames.filter(
          (labelName) => !GithubLabelsMapper.isReservedLabel(this.labelPrefix, labelName),
        ),
        assignees: (issue.assignees ?? []).map((assignee) => assignee.login),
      },
    };
  }

  private mapTask(task: Task, milestoneNumber?: number): MappingResult<GithubIssuePayload> {
    const reservedTag = task.tags.find((tag) =>
      GithubLabelsMapper.isReservedLabel(this.labelPrefix, tag),
    );
    if (reservedTag !== undefined) {
      return {
        ok: false,
        reason: `tag "${reservedTag}" collides with the reserved label prefix "${this.labelPrefix}"`,
      };
    }
    const { state, stateReason, statusLabel } = this.toIssueStatus(task.status);
    return {
      ok: true,
      value: {
        title: task.title,
        body: this.metadataService.buildIssueBody(
          task.description,
          TaskMetadataMapper.toMetadata(task),
        ),
        state,
        ...(stateReason === undefined ? {} : { stateReason }),
        labels: [
          this.labels.marker,
          ...(statusLabel === undefined ? [] : [statusLabel]),
          ...task.tags,
        ],
        assignees: task.assignees,
        milestone: milestoneNumber ?? null,
      },
    };
  }

  private toTaskStatus(issue: GithubIssue, labelNames: string[]): TaskStatus {
    if (issue.state === 'closed') {
      return issue.state_reason === 'not_planned' || issue.state_reason === 'duplicate'
        ? 'cancelled'
        : 'done';
    }
    if (labelNames.includes(this.labels.blocked)) {
      return 'blocked';
    }
    return labelNames.includes(this.labels.inProgress) ? 'in_progress' : 'todo';
  }

  private toIssueStatus(status: TaskStatus): GithubIssueStatus {
    switch (status) {
      case 'todo':
        return { state: 'open' };
      case 'in_progress':
        return { state: 'open', statusLabel: this.labels.inProgress };
      case 'blocked':
        return { state: 'open', statusLabel: this.labels.blocked };
      case 'done':
        return { state: 'closed', stateReason: 'completed' };
      case 'cancelled':
        return { state: 'closed', stateReason: 'not_planned' };
    }
  }

  private toLabelNames(labels: GithubIssue['labels']): string[] {
    return labels
      .map((label) => (typeof label === 'string' ? label : label.name))
      .filter((labelName): labelName is string => labelName !== undefined && labelName !== '');
  }
}
