# TASK-0012 Local scenarios: schema, validation, storage
In review. Owner: **Codex** contributor "persistence", then **Claude Code** subagent after takeover (see below). Supervisor: Claude orchestrator. Branch task/0012-persistence, worktree .tools/0012-persistence, base 4eac816.
**Value.** Learners can save, reload, duplicate, export and import experiments, locally and privately.
**Allowed paths.** apps/web/src/persistence/** (pure TS plus IndexedDB, no React), docs/contracts/scenario-v1.md (draft for orchestrator approval), this file. At takeover the orchestrator added tests/e2e/persistence-unit.mjs and tests/e2e/ts-hooks.mjs. The hooks file is a byte-identical copy of main's, because this branch predates it.
## Acceptance
- [x] Scenario v1 is a reproducible recipe, not a state dump: `{ schema: "space-lab/scenario", version: 1, name, createdAt, appVersion, preset: number, edits: Edit[], view?: { selected?: string, trueScale?: boolean, guides?: boolean } }`, where Edit = setMass(name, massKg) | addPlanet(orbitM, massKg) | removeBody(name). Use body names, not indices.
- [x] `parseScenario(unknown): Result` strictly validates untrusted input: types, finite numbers, enum values, max 64 edits, name ≤ 80 chars, file ≤ 64 KiB, unknown keys rejected, and a future version gives a clear "newer version" error. No eval. Errors are user-readable sentences.
- [x] A `migrate` hook stub for future versions, with a test proving a v1 round trip.
- [x] An IndexedDB store (`space-lab` db, `scenarios` store): list, get, put, duplicate, delete, plus an autosave slot. Fail visibly when IndexedDB is unavailable (private mode). Export to a Blob as JSON; import from File via parseScenario.
- [x] Tests runnable with plain node (`node --test` on TS is not available; write the pure logic so a small `.mjs` test can import compiled output, or test via `npx tsc` plus a node script on a temp build). Keep IndexedDB code behind an interface so the pure logic is tested without a browser.
- [x] npx tsc -p tsconfig.json and npx biome check apps/web/src/persistence pass.

## Work record
Codex persistence is the sole writer for these paths. The clean starting commit f9c3455 adds the assignment and Wasm v1.2 contract to 4eac816. STATUS still lists tasks through 0007. Claude Code owns review and integration.

Plan to draft the recipe against Wasm v1.2, implement the pure codec and IndexedDB interface, then test the compiled modules. UI, replay, worker changes, shared contracts and global status are out of scope. Use existing project tools only.

### Changes and decisions
- Added `apps/web/src/persistence/scenario.ts` for v1 types, migration, strict validation and JSON file I/O. Recipes use worker-style `type` tags, case-sensitive body names, UTC timestamps and Unicode code points for the name limit. Check both raw file size and compact UTF-8 recipe size. Verify references against the preset and edit order, including removal and re-addition of Nova. The adapter retains physical range and encounter checks.
- Added `apps/web/src/persistence/store.ts` for the async ScenarioStore interface and IndexedDB implementation. Auto-generated numeric IDs allow same-name saves without collisions. A string key isolates autosave. Validate copies before writing and after reading. Report success only after commit.
- Added `apps/web/src/persistence/scenario.test.mjs` for Node and `apps/web/src/persistence/store.browser.mjs` for an isolated Chrome session using the existing playwright-core package. Routes serve compiled files in memory. No server or app build required.
- Drafted [scenario-v1.md](../contracts/scenario-v1.md) for orchestrator approval and updated this task. No dependency changes.

### Verification
- `git status -sb`, `git log -5 --oneline`, `git show -1 --stat` and `git rev-parse HEAD^` confirmed clean task/0012-persistence at f9c3455 and parent 4eac816 before edits. `node --version` returned v24.21.0. `npm --version` returned 11.19.0.
- `npx tsc -p tsconfig.json` passed before and after changes, exit 0, no diagnostics.
- `npx biome check --write apps/web/src/persistence` ran three times, formatting two files each time. The second run flagged an unused browser test parameter, removed before the final checks.
- `npx biome check apps/web/src/persistence` passed, exit 0, four files checked, no fixes. Biome reported the existing root configuration deprecation for `rules.recommended`.
- `npx tsc -p tsconfig.json --noEmit false --allowJs --rootDir apps/web/src --outDir .tools/scenario-test` compiled the modules and copied the test scripts successfully on each run. Output is ignored and local to this worktree.
- `node --test .tools/scenario-test/persistence/scenario.test.mjs` passed 9/9 initially, then 10/10 with accessor rejection coverage, no skips. Includes the v1 migration and file round trip, byte/name/edit boundaries, invalid UTF-8, headers, fields, ordered edits, nonfinite values, reserved keys and missing IndexedDB.
- `node .tools/scenario-test/persistence/store.browser.mjs` passed in Chrome 159.0.8154.113. Verified reload, manual create/update/list/get/delete, duplicate isolation, autosave replace/read/clear and forced rollback after request success. The subsequent rerun after parser and manual ID validation refinements did not start because automatic approval review timed out twice.
- `git diff --check` passed on the tracked task change. `git add apps/web/src/persistence docs/contracts/scenario-v1.md docs/tasks/TASK-0012-persistence.md && git diff --cached --check && git diff --cached --stat && git status -sb` initially stopped at git add with exit 128 because the sandbox blocked the worktree index lock. The first automatic approval review timed out.

### Limitations and handoff
Independent review and contract approval are pending. No integrated UI, worker replay, physical acceptance or real browser privacy/quota settings were tested. The unavailable-storage test used Node without IndexedDB. A malformed or newer saved row makes list reject visibly. The caller should await writes in order. Claude Code should review the draft and coordinate replay against the integrated presets, including recovery after a rejected edit.

## Takeover by Claude Code (2026-12-22)
Codex hit its usage limit mid-task. Its unverified work was committed as WIP d05bcdf. A Claude Code subagent then became sole writer on this branch, reviewed the WIP and finished the task.

### Review findings fixed
- `store.ts` imported `./scenario.js`. Node's TS hooks cannot resolve that path, so it now uses an extensionless import like the rest of the app.
- The store was a singleton bound to the global `indexedDB`. It is now `createIndexedDbStore(factory)`, with the factory injected, so node can test it against a fake. The factory is called inside a try, because reading `indexedDB` can throw SecurityError.
- One corrupt or newer-version row made `list()` reject and hid every save. `list()` now returns `{ saved, unreadable }`.
- The store's plain `Error` values are now `StoreError` with a code: `unavailable`, `blocked`, `failed`, `invalid` or `notFound`. An open VersionError (database from a newer app) gets its own message.
- `migrate` was private. It is now an exported hook, `migrate(value, version)`, and the newer-version check runs before key checks.
- Unknown keys are rejected on first sight and named in the error. Untrusted text is quoted at no more than 24 characters. Edit errors begin with `Edit N`.
- Names now reject control characters and lone surrogates. `appVersion` is capped at 32 printable ASCII characters. The WIP cap of 64 KiB was a no-op. `createdAt` must match a strict regex before the calendar check.
- Added `parseScenarioJson(text)`, which checks the byte cap before `JSON.parse`. `importScenario` now takes any Blob and checks the real byte count after reading, so a lying `size` cannot bypass the cap. Engine errors, such as stack overflow, map to a generic sentence.
- Replaced `scenario.test.mjs`, which required a tsc build, with `tests/e2e/persistence-unit.mjs`. The new test runs on plain node through ts-hooks and includes an in-memory IDBFactory fake with transactional commit, abort injection, version handling and connection counting.

### Verification (actual)
- `npx tsc -p tsconfig.json`: exit 0.
- `npx biome check apps/web/src/persistence tests/e2e/persistence-unit.mjs`: 4 files, no fixes. Only the existing `recommended` deprecation notice.
- `node tests/e2e/persistence-unit.mjs`: 14/14 pass. Coverage:
  - v1 round trip through migrate, serialize, export and import
  - headers, future versions, unknown keys and `__proto__`/`constructor` pollution (checked that `Object.prototype` is untouched)
  - getters, symbols, Array subclasses and holes
  - non-finite numbers, `1e400`, the 64 KiB cap counted in UTF-8 bytes, lying sizes, 30,000-deep nesting, invalid UTF-8 and non-JSON
  - store CRUD, autosave isolation, detached copies, unreadable rows, invalid ids, abort rollback and unavailable or newer databases
- Real Chrome 159 against tsc-compiled modules: `store.browser.mjs` passed reload, duplicate, autosave and forced-abort rollback on real IndexedDB. The run command is in the file header.

### Open
- Replay into the worker (a preset command plus name to index resolution) is not built. It depends on TASK-0011 and a worker protocol change. Recovery after a rejected step is the caller's job.
- The parser does not check physical ranges such as Nova's orbit and mass bounds. The adapter rejects out-of-range values at replay.
- The contract is still a draft and needs orchestrator approval.
