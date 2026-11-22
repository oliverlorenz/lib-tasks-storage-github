# lib-tasks-storage-github

GitHub storage backend for [`@oliverlorenz/lib-tasks`](https://github.com/oliverlorenz/lib-tasks):
tasks are persisted as GitHub Issues, milestones as GitHub Milestones and epics as labelled issues.
See [docs/concept.md](docs/concept.md) for the full design.

> **Status:** `GithubTaskStorage`, `GithubMilestoneStorage` and `GithubEpicStorage` are available.

## Installation

```bash
npm install @oliverlorenz/lib-tasks-storage-github @oliverlorenz/lib-tasks @octokit/rest
```

`@oliverlorenz/lib-tasks` and `@octokit/rest` are peer dependencies — you create and configure the
`Octokit` instance yourself (authentication, retries, throttling, GitHub Enterprise base URL, ...).

## Usage

This package is ESM-only. Use `import`, not `require`.

### Tasks

`GithubTaskStorage` implements `TaskStorage` from `@oliverlorenz/lib-tasks`, so it plugs straight
into `TaskService`:

```typescript
import { Octokit } from '@octokit/rest';
import { TaskService } from '@oliverlorenz/lib-tasks';
import { GithubTaskStorage } from '@oliverlorenz/lib-tasks-storage-github';

const octokit = new Octokit({ auth: process.env.GITHUB_TOKEN });
const storage = GithubTaskStorage.createInstance(octokit, { owner: 'my-user', repo: 'my-tasks' });
const taskService = TaskService.createInstance(storage);

const task = await taskService.createTask({
  title: 'Wash laundry',
  status: 'todo',
  priority: 1,
  tags: ['chores'],
  assignees: ['my-user'],
  scheduleType: 'flexible',
});

await taskService.startTaskOrFail(task.id);
const openChores = await taskService.listTasks({ status: ['todo', 'in_progress'], tag: 'chores' });
```

Each task becomes one issue:

| Task | GitHub issue |
| --- | --- |
| `title`, `description` | title, body |
| `status` | `todo` → open · `in_progress` / `blocked` → open + label `lib-tasks:in-progress` / `lib-tasks:blocked` · `done` → closed as completed · `cancelled` → closed as not planned |
| `tags` | labels |
| `assignees` | assignees (GitHub logins) |
| `milestoneId` | native GitHub milestone (see below) |
| `parentId` | metadata block, mirrored as native sub-issue of the parent's issue (see below) |
| `dependencies` | metadata block; `finish_to_start` mirrored as native "blocked by" relation |
| all other fields (`id`, `priority`, dates, `dependencies`, ...) | hidden `<!-- lib-tasks:meta ... -->` block at the end of the body |

Every managed issue carries the marker label `lib-tasks`; issues without it, pull requests and epic
issues are ignored. Title, state, labels and assignees are read back from GitHub, so changes made
in the GitHub UI show up in the task.

`milestoneId` must reference a milestone stored with `GithubMilestoneStorage` (more precisely: a
GitHub milestone whose description contains a `lib-tasks:meta` block with that `id`); otherwise
`create`/`update` throw.

`delete` **permanently deletes** the issue (GraphQL `deleteIssue`).

#### Sub-issues and "blocked by"

`parentId` and `finish_to_start` dependencies are additionally mirrored as native GitHub
relations, so the hierarchy and blockers show up in the GitHub UI:

- `parentId` → the issue becomes a **sub-issue** of the parent task's issue (an existing parent is
  replaced).
- `dependencies` of type `finish_to_start` → the issue is **blocked by** the dependency's issue.
  Other dependency types are not mirrored.

The metadata block stays authoritative; the native relations are a write-only mirror:

- Relations are synced on `create` and `update` — only the difference between the previous and the
  new `parentId` / `dependencies` is sent to GitHub. Changing relations in the GitHub UI does not
  change the task, and the storage does not repair drift on unrelated updates.
- The referenced task must already exist when the referencing task is written; references to
  unknown tasks (or to the task itself) stay in the metadata block but are not mirrored.
- Removing a relation that no longer exists on GitHub is ignored.
- `create` lists the managed issues once more if the task has a `parentId` or `finish_to_start`
  dependencies, to resolve the referenced issues.

### Milestones

`GithubMilestoneStorage` implements `MilestoneStorage` and plugs into `MilestoneService`:

```typescript
import { Octokit } from '@octokit/rest';
import { MilestoneService } from '@oliverlorenz/lib-tasks';
import { GithubMilestoneStorage } from '@oliverlorenz/lib-tasks-storage-github';

const octokit = new Octokit({ auth: process.env.GITHUB_TOKEN });
const storage = GithubMilestoneStorage.createInstance(octokit, {
  owner: 'my-user',
  repo: 'my-tasks',
});
const milestoneService = MilestoneService.createInstance(storage);
```

