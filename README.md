# lib-tasks-storage-github

GitHub storage backend for [`@oliverlorenz/lib-tasks`](https://github.com/oliverlorenz/lib-tasks):
tasks are persisted as GitHub Issues, milestones as GitHub Milestones and epics as labelled issues.
See [docs/concept.md](docs/concept.md) for the full design.

> **Status:** work in progress. Only the shared configuration is available so far; the storage
> implementations follow in subsequent releases.

## Installation

```bash
npm install @oliverlorenz/lib-tasks-storage-github @oliverlorenz/lib-tasks @octokit/rest
```

`@oliverlorenz/lib-tasks` is a peer dependency.

## Usage

This package is ESM-only. Use `import`, not `require`.

All storages share a `GithubStorageConfig`:

| Field | Required | Default | Description |
| --- | --- | --- | --- |
| `owner` | yes | — | GitHub user or organization owning the repository |
| `repo` | yes | — | Repository the tasks are stored in |
| `labelPrefix` | no | `lib-tasks` | Prefix for the marker and internal labels |

`GithubStorageConfigService.resolveConfigOrFail(config)` applies the defaults, trims all values and
throws if a value is empty:

```typescript
import { GithubStorageConfigService } from '@oliverlorenz/lib-tasks-storage-github';

const config = GithubStorageConfigService.resolveConfigOrFail({
  owner: 'my-user',
  repo: 'my-tasks',
});
// { owner: 'my-user', repo: 'my-tasks', labelPrefix: 'lib-tasks' }
```
