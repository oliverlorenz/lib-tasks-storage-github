import type { Milestone } from '@oliverlorenz/lib-tasks';
import type { GithubMilestone } from '../github-client/index.js';

export const mockMilestone: Milestone = {
  id: '6f1c2b9e-0000-4000-8000-0000000000a1',
  title: 'Beta release',
  dueDate: new Date('2026-12-01T17:30:00.000Z'),
  status: 'open',
};

export const mockMilestoneWithEpic: Milestone = {
  ...mockMilestone,
  id: '6f1c2b9e-0000-4000-8000-0000000000a2',
  title: 'General availability',
  dueDate: new Date('2027-01-15T09:00:00.000Z'),
  epicId: '6f1c2b9e-0000-4000-8000-0000000000e1',
};

export function createMockGithubMilestone(overrides: Partial<GithubMilestone>): GithubMilestone {
  return {
    number: 1,
    title: 'Beta release',
    description: null,
    state: 'open',
    due_on: null,
    ...overrides,
  };
}
