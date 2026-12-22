# Scenario v1

Draft for Claude Code review, TASK-0012. The TypeScript types and codec live in
`apps/web/src/persistence/scenario.ts`. The store interface and IndexedDB implementation
live in `store.ts`. Both modules load without browser storage access.

## Recipe

A scenario describes an experiment at simulated time zero. It contains no positions,
velocities, elapsed time, worker request IDs or local database keys.

```json
{
  "schema": "space-lab/scenario",
  "version": 1,
  "name": "Earth with a new neighbour",
  "createdAt": "2026-01-01T00:00:00.000Z",
  "appVersion": "0.1.0",
  "preset": 0,
  "edits": [
    { "type": "removeBody", "name": "Mercury" },
    { "type": "setMass", "name": "Earth", "massKg": 6e24 },
    { "type": "addPlanet", "orbitM": 1.8e11, "massKg": 5e24 }
  ],
  "view": { "selected": "Nova", "trueScale": false, "guides": true }
}
```

All fields shown are required except `view` and each of its fields. Only the shown
fields are allowed for each edit type. Each object rejects unknown keys.

- Use a nonblank name of at most 80 Unicode code points. Preserve spelling and whitespace.
- `createdAt` is the save creation timestamp in UTC, ending in Z, with seconds and
  optional three-digit milliseconds. It has no role in simulation time.
- `appVersion` is the nonblank producing build version. Compatibility dispatch uses
  the integer schema version. The v1 migration is an identity operation.
- Preset 0 starts with Sun, Mercury, Venus, Earth and Mars. Preset 1 also includes
  Moon, Jupiter, Saturn, Uranus, Neptune and Pluto per [Wasm v1.2](wasm-v1.md).
- Record up to 64 successful edits in order. Mass in kg and orbital radius in m
  must be positive finite numbers. Names are case-sensitive. Use the body present
  at that step. Keep the Sun and at least one other body. Adding a planet creates
  Nova, which can be added again after removal. Selection names a final body.
- Store only boolean scale and guide flags. Apply the view after successful replay.

## Validation and replay

`parseScenario(unknown)` returns a detached `{ ok: true, value }` or
`{ ok: false, message }`. A newer version gets a dedicated error even with new fields.
`importScenario(file)` checks the 65,536-byte cap **before reading**, decodes UTF-8
strictly, uses JSON.parse and returns a promise of the same result. The cap includes
file whitespace and also applies to the compact UTF-8 encoding of a validated recipe.
`requireScenario(value)` throws on invalid input. `exportScenario(scenario)` validates
and returns an application/json Blob or throws. Display errors and names as text.

For replay, start with the specified preset defaults while paused. Resolve each
name against the latest snapshot, issue one worker command and wait for success
and its fresh snapshot before resolving the next name. Recheck preset availability.
Only the adapter can accept physical ranges and detect encounters. A parsed recipe
can still fail to run. Preserve the previous experiment on failure and show the
failed step. Replay depends on worker support for preset selection and recovery.
Reproduction assumes the same catalog and model, which can change across builds.

## Local storage

`scenarioStore` implements `ScenarioStore`. IndexedDB database `space-lab` version 1
has a single `scenarios` store with inline auto-increment key `id`. Each row is
`{ id, scenario }`. Manual keys are positive integers. The string key `"autosave"`
is reserved for recovery. Names need not be unique.

- `put(scenario)` creates a manual save. `put(scenario, id)` upserts that ID.
  Both resolve to the key. Importing a file alone writes nothing.
- `list()` returns manual rows in key order. `get(id)` returns a recipe or
  `undefined`. `delete(id)` removes only that manual save.
- `duplicate(id, name)` reads the source and inserts an independent copy with
  a new creation timestamp and key. Missing sources reject.
- `saveAutosave(scenario)` replaces the recovery slot. `getAutosave()` returns its
  recipe or `undefined`. `clearAutosave()` clears only that slot.

Validate on read and before write. Await each operation and report rejections.
Writes resolve only after transaction completion. If storage is blocked or fails,
offer file export. No automatic fallback or remote synchronization.
