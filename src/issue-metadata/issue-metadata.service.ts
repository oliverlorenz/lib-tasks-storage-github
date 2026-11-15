import type { IssueMetadata, ParsedIssueBody } from './issue-metadata.types.js';

const METADATA_BLOCK_MARKER = 'lib-tasks:meta';

const METADATA_BLOCK_PATTERN = new RegExp(
  String.raw`(?:\r?\n)*<!-- ${METADATA_BLOCK_MARKER}\r?\n([\s\S]*?)\r?\n-->\s*$`,
);
const DATE_TAG = '$date';
const ESCAPED_DOUBLE_DASH = '-\\u002d';

export class IssueMetadataService {
  public static createInstance(): IssueMetadataService {
    return new IssueMetadataService();
  }

  public buildIssueBody(description: string | undefined, metadata: IssueMetadata): string {
    const block = `<!-- ${METADATA_BLOCK_MARKER}\n${this.serializeMetadata(metadata)}\n-->`;
    const visibleDescription = description?.trimEnd() ?? '';
    return visibleDescription === '' ? block : `${visibleDescription}\n\n${block}`;
  }

  public parseIssueBody(body: string | null | undefined): ParsedIssueBody {
    const fullBody = body ?? '';
    const match = METADATA_BLOCK_PATTERN.exec(fullBody);
    const metadata = match === null ? undefined : this.deserializeMetadata(match[1]);
    const visibleDescription =
      match === null || metadata === undefined ? fullBody : fullBody.slice(0, match.index);
    const description = visibleDescription.trimEnd();
    return {
      ...(description === '' ? {} : { description }),
      ...(metadata === undefined ? {} : { metadata }),
    };
  }

  public extractMetadata(body: string | null | undefined): IssueMetadata | undefined {
    return this.parseIssueBody(body).metadata;
  }

  public extractMetadataOrFail(body: string | null | undefined): IssueMetadata {
    const metadata = this.extractMetadata(body);
    if (metadata === undefined) {
      throw new Error(
        `Failed to extract metadata: issue body contains no valid "${METADATA_BLOCK_MARKER}" block`,
      );
    }
    return metadata;
  }

  private serializeMetadata(metadata: IssueMetadata): string {
    const json = JSON.stringify(metadata, function (this: unknown, key: string, value: unknown) {
      const original = (this as Record<string, unknown>)[key];
      return original instanceof Date ? { [DATE_TAG]: original.toISOString() } : value;
    });
    return json.replaceAll('--', ESCAPED_DOUBLE_DASH);
  }

  private deserializeMetadata(json: string): IssueMetadata | undefined {
    try {
      const parsed: unknown = JSON.parse(json, (_key: string, value: unknown) =>
        this.reviveDate(value),
      );
      return this.isMetadataObject(parsed) ? parsed : undefined;
    } catch {
      return undefined;
    }
  }

  private reviveDate(value: unknown): unknown {
    if (!this.isMetadataObject(value)) {
      return value;
    }
    const keys = Object.keys(value);
    const isoString = value[DATE_TAG];
    if (keys.length !== 1 || typeof isoString !== 'string') {
      return value;
    }
    const date = new Date(isoString);
    return Number.isNaN(date.getTime()) ? value : date;
  }

  private isMetadataObject(value: unknown): value is IssueMetadata {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
  }
}
