export type IssueMetadata = Record<string, unknown>;

export type ParsedIssueBody = {
  description?: string;
  metadata?: IssueMetadata;
};
