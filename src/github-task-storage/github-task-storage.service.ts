import type { Octokit } from '@octokit/rest';
import type { Task, TaskId, TaskQuery, TaskStatus, TaskStorage } from '@oliverlorenz/lib-tasks';
import { OctokitGithubClient } from '../github-client/index.js';
import type { GithubClient, GithubIssue, GithubIssueListFilter } from '../github-client/index.js';
import { GithubLabelsMapper } from '../github-labels/index.js';
import type { GithubLabelNames } from '../github-labels/index.js';
import { GithubStorageConfigService } from '../github-storage-config/index.js';
import type { GithubStorageConfig } from '../github-storage-config/index.js';
import { IssueMetadataService } from '../issue-metadata/index.js';
import { GithubTaskRelationsService } from './github-task-relations.service.js';
import { GithubTaskMapper } from './github-task.mapper.js';
import type { ManagedTaskIssue } from './github-task.types.js';

const OPEN_STATUSES: readonly TaskStatus[] = ['todo', 'in_progress', 'blocked'];
const CLOSED_STATUSES: readonly TaskStatus[] = ['done', 'cancelled'];

export class GithubTaskStorage implements TaskStorage {
  public static createInstance(octokit: Octokit, config: GithubStorageConfig): GithubTaskStorage {
    const { owner, repo, labelPrefix } = GithubStorageConfigService.resolveConfigOrFail(config);
    const metadataService = IssueMetadataService.createInstance();
    const client = OctokitGithubClient.createInstance(octokit, { owner, repo });
    return new GithubTaskStorage(
      client,
      GithubTaskMapper.createInstance(labelPrefix, metadataService),
      GithubLabelsMapper.fromLabelPrefix(labelPrefix),
      metadataService,
      GithubTaskRelationsService.createInstance(client),
    );
  }

  constructor(
    private readonly client: GithubClient,
    private readonly mapper: GithubTaskMapper,
    private readonly labels: GithubLabelNames,
    private readonly metadataService: IssueMetadataService,
    private readonly relations: GithubTaskRelationsService,
  ) {}

  public async create(task: Task): Promise<Task> {
    const milestoneNumber = await this.findMilestoneNumberOrFail(task.milestoneId);
    const payload = this.mapper.toIssuePayloadOrFail(task, milestoneNumber);
    const issue = await this.client.createIssue(payload);
    const created = this.mapper.fromIssueOrFail(issue);
    if (this.relations.hasRelationChanges(undefined, created)) {
      await this.relations.mirrorRelations({
        issue,
        current: created,
        managedIssues: await this.listAllManagedIssues(),
      });
    }
    return created;
  }

  public async findById(id: TaskId): Promise<Task | undefined> {
    const managed = await this.findManagedIssue(id);
    return managed?.task;
  }

  public async update(id: TaskId, patch: Partial<Task>): Promise<Task | undefined> {
    const managedIssues = await this.listAllManagedIssues();
    const managed = managedIssues.find((candidate) => candidate.task.id === id);
    if (managed === undefined) {
      return undefined;
    }
    const updated: Task = { ...managed.task, ...patch };
    const milestoneNumber = await this.findMilestoneNumberOrFail(updated.milestoneId);
    const payload = this.mapper.toIssuePayloadOrFail(updated, milestoneNumber);
    const issue = await this.client.updateIssue(managed.issue.number, payload);
    const result = this.mapper.fromIssueOrFail(issue);
    await this.relations.mirrorRelations({
      issue,
      previous: managed.task,
      current: result,
      managedIssues,
    });
    return result;
  }

  public async delete(id: TaskId): Promise<boolean> {
    const managed = await this.findManagedIssue(id);
    if (managed === undefined) {
      return false;
    }
    await this.client.deleteIssue(managed.issue.node_id);
    return true;
  }

  public async list(query?: TaskQuery): Promise<Task[]> {
    const managedIssues = await this.listManagedIssues(this.toListFilter(query));
    return managedIssues
      .map((managed) => managed.task)
      .filter((task) => this.matchesQuery(task, query));
  }

  private async findManagedIssue(id: TaskId): Promise<ManagedTaskIssue | undefined> {
    const managedIssues = await this.listAllManagedIssues();
    return managedIssues.find((managed) => managed.task.id === id);
  }

  private async listAllManagedIssues(): Promise<ManagedTaskIssue[]> {
    return this.listManagedIssues({ labels: [this.labels.marker], state: 'all' });
  }

  private async listManagedIssues(filter: GithubIssueListFilter): Promise<ManagedTaskIssue[]> {
    const issues = await this.client.listIssues(filter);
    return issues.flatMap((issue) => {
      if (this.hasLabel(issue, this.labels.epic)) {
        return [];
      }
      const task = this.mapper.fromIssue(issue);
      return task === undefined ? [] : [{ issue, task }];
    });
  }

  private async findMilestoneNumber(milestoneId: string): Promise<number | undefined> {
    const milestones = await this.client.listMilestones();
    const milestone = milestones.find(
      (candidate) =>
        this.metadataService.extractMetadata(candidate.description)?.id === milestoneId,
    );
    return milestone?.number;
  }

  private async findMilestoneNumberOrFail(
    milestoneId: string | undefined,
  ): Promise<number | undefined> {
    if (milestoneId === undefined) {
      return undefined;
    }
    const milestoneNumber = await this.findMilestoneNumber(milestoneId);
    if (milestoneNumber === undefined) {
      throw new Error(
        `Failed to resolve milestone "${milestoneId}": no GitHub milestone with this id exists in the repository`,
      );
    }
    return milestoneNumber;
  }

  private toListFilter(query: TaskQuery | undefined): GithubIssueListFilter {
    const tag = query?.tag;
    const labels =
      tag === undefined || tag.includes(',') ? [this.labels.marker] : [this.labels.marker, tag];
    return { labels, state: this.toIssueState(query?.status) };
  }

  private toIssueState(statuses: TaskStatus[] | undefined): GithubIssueListFilter['state'] {
    if (statuses === undefined) {
      return 'all';
    }
    if (statuses.every((status) => OPEN_STATUSES.includes(status))) {
      return 'open';
    }
    return statuses.every((status) => CLOSED_STATUSES.includes(status)) ? 'closed' : 'all';
  }

  private matchesQuery(task: Task, query: TaskQuery | undefined): boolean {
    if (query === undefined) {
      return true;
    }
    const { status, assignee, tag, parentId, dependsOnTaskId, epicId, milestoneId } = query;
    return (
      (status === undefined || status.includes(task.status)) &&
      (assignee === undefined || task.assignees.includes(assignee)) &&
      (tag === undefined || task.tags.includes(tag)) &&
      (parentId === undefined || task.parentId === parentId) &&
      (dependsOnTaskId === undefined ||
        task.dependencies.some((dependency) => dependency.taskId === dependsOnTaskId)) &&
      (epicId === undefined || task.epicId === epicId) &&
      (milestoneId === undefined || task.milestoneId === milestoneId)
    );
  }

  private hasLabel(issue: GithubIssue, labelName: string): boolean {
    return issue.labels.some(
      (label) => (typeof label === 'string' ? label : label.name) === labelName,
    );
  }
}
