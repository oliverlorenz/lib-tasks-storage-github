import type { Epic } from '@oliverlorenz/lib-tasks';

export const mockMinimalEpic: Epic = {
  id: '6f1c2b9e-0000-4000-8000-0000000000e1',
  title: 'Move to the new flat',
  status: 'open',
};

export const mockFullEpic: Epic = {
  id: '6f1c2b9e-0000-4000-8000-0000000000e2',
  title: 'Garden makeover',
  description: 'Everything **outside** --> including the shed.',
  color: '#2e7d32',
  startDate: new Date('2027-03-01T08:00:00.000Z'),
  targetDate: new Date('2027-05-31T18:00:00.000Z'),
  status: 'open',
};
