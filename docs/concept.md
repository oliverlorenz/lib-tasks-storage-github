# Konzept: lib-tasks-storage-github

Storage-Adapter für [`@oliverlorenz/lib-tasks`](https://github.com/oliverlorenz/lib-tasks), der
Tasks, Milestones und Epics in einem GitHub-Repository persistiert. Implementiert die
Port-Interfaces `TaskStorage`, `MilestoneStorage` und `EpicStorage` aus `lib-tasks`, ohne
`TaskService`/`MilestoneService`/`EpicService` anzufassen.

**Tracking:** Jede Phase ist eine
[GitHub Issue](https://github.com/oliverlorenz/lib-tasks-storage-github/issues) in diesem Repo.

## Ziele

- Tasks sind in der GitHub-Oberfläche als normale Issues sichtbar und bearbeitbar.
- Verlustfreie Persistenz aller `lib-tasks`-Felder.
- Stateless, kein Cache, Konfiguration und `Octokit` per Dependency Injection.

## Grundprinzip

Felder mit nativem GitHub-Gegenstück werden nativ gemappt. Alle übrigen Felder — inklusive der
`lib-tasks`-`id` — landen in einem versteckten Meta-Block am Ende des Issue-Bodys bzw. der
Milestone-Beschreibung:

```text
<sichtbare Beschreibung als Markdown>

<!-- lib-tasks:meta
{"id":"6f1c…","priority":2,"important":true,"startDate":{"$date":"2026-11-20T00:00:00.000Z"}}
-->
```

- `Date`-Werte werden als getaggtes ISO-8601 (`{"$date":"…"}`) gespeichert und beim Lesen wieder zu
  `Date` — so werden nur echte Datumswerte zurückverwandelt, nicht etwa ein Link-Label, das zufällig
  wie ein Datum aussieht.
- `--` wird im JSON als `--` escaped, damit kein Wert (z. B. `a --> b`) den HTML-Kommentar
  vorzeitig beendet.
- Windows-Zeilenumbrüche (`\r\n`, z. B. nach Bearbeitung im GitHub-Webeditor) werden toleriert.
- Ein Meta-Block mit ungültigem JSON oder einem Nicht-Objekt wird wie ein fehlender Block behandelt;
  der komplette Body gilt dann als Beschreibung.

## Entitäten

| lib-tasks | GitHub |
| --- | --- |
| `Task` | Issue mit Marker-Label `<prefix>` |
| `Milestone` | nativer GitHub Milestone |
| `Epic` | Issue mit Marker-Label `<prefix>` und Label `<prefix>:epic` |

`<prefix>` ist über `GithubStorageConfig.labelPrefix` konfigurierbar (Default `lib-tasks`). Issues
ohne Marker-Label und Pull Requests werden ignoriert.

## Task-Mapping

| lib-tasks | GitHub |
| --- | --- |
| `title` | Issue-Titel |
| `description` | sichtbarer Teil des Bodys |
| `status: todo` | `open` |
| `status: in_progress` | `open` + Label `<prefix>:in-progress` |
| `status: blocked` | `open` + Label `<prefix>:blocked` |
| `status: done` | `closed`, `state_reason: completed` |
| `status: cancelled` | `closed`, `state_reason: not_planned` |
| `tags` | Labels (ohne Marker-, Status- und Epic-Labels) |
| `assignees` | Issue-Assignees (müssen GitHub-Logins mit Repo-Zugriff sein) |
| `milestoneId` | Meta-Block (maßgeblich), zusätzlich als nativer Milestone gespiegelt |
| alle übrigen Felder | Meta-Block |

`epicId` steht nur im Meta-Block — Labels mit UUIDs würden die Label-Liste unbrauchbar machen.

Regeln im Detail (`GithubTaskMapper`):

- Für nativ gemappte Felder ist GitHub maßgeblich: Wer ein Issue in der GitHub-Oberfläche
  umbenennt, schließt, labelt oder zuweist, sieht die Änderung beim nächsten Lesen im `Task`.
- Beim Lesen gilt: `closed` mit `state_reason` `not_planned` oder `duplicate` → `cancelled`, jedes
  andere `closed` (auch ohne Grund) → `done`. Bei offenen Issues hat `<prefix>:blocked` Vorrang vor
  `<prefix>:in-progress`.
- Tags, die mit einem reservierten Label kollidieren (`<prefix>` oder `<prefix>:…`), werden
  abgelehnt (`toIssuePayload` → `undefined`, `toIssuePayloadOrFail` → Fehler); reservierte Labels
  erscheinen beim Lesen nie in `tags`.
- Ungültige Metadaten (fehlende Pflichtfelder, falsche Typen) machen das Issue unlesbar:
  `fromIssue` → `undefined`, `fromIssueOrFail` → Fehler mit Issue-Nummer und betroffenem Feld.
- Die REST-API legt Issues immer offen an — ein Task mit Status `done`/`cancelled` wird vom Storage
  daher angelegt und direkt danach geschlossen.

Native Beziehungen (`GithubTaskRelationsService`):

- `parentId` wird zusätzlich als Sub-Issue des Parent-Issues gespiegelt (`replace_parent: true`),
  `finish_to_start`-Dependencies als „blocked by“. Andere Dependency-Typen werden nicht gespiegelt.
- Der Meta-Block bleibt maßgeblich; die Beziehungen sind ein reiner Spiegel beim Schreiben. Bei
  `create`/`update` wird nur die Differenz zwischen altem und neuem Task an GitHub geschickt.
  Änderungen an den Beziehungen in der GitHub-Oberfläche fließen nicht zurück.
- Die API adressiert Issues über die numerische `id`, nicht über die Nummer. Verweise auf unbekannte
  Tasks oder auf den Task selbst bleiben im Meta-Block, werden aber nicht gespiegelt. Ein 404 beim
  Entfernen einer Beziehung gilt als „bereits entfernt“.

## Milestone-Mapping

| lib-tasks | GitHub |
| --- | --- |
| `title` | Titel |
| `dueDate` | `due_on` |
| `status: open` | `open` |
| `status: reached` / `missed` | `closed`, Unterscheidung im Meta-Block |
| `id`, `epicId` | Meta-Block der Beschreibung |

Regeln im Detail (`GithubMilestoneMapper`):

- Der Meta-Block enthält `id`, optional `epicId`, `status` und das exakte `dueDate`.
- GitHub speichert `due_on` nur tagesgenau. Geschrieben wird der UTC-Tag von `dueDate` (12:00 UTC,
  damit die Zeitzonen-Normalisierung von GitHub den Tag nicht verschiebt). Beim Lesen gewinnt das
  exakte `dueDate` aus dem Meta-Block, solange `due_on` auf denselben UTC-Tag fällt; sonst (Änderung
  in der GitHub-Oberfläche) gilt `due_on`. Fehlt `due_on`, wird das `dueDate` aus dem Meta-Block
  verwendet.
- Offener Milestone → `open`. Geschlossener Milestone → `missed`, wenn der Meta-Block das sagt,
  sonst `reached` (auch wenn er in der GitHub-Oberfläche geschlossen wurde).
- Milestones ohne gültigen Meta-Block werden ignoriert.

## Epic-Mapping

| lib-tasks | GitHub |
| --- | --- |
| `title` | Issue-Titel |
| `description` | sichtbarer Teil des Bodys |
| `status: open` / `closed` | Issue-State |
| `id`, `color`, `startDate`, `targetDate` | Meta-Block |

Regeln im Detail (`GithubEpicMapper`):

- Ein Epic ist ein Issue mit Marker-Label **und** `<prefix>:epic` sowie gültigem Meta-Block.
- Jedes geschlossene Issue → `closed`; geschlossen wird mit `state_reason` `completed`.
- `update` übernimmt in der GitHub-Oberfläche gesetzte Labels (außer reservierten) und Assignees,
  da `Epic` dafür keine Felder hat. Epic-Issues bekommen keinen nativen Milestone; die Beziehung
  läuft über `Milestone.epicId`.

## Operationen

- **`create`**: legt Issue/Milestone an; die von den Services vergebene `id` (UUID) bleibt
  unverändert. Benötigte Labels werden bei Bedarf angelegt.
- **`findById`**: lädt alle verwalteten Issues bzw. Milestones (`state=all`, paginiert) und filtert
  nach `meta.id`. Bewusst keine Search-API: sie ist eventually consistent, frisch angelegte Tasks
  wären nicht sofort auffindbar.
- **`update`**: lesen, Patch mergen, in einem einzigen PATCH-Request zurückschreiben.
- **`list(query)`**: `status`, `assignee` und `tag` werden, wo möglich, als API-Filter
  durchgereicht; `parentId`, `dependsOnTaskId`, `epicId` und `milestoneId` werden client-seitig
  gefiltert.
- **`delete`**: hartes Löschen. Issues (Tasks, Epics) über die GraphQL-Mutation `deleteIssue`
  (benötigt Admin-Rechte auf dem Repo), Milestones über REST `DELETE /milestones/{number}`.

## Bekannte Grenzen

- **Lost Update**: GitHub bietet für Issues kein Optimistic Locking — parallele `update`-Aufrufe
  können sich gegenseitig überschreiben.
- **Performance**: `findById` kostet ⌈n/100⌉ Requests bei n verwalteten Issues; geeignet für
  persönliche bzw. kleine Task-Repos, nicht für Tausende Tasks (REST-Limit 5000 Requests/Stunde).
- **Assignees**: ungültige Logins lehnt GitHub ab; der Fehler wird mit sprechender Meldung
  weitergereicht.

## Domain-Struktur

```text
src/
  github-storage-config/     GithubStorageConfig, Default-Werte, Validierung
  github-client/             GithubClient-Port + OctokitGithubClient (einziger Octokit-Kontakt)
  github-labels/             reservierte Label-Namen (Marker, Status, Epic)
  issue-metadata/            Meta-Block lesen/schreiben, Date-(De-)Serialisierung
  github-task-storage/       GithubTaskMapper, GithubTaskStorage implements TaskStorage
  github-milestone-storage/  GithubMilestoneStorage implements MilestoneStorage
  github-epic-storage/       GithubEpicStorage implements EpicStorage
  index.ts
```

Die Storages sprechen GitHub nur über das interne `GithubClient`-Interface an.
`OctokitGithubClient` kapselt die GitHub-Eigenheiten (Issues werden immer offen angelegt und bei
Bedarf direkt geschlossen, Löschen per GraphQL, Pull Requests aus Issue-Listen herausfiltern,
Fehler mit Operation und Repo anreichern). In Tests ersetzt ein In-Memory-`FakeGithubClient` die
API, sodass die Storages gegen dieselben Szenarien wie die In-Memory-Storages aus `lib-tasks`
getestet werden.

`@octokit/rest` und `@oliverlorenz/lib-tasks` sind `peerDependencies`: Konsumenten erzeugen und
konfigurieren die `Octokit`-Instanz selbst (Auth, Retries, Throttling, Enterprise-URL); aus
beiden Paketen werden nur Typen importiert.

## Phasen

1. Repo-Setup und Konzept (#1)
2. Meta-Block-Serialisierung (#2)
3. `GithubTaskMapper` (#3)
4. `GithubTaskStorage` (#4)
5. `GithubMilestoneStorage` (#5)
6. `GithubEpicStorage` (#6)
7. `parentId` und `finish_to_start`-Dependencies als native Sub-Issues bzw. „blocked by“
   spiegeln; der Meta-Block bleibt maßgeblich (#7)
