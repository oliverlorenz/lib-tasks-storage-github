import type { Octokit } from '@octokit/rest';
import type { Milestone, MilestoneId, MilestoneStorage } from '@oliverlorenz/lib-tasks';
import { OctokitGithubClient } from '../github-client/index.js';
import type { GithubClient, GithubMilestone } from '../github-client/index.js';
import { GithubStorageConfigService } from '../github-storage-config/index.js';
import type { GithubStorageConfig } from '../github-storage-config/index.js';
import { GithubMilestoneMapper } from './github-milestone.mapper.js';

type ManagedGithubMilestone = {
  githubMilestone: GithubMilestone;
  milestone: Milestone;
};

export class GithubMilestoneStorage implements MilestoneStorage {
  public static createInstance(
    octokit: Octokit,
    config: GithubStorageConfig,
  ): GithubMilestoneStorage {
    const { owner, repo } = GithubStorageConfigService.resolveConfigOrFail(config);
    return new GithubMilestoneStorage(
      OctokitGithubClient.createInstance(octokit, { owner, repo }),
      GithubMilestoneMapper.createInstance(),
    );
  }

  constructor(
    private readonly client: GithubClient,
    private readonly mapper: GithubMilestoneMapper,
  ) {}

  public async create(milestone: Milestone): Promise<Milestone> {
    const githubMilestone = await this.client.createMilestone(
      this.mapper.toMilestonePayload(milestone),
    );
    return this.mapper.fromGithubMilestoneOrFail(githubMilestone);
  }

  public async findById(id: MilestoneId): Promise<Milestone | undefined> {
    const managed = await this.findManagedMilestone(id);
    return managed?.milestone;
  }

  public async update(id: MilestoneId, patch: Partial<Milestone>): Promise<Milestone | undefined> {
    const managed = await this.findManagedMilestone(id);
    if (managed === undefined) {
      return undefined;
    }
    const updated: Milestone = { ...managed.milestone, ...patch };
    const githubMilestone = await this.client.updateMilestone(
      managed.githubMilestone.number,
      this.mapper.toMilestonePayload(updated),
    );
    return this.mapper.fromGithubMilestoneOrFail(githubMilestone);
  }

  public async delete(id: MilestoneId): Promise<boolean> {
    const managed = await this.findManagedMilestone(id);
    if (managed === undefined) {
      return false;
    }
    await this.client.deleteMilestone(managed.githubMilestone.number);
    return true;
  }

  public async list(): Promise<Milestone[]> {
    const managedMilestones = await this.listManagedMilestones();
    return managedMilestones.map((managed) => managed.milestone);
  }

  private async findManagedMilestone(id: MilestoneId): Promise<ManagedGithubMilestone | undefined> {
    const managedMilestones = await this.listManagedMilestones();
    return managedMilestones.find((managed) => managed.milestone.id === id);
  }

  private async listManagedMilestones(): Promise<ManagedGithubMilestone[]> {
    const githubMilestones = await this.client.listMilestones();
    return githubMilestones.flatMap((githubMilestone) => {
      const milestone = this.mapper.fromGithubMilestone(githubMilestone);
      return milestone === undefined ? [] : [{ githubMilestone, milestone }];
    });
  }
}
