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

## v1.3 builder, derived values, encounters (accepted 2026-12-22; TASK-0027)
- `ready` gains `templates: {id, name, minKg, maxKg, defaultKg}[]` and `starKinds: {id, name, minKg, maxKg, defaultKg}[]` from the v1.3/v1.5 exports. The preset list now includes "Empty space".
- New edit commands, with the same rules as other edits: `addStar {id, kind, positionM: Vec3, velocityMS: Vec3}` (z ignored, i.e. 0), `addCompanion {id, kind, host, separationM}`, `addBody {id, template, host, orbitM, massKg: number | null}`, `setState {id, index, positionM, velocityMS}`.
- `Snapshot` gains `runnable: boolean`. Each Body fills `kind`, `teffK`, `luminosityW` and a new `derived: { host: number | null; semiMajorAxisM: number | null; eccentricity: number | null; periodS: number | null; equilibriumK: number | null; habitable: -1 | 0 | 1 | null }` (NaN becomes null). It is computed only for snapshots actually sent (at most 30 Hz).
- New event `{ type: "merged"; merges: { survivor: string; absorbed: string; timeS: number }[] }`, sent before the snapshot in which the merge first appears. Play while not runnable is refused with "Add at least two bodies to run."
- The worker loops `lab_step` within its per-tick budget, honouring `lab_steps_taken < count` without treating it as an error. Only a non-OK status halts.
- **Clarification (from TASK-0028):** `Body.derived.host === null` means "no host": the body is the dominant body (lab_derived field 0 is NaN only for it). Consumers must not treat null as unknown. An invalid snapshot never reaches the UI. **Amended (wasm-v1.16, TASK-0110):** `host === null` with `derived.pair = [i, j]` means the body orbits the pair of stars i and j (a, e, P about their barycentre with combined mass); `host === null` with `pair === null` keeps the dominant-body meaning.

## v1.4 science overlays and builder metadata (accepted 2026-12-22; TASK-0033)
- abi.ts reads defaults from `lab_template_default` / `lab_star_kind_default` (no probing) and `Body.generated` from body field 12 (no name heuristic). The probe helpers and `BUILDER_NAME` are deleted.
- `Snapshot.overlays: Overlays` (always present; empty arrays when nothing applies), computed in the worker for every snapshot it posts:
  ```ts
  type Overlays = {
    hz: { star: number; innerM: number; outerM: number }[];          // stars with finite lab_hz_edges
    roche: { primary: number; satellite: number; fluidM: number; rigidM: number }[];
    lagrange: { primary: number; secondary: number; stable: boolean;
                points: [number, number, number][] }[];               // L1..L5, snapshot frame, metres
  };
  ```
  Pairs are (derived.host, body) for every body with a non-null host. Roche limits: only pairs where the satellite is not a star/black hole. Lagrange: only pairs whose secondary-to-primary mass ratio is ≤ 0.1, and at most 8 pairs (largest secondaries first) to bound the cost. Entries with any NaN are dropped, never sent.
- Labelling rule (renderer): every overlay is drawn as an approximation with an accessible legend. HZ "Kopparapu et al. 2014 conservative habitable zone (estimate)"; Roche "Fluid Roche limit (approximation)", rigid as a fainter ring; Lagrange "L1–L5, circular restricted three-body approximation at the current separation"; unstable L4/L5 (Routh) drawn hollow and announced as "not stable for this mass ratio".

## v1.5 star age (accepted 2026-12-22; TASK-0038)
- Request `{ type: "setStarAge", id, index, ageS }` → the usual `edit` result (a rebuild from t = 0, like every edit; wasm-v1.7 `lab_set_star_age`). INVALID gives a readable reason: "Only generated main-sequence stars can be aged", "Older than this star's main-sequence lifetime (N Gyr)", and so on.
- Body gains `ageS: number | null` (field 13), `msLifetimeS: number | null` (field 14), and `endState: "whiteDwarf" | "whiteDwarfOrNeutronStar" | "neutronStar" | "neutronStarOrBlackHole" | null` (lab_end_state 1–4; 0 → null).
- An `edit` result after setMass or a step with merges carries `ageClamped?: "clamped" | "reset"` from lab_star_age_clamped (omitted when 0), which the UI announces.
- Stellar provenance gains "evolved" (derived field 8 = 2).
- Scenario v2 gains the edit `{ type: "setStarAge", name, ageS }` (TASK-0038 extends the codec).
- Clarification (TASK-0038): after a step, `ageClamped` rides on the `merged` event (a step's only per-merge message); after setMass it rides on the `edit` ok result.

## v1.6 replaceStar (accepted 2026-12-22; TASK-0044)
- Request `{ type: "replaceStar", id, index, kind }` → the usual edit result (wasm-v1.9). Scenario v2 edit `{ type: "replaceStar", name, kind }`.

## v1.7 fast time (accepted 2026-12-22; TASK-0047)
- Rates become `RATES_DAYS_PER_S = [1, 5, 20, 60, 365.25, 3652.5, 36525, 365250, 3652500, 36525000, 365250000]`, i.e. up to 1 Myr/s. `Rate` stays the union of these literals.
- The worker picks h per rate: the smallest h from a ladder (3600 s, 6 h, 1 d, 5 d, 30 d) such that the steps needed per frame fit a frame budget of about 8 ms of measured wall time. If the guard throws ENCOUNTER at the chosen h, the worker retries that frame at the next lower h before reporting a halt, and stays there for 10 s of wall time.
- The snapshot reports `achievedDaysPerS` (moving average over 1 s) and `stepS`. A new `limit` field explains why the achieved rate falls short, one of `"budget"` (compute-limited) or `"encounter"` (h lowered for a close pass), or null. The UI must show "requested X, achieving Y" when Y < 0.9 X, with the reason in words: "limited by the shortest orbit (Moon, 27 d)" is computed from derived periods, i.e. the body with the smallest period.
- Labelling: at h > 3600 s the inspector diagnostics show the step size and say "larger steps: energy drift grows; see diagnostics".
- v1.7 accepted deviations (TASK-0047): the per-tick 2000-step cap is replaced by a 25 ms tick wall-time budget (8 ms is only the target for choosing h; a 5,000,000-step sanity cap remains); every edit resets h to 3600 s and the worker re-chooses on the next tick; `achievedDaysPerS` is null while paused and for 0.5 s after play or a rate change; `limit` is null for an unexplained shortfall (e.g. a throttled background tab); the shortest orbit is named only when its period is under about 5.2 years, otherwise "limited by computing speed". Measured ceilings are recorded in docs/SCIENCE.md (Fast time).
