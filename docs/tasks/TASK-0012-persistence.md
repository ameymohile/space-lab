# TASK-0012 Local scenarios: schema, validation, storage
Assigned. Owner: **Codex** contributor "persistence". Supervisor: Claude orchestrator. Branch task/0012-persistence, worktree .tools/0012-persistence, base 4eac816.
**Value.** Learners can save, reload, duplicate, export and import experiments, locally and privately.
**Allowed paths.** apps/web/src/persistence/** (pure TS plus IndexedDB, no React), docs/contracts/scenario-v1.md (draft for orchestrator approval), this file.
## Acceptance
- [ ] Scenario v1 is a reproducible recipe, not a state dump: `{ schema: "space-lab/scenario", version: 1, name, createdAt, appVersion, preset: number, edits: Edit[], view?: { selected?: string, trueScale?: boolean, guides?: boolean } }`, where Edit = setMass(name, massKg) | addPlanet(orbitM, massKg) | removeBody(name). Use body names, not indices.
- [ ] `parseScenario(unknown): Result` strictly validates untrusted input: types, finite numbers, enum values, max 64 edits, name ≤ 80 chars, file ≤ 64 KiB, unknown keys rejected, and a future version gives a clear "newer version" error. No eval. Errors are user-readable sentences.
- [ ] A `migrate` hook stub for future versions, with a test proving a v1 round trip.
- [ ] An IndexedDB store (`space-lab` db, `scenarios` store): list, get, put, duplicate, delete, plus an autosave slot. Fail visibly when IndexedDB is unavailable (private mode). Export to a Blob as JSON; import from File via parseScenario.
- [ ] Tests runnable with plain node (`node --test` on TS is not available; write the pure logic so a small `.mjs` test can import compiled output, or test via `npx tsc` plus a node script on a temp build). Keep IndexedDB code behind an interface so the pure logic is tested without a browser.
- [ ] npx tsc -p tsconfig.json and npx biome check apps/web/src/persistence pass.
