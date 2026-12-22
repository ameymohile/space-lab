# Scenario v2 (draft, TASK-0035; awaiting orchestrator review)

Extends [Scenario v1](scenario-v1.md) for the worker-v1.3 builder and worker-v1.4 overlays.
Everything in v1 still applies unless this page says otherwise: file and store limits, the
untrusted-input rules, replay order, and the replay failure decision. Code:
`apps/web/src/persistence/scenario.ts`.

## Recipe

```json
{
  "schema": "space-lab/scenario",
  "version": 2,
  "name": "Binary with a super-Earth",
  "createdAt": "2026-12-22T00:00:00.000Z",
  "appVersion": "0.2.0",
  "preset": 2,
  "edits": [
    { "type": "addStar", "kind": 1, "positionM": [0, 0, 0], "velocityMS": [0, 0, 0] },
    { "type": "addCompanion", "kind": 0, "host": "Star 1", "separationM": 3e12 },
    { "type": "addBody", "template": 10, "host": "Star 1", "orbitM": 1.5e11, "massKg": null },
    { "type": "setState", "name": "Super-Earth 1", "positionM": [1.4e11, 0, 0], "velocityMS": [0, 30000, 0] }
  ],
  "view": { "selected": "Super-Earth 1", "overlays": { "hz": true, "roche": false, "lagrange": true } }
}
```

- `version` is 2. The encoder (`serializeScenario`, `exportScenario`, store writes) always
  writes 2.
- `preset` is 0, 1 or 2. Preset 2 is "Empty space", which starts with no bodies.
- `edits` holds at most 64 edits: the three v1 edits plus four builder edits. Each builder edit
  has exactly the fields of its worker-v1.3 request minus `id`. Body indices are replaced by
  names, as in v1: `host` (a name) replaces the host index, and setState's `name` replaces its
  `index`. Unknown and missing keys are rejected.
  - `addStar { kind, positionM, velocityMS }`
  - `addCompanion { kind, host, separationM }`
  - `addBody { template, host, orbitM, massKg }`. `massKg` is required and may be `null`,
    which means the template default.
  - `setState { name, positionM, velocityMS }`
- Numbers: `kind` is an integer from 0 to 5 and `template` an integer from 0 to 17 (wasm-v1.3
  ids). `separationM`, `orbitM` and a non-null `massKg` are positive and finite. Vectors are
  real JSON arrays of exactly three finite numbers, in m and m/s. `addStar` keeps z as written,
  and the engine ignores it. As in v1, physical ranges such as template mass limits and contact
  radii are left to the adapter at replay.
- Body names that an edit or `view.selected` refers to have at most 64 Unicode code points.
  The 80-code-point limit on the scenario `name` is unchanged, so v1 files still decode.
- `view.overlays` is optional. When present it must have all three of `hz`, `roche` and
  `lagrange`, each a boolean (worker-v1.4). Apply it after a successful replay, like the other
  view fields.

## Stepwise checks (structural only)

The parser tracks the bodies present at each step, as the engine would:

- Builder names: the engine names a new builder body `"<base> n"`, with the smallest n ≥ 1
  that no current body uses (`label` in `crates/simulation-wasm/src/lab.rs`). The base is
  `"Star"` for addStar and addCompanion, and the template name for addBody (`TEMPLATES`, for
  example `"Earth"`, `"Super-Earth"`, `"Hot Jupiter"`). Names depend only on the names present,
  so replaying the same edits from the same preset gives the same names. A removed name is
  reused: after removing `Star 1`, the next star is `Star 1` again. Merges happen only while the
  run advances, never during t = 0 replay, so they cannot rename anything. `TEMPLATE_BASE_NAMES`
  copies the Rust list, and the persistence-unit test compares it with lab.rs.
