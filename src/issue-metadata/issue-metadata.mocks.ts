import type { IssueMetadata } from './issue-metadata.types.js';

export const mockDescription = 'Wash the laundry.\n\n- [ ] whites\n- [ ] colors';

export const mockMetadata: IssueMetadata = {
  id: '6f1c2b9e-0000-4000-8000-000000000001',
  priority: 2,
  important: true,
  tags: ['chores'],
  dependencies: [{ taskId: 'task-0', type: 'finish_to_start', lagDays: 1 }],
  startDate: new Date('2026-11-20T08:00:00.000Z'),
  nested: { completedAt: new Date('2026-11-21T17:30:00.000Z') },
};
