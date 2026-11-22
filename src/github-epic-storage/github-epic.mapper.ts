import type { Epic } from '@oliverlorenz/lib-tasks';
import type { GithubIssue, GithubIssuePayload } from '../github-client/index.js';
import { GithubLabelsMapper } from '../github-labels/index.js';
import type { GithubLabelNames } from '../github-labels/index.js';
import { IssueMetadataService } from '../issue-metadata/index.js';
import type { IssueMetadata } from '../issue-metadata/index.js';
import type { EpicMappingResult } from './github-epic.types.js';

export class GithubEpicMapper {
  public static createInstance(
    labelPrefix: string,
    metadataService: IssueMetadataService = IssueMetadataService.createInstance(),
  ): GithubEpicMapper {
    return new GithubEpicMapper(labelPrefix, metadataService);
  }

  constructor(
    private readonly labelPrefix: string,
    private readonly metadataService: IssueMetadataService,
  ) {
    this.labels = GithubLabelsMapper.fromLabelPrefix(labelPrefix);
  }

  private readonly labels: GithubLabelNames;

  public fromIssue(issue: GithubIssue): Epic | undefined {
    const result = this.mapIssue(issue);
    return result.ok ? result.value : undefined;
  }

  public fromIssueOrFail(issue: GithubIssue): Epic {
    const result = this.mapIssue(issue);
    if (!result.ok) {
      throw new Error(`Failed to map issue #${issue.number} to an epic: ${result.reason}`);
    }
    return result.value;
  }

  public toIssuePayload(epic: Epic, existingIssue?: GithubIssue): GithubIssuePayload {
    return {
      title: epic.title,
      body: this.metadataService.buildIssueBody(epic.description, this.toMetadata(epic)),
      state: epic.status,
      ...(epic.status === 'closed' ? { stateReason: 'completed' as const } : {}),
      labels: [
        this.labels.marker,
        this.labels.epic,
        ...this.toUnmanagedLabelNames(existingIssue?.labels ?? []),
      ],
      assignees: (existingIssue?.assignees ?? []).map((assignee) => assignee.login),
      milestone: null,
    };
  }

  private mapIssue(issue: GithubIssue): EpicMappingResult<Epic> {
    const { description, metadata } = this.metadataService.parseIssueBody(issue.body);
    if (metadata === undefined) {
      return { ok: false, reason: 'issue body contains no valid metadata block' };
    }
    const { id, color, startDate, targetDate } = metadata;
    if (typeof id !== 'string') {
      return { ok: false, reason: 'metadata field "id" must be a string' };
    }
    if (color !== undefined && typeof color !== 'string') {
      return { ok: false, reason: 'metadata field "color" must be a string' };
    }
    if (startDate !== undefined && !(startDate instanceof Date)) {
      return { ok: false, reason: 'metadata field "startDate" must be a date' };
    }
    if (targetDate !== undefined && !(targetDate instanceof Date)) {
      return { ok: false, reason: 'metadata field "targetDate" must be a date' };
    }
    return {
      ok: true,
      value: {
        id,
        title: issue.title,
        ...(description === undefined ? {} : { description }),
        ...(color === undefined ? {} : { color }),
        ...(startDate === undefined ? {} : { startDate }),
        ...(targetDate === undefined ? {} : { targetDate }),
        status: issue.state === 'closed' ? 'closed' : 'open',
      },
    };
  }

  private toMetadata(epic: Epic): IssueMetadata {
    return {
      id: epic.id,
      ...(epic.color === undefined ? {} : { color: epic.color }),
      ...(epic.startDate === undefined ? {} : { startDate: epic.startDate }),
      ...(epic.targetDate === undefined ? {} : { targetDate: epic.targetDate }),
    };
  }

  private toUnmanagedLabelNames(labels: GithubIssue['labels']): string[] {
    return labels
      .map((label) => (typeof label === 'string' ? label : label.name))
      .filter(
        (labelName): labelName is string =>
          labelName !== undefined &&
          labelName !== '' &&
          !GithubLabelsMapper.isReservedLabel(this.labelPrefix, labelName),
      );
  }
}