- The parser rejects: a host or name not present at that step; `addCompanion` whose host is not
  a builder star (the catalog Sun is not one); `setState` on a body that no builder edit added
  (catalog bodies, Nova) or under preset 1; `addPlanet` under preset 2; and any addition past
  16 bodies (the engine's `MAX_BODIES`).
- `removeBody` under presets 0 and 1 keeps the v1 rules (the Sun stays, at least two bodies
  remain). Under preset 2 any present body can be removed, with no minimum, matching
  `remove_body`.

## v1 upgrade

`migrate(value, 1)` is the identity, because a v1 recipe is a v2 recipe with `version: 1`.
Validation then holds a v1 file to the v1 subset: preset 0 or 1, only setMass, addPlanet and
removeBody, and no `view.overlays`. The result always has `version: 2`. Stored v1 rows are read
back upgraded and are written as v2 the next time they are saved. The IndexedDB schema is
unchanged (database version 1). Versions above 2 fail with "saved by a newer version of Space
Lab".

## Building a recipe from the edit log

`recipeFromHistory(header, history): Result` is pure. `header` is
`{ name, createdAt, appVersion, preset, view? }`, where `preset` is the preset before the first
entry. `history` lists accepted steps in order. Each step is a recipe edit,
`{ type: "loadPreset", preset }` (switches preset and clears the edits) or `{ type: "reset" }`
(clears the edits). The function returns the same result shape as `parseScenario`, including
the over-64-edits failure.

## Replay

Same as v1. Resolve each name against the latest snapshot just before sending its command, so
`host` and setState's `name` become worker indices. Builder names come from the engine and the
UI never assigns them. The UI-side replay of builder edits (`ui/replay.ts`) is a later task.

## Addendum: setStarAge (accepted 2026-12-22, TASK-0038)
`{ "type": "setStarAge", "name": string, "ageS": number }`. `name` must refer to a builder-added star that exists at that step, and `ageS` must be finite and ≥ 0. The engine decides whether the age fits the star's main-sequence lifetime, and replay reports refusals like any other step. A body placed on the canvas costs two edits (addBody, setState) of the 64-edit limit.

## Addendum: replaceStar (accepted 2026-12-22, TASK-0044)
`{ "type": "replaceStar", "name": string, "kind": 0-5 }`. The named body must be a star at that step. Kind 5 renames it to "<name> (black hole)" for later steps, and a clash with an existing name is refused. The replaced body becomes a builder star. If it was the preset's Sun, it still cannot be removed.
Kind 5 on a body whose name already ends in " (black hole)" keeps the name, as the engine does (TASK-0056, STATE-M1c #6).

## Known limit: runs with a merge are not saveable (TASK-0056, STATE-M1c #2)
Superseded in part by "Runs with a collision" below (TASK-0108): the refusal now applies only once an edit follows the first merge. Original text, kept for the record: a contact merge while the run advances removes the absorbed body and gives the survivor the combined mass. Every later edit rebuilds from that merged configuration, and no scenario edit can record it (replaying it would also need the survivor's merged radius). So from the first `merged` event until the next Reset or preset load, the UI refuses Save and Export and skips autosave, with the visible reason "This run includes a collision. A saved recipe can't reproduce it yet; Reset or load a system to save again." The edit log also restarts at the rebuilt snapshot's preset on every Reset and preset load, so a recipe always names the preset the engine actually rebuilt (STATE-M1c #1).

## Runs with a collision (accepted 2026-12-22, TASK-0108; WALKTHROUGH-0100 M8)
Replay is deterministic from the preset and the edits, and merges happen only while the run advances, never during t = 0 replay. So a run whose log has no edit after its first `merged` event is reproducible: replaying the recipe rebuilds the same day-0 system, and the merge happens again when the run plays.
- **Saving.** Save, Export and autosave are allowed while no edit has been accepted after the first merge. From the first edit after a merge until the next Reset or preset load they are refused and skipped exactly as in the known limit above, with the same visible reason. Autosave's hold rules are otherwise unchanged; a merge re-runs autosave at the same revision so the stored session records it. Undo and redo stay off after a merge (see Undo).
- **The field.** A saved run with a merge carries one optional top-level field:
  ```json
  "expectedMerge": { "absorbed": "Star 2", "survivor": "Star 1", "timeS": 172800 }
  ```
  It is the first merge the engine reported (the first entry of the first `merged` event since the log started): the absorbed and surviving body names, and `timeS`, the end of the step in which they touched, in s since day 0. It is metadata only and replay never sends it to the engine. All three keys are required and no others are allowed. `absorbed` and `survivor` follow the body-name rules above (at most 64 code points, displayed-name safety under the "current" rule), must differ, and must both name bodies present after the last edit (no edit follows the merge). `timeS` is positive and finite. A version 1 file cannot carry it. A run without a merge writes no such field, so files without a collision are byte-for-byte what they were.
- **Re-saving a loaded scenario.** Before the run merges, a save keeps the loaded `expectedMerge` while it is not contradicted. Once the run merges, the save records this run's own first merge. If the run passed the recorded time without merging, the record is dropped.
- **Checking on load.** After a successful load of a file with `expectedMerge`, the UI compares the run with it until the next accepted change. Same absorbed and survivor names and the same step end (within 1e-9 relative, so a JSON round trip matches): "The recorded collision happened again". A different first merge, or the recorded step end passing with no merge (a later merge is then also reported): "Not as recorded: …", with both collisions named and the reason. Each result is shown in the Library (names in `<bdi>`) and announced once with the merge or snapshot that settled it. Nothing is ever silently accepted.
- **Why a run can differ.** Worker-v1.7 chooses the external step h per frame from the requested rate and this machine's measured speed, and the merge time is the end of a step, so a different rate or a slower machine can move the collision or remove it. A test (tests/e2e/state-fixes.mjs, TASK-0108) checks that two fresh replays of the same saved recipe, driven at the same pace, merge at the identical step-end time.
- **Compatibility.** Old saves have no `expectedMerge` and load unchanged; stored rows are not rewritten. The version stays 2. Readers built before this amendment reject unknown top-level keys (scenario v1 "untrusted input" rules), so they refuse a file that carries `expectedMerge` with "The scenario contains the unsupported field "expectedMerge"." instead of ignoring it. That refusal is visible, never a silent mismatch, and it affects only collision runs, which those readers could not save in the first place.

## Undo (TASK-0074)
Undo and redo add no edit type and change no worker or wasm message. Undo of edit k replays the recipe (the preset, then edits 1..k-1) through `ui/replay.ts`, exactly as a library load does, so the run restarts at day 0 and every name is resolved again. Redo sends the undone edit again through the same name resolution; like every edit it rebuilds at t = 0. The edit log a replay leaves is the shorter recipe itself, so autosave stores it. Undo steps follow learner actions, not edits (TASK-0085): the UI keeps, beside the log and never saved, which edits one action produced, so a canvas placement (addBody, then setState) undoes and redoes as one step. A Reset or change of starting system is one undo step too: the UI keeps the log it replaced and Undo replays that log (preset, then its edits), unless that run had a merge. A library load replays its own preset load and then its edits, so a loaded scenario's edits can be undone one by one, and then the load itself. None of this changes the saved format: Save, Export and autosave still store only the current preset and its edits (plus the optional `expectedMerge` of TASK-0108). The 64-edit cap applies to Save, Export and autosave, not to undo: a run over the cap can undo back under it (TASK-0079). From the first `merged` event until the next Reset or preset load, undo and redo are off (known limit above; TASK-0108 changed Save, not Undo). The redo stack is dropped by any other accepted change.

## Undo: library load (accepted 2026-12-22, TASK-0098)
A library load (or import) is one undo step: undoing it restores the previous preset and edit log in one replay, like a change of starting system. Its own edits are no longer undone one by one first. This supersedes the TASK-0079 note that a load's edits undo individually.
- Compatibility decision (orchestrator, 2026-12-22): keep version 2. No build older than TASK-0108 was ever released, so an older reader's visible refusal of a collision file is acceptable; a version-3 bump is not warranted.
