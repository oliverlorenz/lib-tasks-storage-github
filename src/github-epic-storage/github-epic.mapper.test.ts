import { describe, expect, test } from 'vitest';
import type { GithubIssue } from '../github-client/index.js';
import { mockLabelPrefix } from '../github-task-storage/github-task.mocks.js';
import { GithubEpicMapper } from './github-epic.mapper.js';
import { mockMinimalEpic } from './github-epic.mocks.js';

const mapper = GithubEpicMapper.createInstance(mockLabelPrefix);

function createIssueWithBody(body: string | null): GithubIssue {
  return {
    id: 1009,
    number: 9,
    node_id: 'I_node_9',
    title: 'Epic',
    body,
    state: 'open',
    state_reason: null,
    labels: ['lib-tasks', { name: 'lib-tasks:epic' }, { name: '' }, {}],
    assignees: null,
  };
}

function bodyWithMetadata(json: string): string {
  return `<!-- lib-tasks:meta\n${json}\n-->`;
}

const invalidBodies: [scenario: string, body: string | null, reason: string][] = [
  ['no body', null, 'issue body contains no valid metadata block'],
  ['a non-string id', bodyWithMetadata('{"id":1}'), 'metadata field "id" must be a string'],
  [
    'a non-string color',
    bodyWithMetadata('{"id":"e-1","color":3}'),
    'metadata field "color" must be a string',
  ],
  [
    'a non-date startDate',
    bodyWithMetadata('{"id":"e-1","startDate":"2027-03-01"}'),
    'metadata field "startDate" must be a date',
  ],
  [
    'a non-date targetDate',
    bodyWithMetadata('{"id":"e-1","targetDate":"2027-05-31"}'),
    'metadata field "targetDate" must be a date',
  ],
];

describe('GithubEpicMapper', () => {
  describe('toIssuePayload', () => {
    test('stores only the id for a minimal epic in the metadata block', () => {
      const payload = mapper.toIssuePayload(mockMinimalEpic);

      expect(payload).toEqual({
        title: 'Move to the new flat',
        body: bodyWithMetadata('{"id":"6f1c2b9e-0000-4000-8000-0000000000e1"}'),
        state: 'open',
        labels: ['lib-tasks', 'lib-tasks:epic'],
        assignees: [],
        milestone: null,
      });
    });

    test('keeps only unmanaged labels of the existing issue', () => {
      const payload = mapper.toIssuePayload(mockMinimalEpic, createIssueWithBody(null));

      expect(payload.labels).toEqual(['lib-tasks', 'lib-tasks:epic']);
    });
  });

  describe('fromIssue', () => {
    test('maps an issue without assignees', () => {
      const epic = mapper.fromIssue(createIssueWithBody(bodyWithMetadata('{"id":"e-1"}')));

      expect(epic).toEqual({ id: 'e-1', title: 'Epic', status: 'open' });
    });

    test.each(invalidBodies)('returns undefined for %s', (_scenario, body) => {
      const epic = mapper.fromIssue(createIssueWithBody(body));

      expect(epic).toBeUndefined();
    });
  });

  describe('fromIssueOrFail', () => {
    test.each(invalidBodies)('throws for %s', (_scenario, body, reason) => {
      expect(() => mapper.fromIssueOrFail(createIssueWithBody(body))).toThrow(
        `Failed to map issue #9 to an epic: ${reason}`,
      );
    });
  });
});
