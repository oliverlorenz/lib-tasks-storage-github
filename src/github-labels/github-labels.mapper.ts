import type { GithubLabelNames } from './github-labels.types.js';

export class GithubLabelsMapper {
  public static fromLabelPrefix(labelPrefix: string): GithubLabelNames {
    return {
      marker: labelPrefix,
      epic: `${labelPrefix}:epic`,
      inProgress: `${labelPrefix}:in-progress`,
      blocked: `${labelPrefix}:blocked`,
    };
  }

  public static isReservedLabel(labelPrefix: string, labelName: string): boolean {
    return labelName === labelPrefix || labelName.startsWith(`${labelPrefix}:`);
  }
}
