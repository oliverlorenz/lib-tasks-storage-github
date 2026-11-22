import type { Octokit } from '@octokit/rest';
import type { Epic, EpicId, EpicStorage } from '@oliverlorenz/lib-tasks';
import { OctokitGithubClient } from '../github-client/index.js';
import type { GithubClient, GithubIssue } from '../github-client/index.js';
import { GithubLabelsMapper } from '../github-labels/index.js';
import type { GithubLabelNames } from '../github-labels/index.js';
import { GithubStorageConfigService } from '../github-storage-config/index.js';
import type { GithubStorageConfig } from '../github-storage-config/index.js';
import { GithubEpicMapper } from './github-epic.mapper.js';

type ManagedEpicIssue = {
  issue: GithubIssue;
  epic: Epic;
};

export class GithubEpicStorage implements EpicStorage {
  public static createInstance(octokit: Octokit, config: GithubStorageConfig): GithubEpicStorage {
    const { owner, repo, labelPrefix } = GithubStorageConfigService.resolveConfigOrFail(config);
    return new GithubEpicStorage(
      OctokitGithubClient.createInstance(octokit, { owner, repo }),
      GithubEpicMapper.createInstance(labelPrefix),
      GithubLabelsMapper.fromLabelPrefix(labelPrefix),
    );
  }

  constructor(
    private readonly client: GithubClient,
    private readonly mapper: GithubEpicMapper,
    private readonly labels: GithubLabelNames,
  ) {}

  public async create(epic: Epic): Promise<Epic> {
    const issue = await this.client.createIssue(this.mapper.toIssuePayload(epic));
    return this.mapper.fromIssueOrFail(issue);
  }

  public async findById(id: EpicId): Promise<Epic | undefined> {
    const managed = await this.findManagedIssue(id);
    return managed?.epic;
  }

  public async update(id: EpicId, patch: Partial<Epic>): Promise<Epic | undefined> {
    const managed = await this.findManagedIssue(id);
    if (managed === undefined) {
      return undefined;
    }
    const updated: Epic = { ...managed.epic, ...patch };
    const issue = await this.client.updateIssue(
      managed.issue.number,
      this.mapper.toIssuePayload(updated, managed.issue),
    );
    return this.mapper.fromIssueOrFail(issue);
  }

  public async delete(id: EpicId): Promise<boolean> {
    const managed = await this.findManagedIssue(id);
    if (managed === undefined) {
      return false;
    }
    await this.client.deleteIssue(managed.issue.node_id);
    return true;
  }

  public async list(): Promise<Epic[]> {
    const managedIssues = await this.listManagedIssues();
    return managedIssues.map((managed) => managed.epic);
  }

  private async findManagedIssue(id: EpicId): Promise<ManagedEpicIssue | undefined> {
    const managedIssues = await this.listManagedIssues();
    return managedIssues.find((managed) => managed.epic.id === id);
  }

  private async listManagedIssues(): Promise<ManagedEpicIssue[]> {
    const issues = await this.client.listIssues({
      labels: [this.labels.marker, this.labels.epic],
      state: 'all',
    });
    return issues.flatMap((issue) => {
      const epic = this.mapper.fromIssue(issue);
      return epic === undefined ? [] : [{ issue, epic }];
    });
  }
}
