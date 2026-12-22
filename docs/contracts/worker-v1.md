# Worker protocol v1 (owner: orchestrator)
Types live in `apps/web/src/sim/protocol.ts` (the source of truth). `apps/web/src/model.ts` defines `Snapshot`.

- The UI creates exactly one module worker `apps/web/src/sim/worker.ts` through `apps/web/src/sim/client.ts`. Nothing else posts to the worker.
- `init`: the worker fetches `/lab.wasm` (`import.meta.env.BASE_URL + "lab.wasm"`), instantiates it with no imports, calls `lab_reset`, then sends `ready`, then a paused `snapshot`. On a fetch or instantiate failure it sends `halted` with code `load`, and the UI offers Retry, which re-sends `init`.
- Running: a timer of about 33 ms computes `steps = rate × 86400 / stepS × dt`, accumulating the fractional remainder. It caps each tick at `min(maxStepsPerCall, 2000)` steps so the worker stays responsive. If the cap bites, the simulation falls behind wall clock. It never takes bigger steps. Rendering rate never changes `stepS`.
- If a step returns ENCOUNTER or NUMERICAL, the worker pauses, sends the last valid `snapshot` with `running: false`, then `halted` with a human-readable message and a restart hint.
- Edits (`reset`, `setMass`, `addPlanet`, `removeBody`) map 1:1 to ABI calls. They are only accepted while paused. While running the reply is `{ ok:false, code:"invalid" }` with "Pause before editing". On success: `edit ok`, then a fresh snapshot at t = 0. On failure: `edit` with the code. The run is unchanged.
- Snapshots are fresh plain objects (structured clone). The renderer and UI never write back.
- Message strings are plain English sentences meant to be shown directly in the UI.

## v1.1 decisions (2026-12-22)
- `pause` stops the timer and immediately sends one snapshot with `running: false`.
- A halted run counts as paused, so edits are accepted. A successful edit clears the halt and sends a fresh t = 0 snapshot.

## v1.2 presets (accepted 2026-12-22; TASK-0007 adds the types to protocol.ts and model.ts, TASK-0006 adds the UI)
- `ready` gains `presets: readonly { id: number; name: string; epochJdTdb: number | null }[]`, read from `lab_preset_*` and `lab_epoch_jd_tdb` after loading each preset once at init. Then reload preset 0.
- New edit command `{ type: "loadPreset"; id: number; preset: number }`. It follows the same rules as other edits (accepted when paused or halted; `edit` reply; then a t = 0 snapshot).
- `Snapshot` gains `preset: number` and `epochJdTdb: number | null`. The UI shows the calendar date as epoch + elapsed (TDB, labelled as such) for epoch presets, and "Synthetic starting phases, no calendar date" for idealized ones.
- Labelling under preset 1: "Initial state: JPL Horizons DE441 vectors at 2026-01-01 TDB (observed)"; positions after t > 0 are "Simulated (Newtonian point masses)"; giant planets, Mars and Pluto carry **system** masses. A mass edit keeps the observed initial positions and velocities and does not recompute velocities. Say so before applying.
- Nova's radius follows the Earth-density rule and changes with its mass (M1a #4). Replace any "fixed radius" copy accordingly.
