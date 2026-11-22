import type { Milestone, MilestoneStatus } from '@oliverlorenz/lib-tasks';
import type {
  GithubMilestone,
  GithubMilestonePayload,
  GithubMilestoneState,
} from '../github-client/index.js';
import { IssueMetadataService } from '../issue-metadata/index.js';
import type { IssueMetadata } from '../issue-metadata/index.js';
import type { MilestoneMappingResult } from './github-milestone.types.js';

const GITHUB_DUE_ON_TIME_OF_DAY = 'T12:00:00.000Z';

export class GithubMilestoneMapper {
  public static createInstance(
    metadataService: IssueMetadataService = IssueMetadataService.createInstance(),
  ): GithubMilestoneMapper {
    return new GithubMilestoneMapper(metadataService);
  }

  constructor(private readonly metadataService: IssueMetadataService) {}

  public fromGithubMilestone(githubMilestone: GithubMilestone): Milestone | undefined {
    const result = this.mapGithubMilestone(githubMilestone);
    return result.ok ? result.value : undefined;
  }

  public fromGithubMilestoneOrFail(githubMilestone: GithubMilestone): Milestone {
    const result = this.mapGithubMilestone(githubMilestone);
    if (!result.ok) {
      throw new Error(
        `Failed to map GitHub milestone #${githubMilestone.number} to a milestone: ${result.reason}`,
      );
    }
    return result.value;
  }

  public toMilestonePayload(milestone: Milestone): GithubMilestonePayload {
    return {
      title: milestone.title,
      description: this.metadataService.buildIssueBody(undefined, this.toMetadata(milestone)),
      state: this.toGithubMilestoneState(milestone.status),
      dueOn: this.toGithubDueOn(milestone.dueDate),
    };
  }

  private mapGithubMilestone(githubMilestone: GithubMilestone): MilestoneMappingResult<Milestone> {
    const metadata = this.metadataService.extractMetadata(githubMilestone.description);
    if (metadata === undefined) {
      return { ok: false, reason: 'description contains no valid metadata block' };
    }
    const { id, epicId, dueDate: storedDueDate } = metadata;
    if (typeof id !== 'string') {
      return { ok: false, reason: 'metadata field "id" must be a string' };
    }
    if (epicId !== undefined && typeof epicId !== 'string') {
      return { ok: false, reason: 'metadata field "epicId" must be a string' };
    }
    if (storedDueDate !== undefined && !(storedDueDate instanceof Date)) {
      return { ok: false, reason: 'metadata field "dueDate" must be a date' };
    }
    const dueDate = this.resolveDueDate(githubMilestone.due_on, storedDueDate);
    if (dueDate === undefined) {
      return { ok: false, reason: 'milestone has neither a due date nor a stored "dueDate"' };
    }
    return {
      ok: true,
      value: {
        id,
        title: githubMilestone.title,
        dueDate,
        ...(epicId === undefined ? {} : { epicId }),
        status: this.toMilestoneStatus(githubMilestone.state, metadata),
      },
    };
  }

  private toMetadata(milestone: Milestone): IssueMetadata {
    return {
      id: milestone.id,
      ...(milestone.epicId === undefined ? {} : { epicId: milestone.epicId }),
      dueDate: milestone.dueDate,
      status: milestone.status,
    };
  }

  private toMilestoneStatus(
    state: GithubMilestone['state'],
    metadata: IssueMetadata,
  ): MilestoneStatus {
    if (state === 'open') {
      return 'open';
    }
    return metadata.status === 'missed' ? 'missed' : 'reached';
  }

  private toGithubMilestoneState(status: MilestoneStatus): GithubMilestoneState {
    return status === 'open' ? 'open' : 'closed';
  }

  private toGithubDueOn(dueDate: Date): string {
    return `${this.toUtcDay(dueDate)}${GITHUB_DUE_ON_TIME_OF_DAY}`;
  }

  private resolveDueDate(dueOn: string | null, storedDueDate: Date | undefined): Date | undefined {
    if (dueOn === null) {
      return storedDueDate;
    }
    const githubDueDate = new Date(dueOn);
    return storedDueDate !== undefined &&
      this.toUtcDay(storedDueDate) === this.toUtcDay(githubDueDate)
      ? storedDueDate
      : githubDueDate;
  }

  private toUtcDay(date: Date): string {
    return date.toISOString().slice(0, 10);
  }
}
