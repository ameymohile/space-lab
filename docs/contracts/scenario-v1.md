# Scenario v1 (accepted 2026-12-22 by orchestrator; v2 needed for builder bodies — see wasm-v1.3)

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

- `name`: nonblank, at most 80 Unicode code points, no control characters (Cc) or unpaired
  surrogates. Spelling and whitespace are preserved. Display it as text, never as HTML.
- `createdAt`: UTC timestamp `YYYY-MM-DDTHH:MM:SS[.mmm]Z`, a real calendar date. It plays
  no part in simulation time.
- `appVersion`: 1 to 32 printable ASCII characters, the build that wrote the file.
  Compatibility uses the integer `version`, never `appVersion`.
- `preset` 0 starts with Sun, Mercury, Venus, Earth and Mars. Preset 1 also has Jupiter,
  Saturn, Uranus, Neptune, the Moon and Pluto per [Wasm v1.2](wasm-v1.md). Names are exact
  and case-sensitive.
- `edits`: at most 64 successful edits, in order. `massKg` and `orbitM` are positive finite
  SI numbers. Each name must exist at that step. The Sun stays, and at least two bodies
  remain. `addPlanet` creates `Nova`. Only one can exist at a time, and it can be re-added
  after removal. The parser does not check physical ranges. The adapter checks them at replay.
- `view.selected` must name a body that exists after the last edit. `trueScale` and `guides`
  are booleans. Apply the view after a successful replay.

## Validation and replay

API in `scenario.ts`:

- `parseScenario(unknown): Result` returns either `{ ok: true, value }`, which shares no
  references with the input, or `{ ok: false, message }`, a user-readable sentence.
  `requireScenario` does the same check but throws `ScenarioError`.
- `parseScenarioJson(text)` rejects text over 65,536 UTF-8 bytes before `JSON.parse`. It
  uses no reviver and no eval.
- `importScenario(blob)` checks `size` before reading and checks the real byte count again
  after. It decodes strict UTF-8 (a BOM is allowed), then calls `parseScenarioJson`.
- `serializeScenario` and `exportScenario` (an `application/json` Blob) validate first and
  throw rather than emit an invalid file.
- `migrate(value, version)` is the upgrade hook. It is the identity for v1. A version above
  the current one fails before key checks with "saved by a newer version of Space Lab".

Untrusted input rules: only plain objects (prototype `Object.prototype` or null) and real
arrays are accepted. Getters, symbols, holes and extra array keys are rejected without
being read. Every object rejects unknown keys on first sight, including `__proto__` and
`constructor`, and the output is built with fixed keys. Error messages quote at most 24
characters of untrusted text through `JSON.stringify`. Engine errors, such as stack
overflow, become a generic sentence.

For replay, start with the specified preset defaults while paused. Resolve each
name against the latest snapshot, issue one worker command and wait for success
and its fresh snapshot before resolving the next name. Recheck preset availability.
Only the adapter can accept physical ranges and detect encounters. A parsed recipe
can still fail to run. Preserve the previous experiment on failure and show the
failed step. Replay depends on worker support for preset selection and recovery.
Reproduction assumes the same catalog and model, which can change across builds.

## Local storage

`createIndexedDbStore(factory = () => globalThis.indexedDB)` returns a `ScenarioStore`.
`scenarioStore` is the app instance. The database is `space-lab` version 1, with one store,
`scenarios`, using inline auto-increment key `id`. Rows are `{ id, scenario }`. Manual keys
are positive safe integers. The string key `"autosave"` is the recovery slot. Names need
not be unique. A future store in this database needs a coordinated version bump.

- `put(scenario, id?)` inserts, or upserts when given an id, and resolves to the id.
  Validation and detaching happen synchronously at the call.
- `list()` resolves to `{ saved, unreadable }`. `saved` holds manual rows in id order.
  `unreadable` holds `{ id, message }` for each row that fails validation, such as a corrupt
  row or one written by a newer app. One bad row never hides the others. They can be deleted.
- `get(id)` returns a recipe or `undefined`. `delete(id)` removes only that manual save.
- `duplicate(id, name)` makes an independent copy with a new key and a new `createdAt`.
  If the source is missing it rejects with `notFound`.
- `saveAutosave`, `getAutosave` and `clearAutosave` touch only the recovery slot.

Every rejection is a `StoreError` with a sentence and a `code`:

- `unavailable`: there is no IndexedDB, access throws, or open fails (private mode). The UI
  offers file export.
- `blocked`: another tab holds an older connection.
- `failed`: the transaction aborted (quota) or the database is from a newer app.
- `invalid`: a bad id, a bad recipe on write, or an unreadable row on get.
- `notFound`: the source of a duplicate is missing.

Writes resolve only after the transaction commits, and each operation opens and closes its
own connection. There is no automatic fallback and no remote sync.

## Replay failure (decision 2026-12-22, from TASK-0023)
This supersedes "preserve the previous experiment on failure" for replay. A replay stops at the first rejected step and keeps the valid run produced by the steps before it. The UI states which step failed and how many were applied. Users can reload the previous scenario from the Library. Parsing and validation failures still leave the current run untouched.

## Amendment: displayed-name safety (accepted 2026-12-22, SECURITY-0087 L1)
In addition to the `name` rules above, a name (scenario `name` and any body/host name inside edits) is rejected if it contains a bidirectional control (U+061C, U+200E, U+200F, U+202A–U+202E, U+2066–U+2069), a line or paragraph separator (Zl, Zp), or consists only of whitespace and format (Cf) characters. Files that were valid before this amendment and break only this rule are refused on import with a readable reason; nothing already stored is rewritten. The UI wraps every displayed learner-supplied name in `<bdi>`.

### Revision (accepted 2026-12-22, CLAUDE-0092 M2: preserve user work)
The displayed-name safety rule applies when importing a file and when writing a scenario (save, autosave, export). Rows already stored in IndexedDB are read under the rule in force before the amendment, so an older save with, e.g., U+200F in a Hebrew name still loads, exports and can be renamed; its names are displayed isolated in `<bdi>`. Saving it again requires a name that satisfies the current rule, and the UI says so.

### Revision 2 (accepted 2026-12-22): invisible fillers
For the "consists only of whitespace and format characters" test, the Hangul fillers U+115F, U+1160, U+3164 and U+FFA0 also count as invisible (they are letters to Unicode but render blank). Same stored-row rule as Revision 1.
