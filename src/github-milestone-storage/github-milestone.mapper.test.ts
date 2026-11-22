import { describe, expect, test } from 'vitest';
import { GithubMilestoneMapper } from './github-milestone.mapper.js';
import { createMockGithubMilestone, mockMilestone } from './github-milestone.mocks.js';

const mapper = GithubMilestoneMapper.createInstance();

function descriptionWithMetadata(json: string): string {
  return `<!-- lib-tasks:meta\n${json}\n-->`;
}

const invalidDescriptions: [scenario: string, description: string, reason: string][] = [
  ['no metadata block', 'Hand-written', 'description contains no valid metadata block'],
  ['a non-string id', descriptionWithMetadata('{"id":1}'), 'metadata field "id" must be a string'],
  [
    'a non-string epicId',
    descriptionWithMetadata('{"id":"m-1","epicId":2}'),
    'metadata field "epicId" must be a string',
  ],
  [
    'a non-date dueDate',
    descriptionWithMetadata('{"id":"m-1","dueDate":"tomorrow"}'),
    'metadata field "dueDate" must be a date',
  ],
  [
    'no due date at all',
    descriptionWithMetadata('{"id":"m-1"}'),
    'milestone has neither a due date nor a stored "dueDate"',
  ],
];

describe('GithubMilestoneMapper', () => {
  describe('toMilestonePayload', () => {
    test('stores id, due date and status in the metadata block', () => {
      const payload = mapper.toMilestonePayload(mockMilestone);

      expect(payload.description).toBe(
        descriptionWithMetadata(
          '{"id":"6f1c2b9e-0000-4000-8000-0000000000a1","dueDate":{"$date":"2026-12-01T17:30:00.000Z"},"status":"open"}',
        ),
      );
    });

    test('sends the UTC day of the due date at noon', () => {
      const payload = mapper.toMilestonePayload({
        ...mockMilestone,
        dueDate: new Date('2026-12-01T23:59:00.000Z'),
      });

      expect(payload.dueOn).toBe('2026-12-01T12:00:00.000Z');
    });

    test.each([
      ['open', 'open'],
      ['reached', 'closed'],
      ['missed', 'closed'],
    ] as const)('maps status %s to state %s', (status, state) => {
      const payload = mapper.toMilestonePayload({ ...mockMilestone, status });

      expect(payload.state).toBe(state);
    });
  });

  describe('fromGithubMilestone', () => {
    test('treats a closed milestone without stored status as reached', () => {
      const milestone = mapper.fromGithubMilestone(
        createMockGithubMilestone({
          state: 'closed',
          due_on: '2026-12-01T08:00:00Z',
          description: descriptionWithMetadata('{"id":"m-1"}'),
        }),
      );

      expect(milestone).toEqual({
        id: 'm-1',
        title: 'Beta release',
        dueDate: new Date('2026-12-01T08:00:00Z'),
        status: 'reached',
      });
    });

    test('treats an open milestone as open even if missed is stored', () => {
      const milestone = mapper.fromGithubMilestone(
        createMockGithubMilestone({
          state: 'open',
          due_on: '2026-12-01T08:00:00Z',
          description: descriptionWithMetadata('{"id":"m-1","status":"missed"}'),
        }),
      );

      expect(milestone?.status).toBe('open');
    });

    test('falls back to the stored due date when the GitHub due date was removed', () => {
      const milestone = mapper.fromGithubMilestone(
        createMockGithubMilestone({
          description: descriptionWithMetadata(
            '{"id":"m-1","dueDate":{"$date":"2026-12-01T17:30:00.000Z"}}',
          ),
        }),
      );

      expect(milestone?.dueDate).toEqual(new Date('2026-12-01T17:30:00.000Z'));
    });

    test.each(invalidDescriptions)('returns undefined for %s', (_scenario, description) => {
      const milestone = mapper.fromGithubMilestone(createMockGithubMilestone({ description }));

      expect(milestone).toBeUndefined();
    });

    test.each(invalidDescriptions)(
      'fromGithubMilestoneOrFail throws for %s',
      (_scenario, description, reason) => {
        expect(() =>
          mapper.fromGithubMilestoneOrFail(createMockGithubMilestone({ number: 9, description })),
        ).toThrow(`Failed to map GitHub milestone #9 to a milestone: ${reason}`);
      },
    );
  });
});
