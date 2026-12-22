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
