import type { Task } from '@oliverlorenz/lib-tasks';
import type { GithubIssue, GithubIssuePayload } from '../github-client/index.js';

export const mockLabelPrefix = 'lib-tasks';

export const mockMinimalTask: Task = {
  id: '6f1c2b9e-0000-4000-8000-000000000001',
  title: 'Wash laundry',
  status: 'todo',
  priority: 1,
  important: false,
  urgent: false,
  postponeCount: 0,
  tags: [],
  assignees: [],
  dependencies: [],
  links: [],
  scheduleType: 'flexible',
  progress: 0,
  createdAt: new Date('2026-11-01T08:00:00.000Z'),
  updatedAt: new Date('2026-11-01T08:00:00.000Z'),
};

export const mockFullTask: Task = {
  ...mockMinimalTask,
  id: '6f1c2b9e-0000-4000-8000-000000000002',
  title: 'Hang up laundry',
  description: 'Use the **drying rack** --> not the dryer.',
  status: 'in_progress',
  priority: 2,
  important: true,
  urgent: true,
  postponeCount: 3,
  tags: ['chores', 'home'],
  assignees: ['octocat'],
  parentId: '6f1c2b9e-0000-4000-8000-000000000000',
  dependencies: [
    { taskId: '6f1c2b9e-0000-4000-8000-000000000001', type: 'finish_to_start', lagDays: 1 },
    { taskId: '6f1c2b9e-0000-4000-8000-000000000003', type: 'start_to_start' },
  ],
  links: [
    { url: 'https://example.com/manual', label: '2026-11-20' },
    { url: 'https://example.com' },
  ],
  epicId: 'epic-1',
  milestoneId: 'milestone-1',
  scheduleType: 'fixed',
  startDate: new Date('2026-11-20T08:00:00.000Z'),
  deadline: new Date('2026-11-21T18:00:00.000Z'),
  durationDays: 2,
  setupDurationInMinutes: 15,
  progress: 40,
  updatedAt: new Date('2026-11-02T09:30:00.000Z'),
  completedAt: new Date('2026-11-21T17:00:00.000Z'),
};

export function createMockIssueFromPayload(payload: GithubIssuePayload, number = 42): GithubIssue {
  return {
    id: 1000 + number,
    number,
    node_id: `I_node_${number}`,
    title: payload.title,
    body: payload.body,
    state: payload.state,
    state_reason: payload.stateReason ?? null,
    labels: payload.labels.map((name) => ({ name })),
    assignees: payload.assignees.map(
      (login) => ({ login }) as NonNullable<GithubIssue['assignees']>[number],
    ),
  };
}

export function createMockMilestoneDescription(milestoneId: string): string {
  return `Beta release\n\n<!-- lib-tasks:meta\n{"id":"${milestoneId}"}\n-->`;
}