Each milestone becomes one native GitHub milestone:

| Milestone | GitHub milestone |
| --- | --- |
| `title` | title |
| `dueDate` | due date (`due_on`) |
| `status` | `open` → open · `reached` / `missed` → closed |
| `id`, `epicId`, `status`, exact `dueDate` | hidden `<!-- lib-tasks:meta ... -->` block in the description |

- A closed milestone is `missed` only if the metadata block says so; a milestone closed in the
  GitHub UI reads back as `reached`, a reopened one as `open`.
- GitHub stores due dates per day only. The storage sends the UTC day of `dueDate` and keeps the
  exact timestamp in the metadata block. As long as the GitHub due date falls on the same UTC day,
  the exact `dueDate` is returned; if the due date is changed in the GitHub UI, the GitHub value wins.
- Title, state and due date are read back from GitHub, so UI changes show up in the milestone.
- `list` and `findById` page through all milestones of the repository (open and closed); milestones
  without a `lib-tasks:meta` block are ignored.
- GitHub requires milestone titles to be unique per repository — creating a second milestone with
  an existing title fails with a wrapped GitHub error.
- `delete` **permanently deletes** the GitHub milestone. Issues assigned to it stay, but lose their
  native milestone; their `milestoneId` remains in their metadata block.

### Epics

`GithubEpicStorage` implements `EpicStorage` and plugs into `EpicService`:

```typescript
import { Octokit } from '@octokit/rest';
import { EpicService } from '@oliverlorenz/lib-tasks';
import { GithubEpicStorage } from '@oliverlorenz/lib-tasks-storage-github';

const octokit = new Octokit({ auth: process.env.GITHUB_TOKEN });
const storage = GithubEpicStorage.createInstance(octokit, { owner: 'my-user', repo: 'my-tasks' });
const epicService = EpicService.createInstance(storage);
```

Each epic becomes one issue carrying the marker label `lib-tasks` **and** the label
`lib-tasks:epic`:

| Epic | GitHub issue |
| --- | --- |
| `title`, `description` | title, body |
| `status` | `open` → open · `closed` → closed as completed |
| `id`, `color`, `startDate`, `targetDate` | hidden `<!-- lib-tasks:meta ... -->` block at the end of the body |

- Only issues with both labels and a valid metadata block are epics; `GithubTaskStorage` ignores
  them, `GithubEpicStorage` ignores tasks.
- Title, body and state are read back from GitHub, so UI changes show up in the epic. Any closed
  issue is a `closed` epic.
- `update` keeps labels and assignees added in the GitHub UI (except reserved `lib-tasks:…`
  labels). Epic issues are never assigned to a GitHub milestone — the relation is modelled the
  other way round via `Milestone.epicId`.
- `delete` **permanently deletes** the issue (GraphQL `deleteIssue`, requires repository admin).

### Configuration

All storages share a `GithubStorageConfig`:

| Field | Required | Default | Description |
| --- | --- | --- | --- |
| `owner` | yes | — | GitHub user or organization owning the repository |
| `repo` | yes | — | Repository the tasks are stored in |
| `labelPrefix` | no | `lib-tasks` | Prefix for the marker and internal labels (not used by `GithubMilestoneStorage`) |

`GithubStorageConfigService.resolveConfigOrFail(config)` applies the defaults, trims all values and
throws if a value is empty (`createInstance` calls it for you):

```typescript
import { GithubStorageConfigService } from '@oliverlorenz/lib-tasks-storage-github';

const config = GithubStorageConfigService.resolveConfigOrFail({
  owner: 'my-user',
  repo: 'my-tasks',
});
// { owner: 'my-user', repo: 'my-tasks', labelPrefix: 'lib-tasks' }
```

Tags must not collide with the label prefix: `lib-tasks` and `lib-tasks:…` are reserved.

### Token permissions

- Classic personal access token: `repo` scope.
- Fine-grained token: repository permission **Issues: read and write** (covers milestones, too).
- `GithubTaskStorage.delete` and `GithubEpicStorage.delete` additionally require the token's user
  to be an **admin** of the repository — GitHub only lets admins delete issues.

## Known limitations

- **No optimistic locking.** `update` reads the issue or milestone, merges the patch and writes it
  back; concurrent updates to the same entity can overwrite each other.
- **Lookups scale with the number of tasks.** `findById`, `update` and `delete` page through all
  managed issues (100 per request), because the GitHub search API is eventually consistent and
  would miss freshly created tasks. Fine for personal or small task repositories; keep the REST
  rate limit of 5,000 requests per hour in mind for large ones.
- **Assignees must be GitHub users** with access to the repository; GitHub rejects others.
- **Errors from GitHub are wrapped** as `GitHub API request failed (<operation> in
  <owner>/<repo>): <reason>`, with the original error as `cause`.
