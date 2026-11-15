import type {
  Task,
  TaskDependency,
  TaskDependencyType,
  TaskLink,
  TaskScheduleType,
} from '@oliverlorenz/lib-tasks';
import type { IssueMetadata } from '../issue-metadata/index.js';
import type { MappingResult } from './github-task.types.js';

export type TaskMetadataFields = Omit<
  Task,
  'title' | 'description' | 'status' | 'tags' | 'assignees'
>;

const NATIVE_TASK_FIELDS: ReadonlySet<string> = new Set<keyof Task>([
  'title',
  'description',
  'status',
  'tags',
  'assignees',
]);
const SCHEDULE_TYPES: readonly TaskScheduleType[] = ['fixed', 'flexible'];
const DEPENDENCY_TYPES: readonly TaskDependencyType[] = [
  'finish_to_start',
  'start_to_start',
  'finish_to_finish',
  'start_to_finish',
];

class InvalidMetadataField {
  constructor(public readonly reason: string) {}
}

export class TaskMetadataMapper {
  public static toMetadata(task: Task): IssueMetadata {
    return Object.fromEntries(Object.entries(task).filter(([key]) => !NATIVE_TASK_FIELDS.has(key)));
  }

  public static fromMetadata(metadata: IssueMetadata): MappingResult<TaskMetadataFields> {
    const reader = new MetadataReader(metadata);
    const fields = reader.read();
    return fields instanceof InvalidMetadataField
      ? { ok: false, reason: fields.reason }
      : { ok: true, value: fields };
  }
}

class MetadataReader {
  constructor(private readonly metadata: IssueMetadata) {}

  public read(): TaskMetadataFields | InvalidMetadataField {
    const fields = {
      id: this.requiredString('id'),
      priority: this.requiredNumber('priority'),
      important: this.requiredBoolean('important'),
      urgent: this.requiredBoolean('urgent'),
      postponeCount: this.requiredNumber('postponeCount'),
      parentId: this.optionalString('parentId'),
      dependencies: this.dependencies(),
      links: this.links(),
      epicId: this.optionalString('epicId'),
      milestoneId: this.optionalString('milestoneId'),
      scheduleType: this.scheduleType(),
      startDate: this.optionalDate('startDate'),
      deadline: this.optionalDate('deadline'),
      durationDays: this.optionalNumber('durationDays'),
      setupDurationInMinutes: this.optionalNumber('setupDurationInMinutes'),
      progress: this.requiredNumber('progress'),
      createdAt: this.requiredDate('createdAt'),
      updatedAt: this.requiredDate('updatedAt'),
      completedAt: this.optionalDate('completedAt'),
    };
    const invalid = Object.values(fields).find((value) => value instanceof InvalidMetadataField);
    if (invalid instanceof InvalidMetadataField) {
      return invalid;
    }
    return Object.fromEntries(
      Object.entries(fields).filter(([, value]) => value !== undefined),
    ) as TaskMetadataFields;
  }

  private requiredString(key: string): string | InvalidMetadataField {
    const value = this.metadata[key];
    return typeof value === 'string' ? value : this.invalid(key, 'a string');
  }

  private optionalString(key: string): string | undefined | InvalidMetadataField {
    return this.metadata[key] === undefined ? undefined : this.requiredString(key);
  }

  private requiredNumber(key: string): number | InvalidMetadataField {
    const value = this.metadata[key];
    return typeof value === 'number' && Number.isFinite(value)
      ? value
      : this.invalid(key, 'a finite number');
  }

  private optionalNumber(key: string): number | undefined | InvalidMetadataField {
    return this.metadata[key] === undefined ? undefined : this.requiredNumber(key);
  }

  private requiredBoolean(key: string): boolean | InvalidMetadataField {
    const value = this.metadata[key];
    return typeof value === 'boolean' ? value : this.invalid(key, 'a boolean');
  }

  private requiredDate(key: string): Date | InvalidMetadataField {
    const value = this.metadata[key];
    return value instanceof Date ? value : this.invalid(key, 'a date');
  }

  private optionalDate(key: string): Date | undefined | InvalidMetadataField {
    return this.metadata[key] === undefined ? undefined : this.requiredDate(key);
  }

  private scheduleType(): TaskScheduleType | InvalidMetadataField {
    const value = this.metadata.scheduleType;
    return (
      SCHEDULE_TYPES.find((scheduleType) => scheduleType === value) ??
      this.invalid('scheduleType', `one of ${SCHEDULE_TYPES.join(', ')}`)
    );
  }

  private dependencies(): TaskDependency[] | InvalidMetadataField {
    const value = this.metadata.dependencies;
    if (!Array.isArray(value)) {
      return this.invalid('dependencies', 'an array');
    }
    const dependencies = value.map((entry: unknown) => this.dependency(entry));
    return dependencies.every((dependency) => dependency !== undefined)
      ? dependencies
      : this.invalid(
          'dependencies',
          `an array of { taskId, type: ${DEPENDENCY_TYPES.join(' | ')}, lagDays? }`,
        );
  }

  private dependency(entry: unknown): TaskDependency | undefined {
    if (!this.isRecord(entry)) {
      return undefined;
    }
    const type = DEPENDENCY_TYPES.find((dependencyType) => dependencyType === entry.type);
    const lagDays = entry.lagDays;
    if (typeof entry.taskId !== 'string' || type === undefined) {
      return undefined;
    }
    if (lagDays !== undefined && typeof lagDays !== 'number') {
      return undefined;
    }
    return { taskId: entry.taskId, type, ...(lagDays === undefined ? {} : { lagDays }) };
  }

  private links(): TaskLink[] | InvalidMetadataField {
    const value = this.metadata.links;
    if (!Array.isArray(value)) {
      return this.invalid('links', 'an array');
    }
    const links = value.map((entry: unknown) => this.link(entry));
    return links.every((link) => link !== undefined)
      ? links
      : this.invalid('links', 'an array of { url, label? }');
  }

  private link(entry: unknown): TaskLink | undefined {
    if (!this.isRecord(entry) || typeof entry.url !== 'string') {
      return undefined;
    }
    const label = entry.label;
    if (label !== undefined && typeof label !== 'string') {
      return undefined;
    }
    return { url: entry.url, ...(label === undefined ? {} : { label }) };
  }

  private isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
  }

  private invalid(key: string, expectation: string): InvalidMetadataField {
    return new InvalidMetadataField(`metadata field "${key}" must be ${expectation}`);
  }
}
