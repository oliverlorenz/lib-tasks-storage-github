# lib-tasks-storage-github

GitHub storage backend for [`@oliverlorenz/lib-tasks`](https://github.com/oliverlorenz/lib-tasks):
tasks are persisted as GitHub Issues, milestones as GitHub Milestones and epics as labelled issues.
See [docs/concept.md](docs/concept.md) for the full design.

> **Status:** `GithubTaskStorage` is available. The milestone and epic storages follow in
> subsequent releases.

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
| all other fields (`id`, `priority`, dates, `dependencies`, ...) | hidden `<!-- lib-tasks:meta ... -->` block at the end of the body |

Every managed issue carries the marker label `lib-tasks`; issues without it, pull requests and epic
issues are ignored. Title, state, labels and assignees are read back from GitHub, so changes made
in the GitHub UI show up in the task.

`milestoneId` must reference a GitHub milestone whose description contains a `lib-tasks:meta`
block with that `id` (as written by the upcoming milestone storage); otherwise `create`/`update`
throw.

`delete` **permanently deletes** the issue (GraphQL `deleteIssue`).

### Configuration

All storages share a `GithubStorageConfig`:

| Field | Required | Default | Description |
| --- | --- | --- | --- |
| `owner` | yes | — | GitHub user or organization owning the repository |
| `repo` | yes | — | Repository the tasks are stored in |
| `labelPrefix` | no | `lib-tasks` | Prefix for the marker and internal labels |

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
- Fine-grained token: repository permission **Issues: read and write**.
- `delete` additionally requires the token's user to be an **admin** of the repository — GitHub
  only lets admins delete issues.

## Known limitations

- **No optimistic locking.** `update` reads the issue, merges the patch and writes it back;
  concurrent updates to the same task can overwrite each other.
- **Lookups scale with the number of tasks.** `findById`, `update` and `delete` page through all
  managed issues (100 per request), because the GitHub search API is eventually consistent and
  would miss freshly created tasks. Fine for personal or small task repositories; keep the REST
  rate limit of 5,000 requests per hour in mind for large ones.
- **Assignees must be GitHub users** with access to the repository; GitHub rejects others.
- **Errors from GitHub are wrapped** as `GitHub API request failed (<operation> in
  <owner>/<repo>): <reason>`, with the original error as `cause`.
