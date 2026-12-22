# TASK-0027 Worker and protocol for builder, derived values and merges (worker-v1.3)
Done (awaiting review). Owner: Claude "runtime2". Branch task/0027-worker-builder, worktree .tools/0027-worker-builder, base 6c19339.
**Contract:** worker-v1.md v1.3; wasm-v1.md v1.3–v1.5. **Allowed:** apps/web/src/sim/**, apps/web/src/model.ts (add the Body.derived type and Snapshot.runnable; keep the existing fields), tests/e2e/worker-unit.mjs, tests/e2e/abi-wasm.mjs, this file. Not the UI.
## Acceptance
- [x] Types, abi wrappers for every v1.3/v1.4 export (wrap lab_star_kind_limit only if present, since the v1.5 adapter work is landing in parallel; otherwise fall back to NaN → null limits), worker command handling, the merged event, derived fields, and the steps-taken loop.
- [x] Tests: worker-unit (mock) for every command and the merged event; abi-wasm against the real lab.wasm (build with node scripts/build-wasm.mjs): an empty preset isn't runnable; add Sun-like plus a super-Earth makes it runnable; derived values for Earth in preset 1 are plausible; a head-on builder pair merges and produces the merged event; budget-limited calls loop.
- [x] npm run check -- --require-browser passes (the existing UI must still typecheck and work; fill every new field).

## Result (2026-12-22)
Merged task/0001-lab (5c46ff8, wasm-v1.5) into this branch first, per the orchestrator, then rebuilt lab.wasm.

**Protocol and types**
- `protocol.ts`: `BuilderOption {id, name, minKg, maxKg, defaultKg}` is used for both `ready.templates` and `ready.starKinds`. `Merge {survivor, absorbed, timeS}`. New commands `addStar`, `addCompanion`, `addBody` (`massKg: number | null`) and `setState`. New event `merged`. `halted` with code `notReady` now also means "play refused, or stopped, because fewer than two bodies remain".
- `model.ts`: `Body.kind`, `teffK` and `luminosityW` are now required. New `Body.stellarProvenance: "observed" | "zeroAgeFit" | null` (derived field 8, v1.5) and `Body.derived: DerivedValues`. New `Snapshot.runnable`.
- `abi.ts` wraps every v1.3–v1.5 export, including `lab_star_kind_limit` (required, with no fallback) and the substep statistics (`Lab.substeps()`). `asLabExports` requires them all.

**Decisions to review**
1. **Defaults have no export.** `defaultKg` is read by building each template or star kind once in the empty preset at init and reading its field 9 (catalog mass = the default). Preset 0 is then reloaded, the same pattern `listPresets` uses. A dedicated `lab_template_default` export would be cleaner.
2. **Drift ratios over a zero baseline.** Momentum and angular drift are mapped to NaN when non-finite. Bodies starting at rest give Σm|v|₀ = 0, and a purely radial approach gives L₀ = 0, so those ratios are undefined, not corrupt. Energy drift stays strictly finite while runnable (M1a-9 is unchanged). Body states and masses are still checked strictly. The UI's `Sci` already shows a dash for NaN.
3. **`generated`** is also true for builder bodies, detected by the contract's "<Template> N" / "Star N" naming, because templates 0–9 carry a catalog mass. An explicit "builder" body field in the ABI would be more robust.
4. **Snapshot validation**: 0–16 bodies, at least 2 when runnable, a known kind, derived host an integer index in range or null, habitable in {-1, 0, 1, null}, stellar values null or positive. Otherwise NaN becomes null.
5. **Steps-taken loop.** The worker keeps calling `lab_step` with the remaining planned steps until they are all taken, a call takes 0, the system stops being runnable, a non-OK status comes back, or `TICK_BUDGET_MS` = 25 ms of wall clock passes. The rest is dropped, as with the existing cap: the run falls behind wall clock. Merges from every call in the tick go out in one `merged` event before the tick's snapshot.
6. **A merge down to one body** stops the run like a pause: a `merged` event, then a paused snapshot, then `halted` with code `notReady`. No halt is latched, so the next edit is accepted, and play stays refused until the system is runnable.
7. **One line outside my allowed paths**: `ui/useSim.ts` gained `case "merged": return state;`, because the reducer's exhaustive switch otherwise fails tsc. The merge notice in the UI belongs to a UI task.

**Evidence**
- `node tests/e2e/worker-unit.mjs`: 48/48. That is 33 existing plus 15 new, covering every builder command (ok and refusal paths, and refusal while running), the merged event's order, a merge to one body, the work-budget loop ([47, 37, 27, 17, 7]), the time-budget cut with no catch-up, a failure mid-loop, derived null mapping, bad kind or host, and undefined drift ratios.
- `node tests/e2e/abi-wasm.mjs`: 20/20 against the real lab.wasm (129,754 bytes), including 7 new tests:
  - Empty space is listed and not runnable.
  - A Sun-like star plus a super-Earth is runnable, with a ≈ 1 au, e ≈ 0 and a plausible T_eq.
  - Earth in preset 1: host Sun, a within 2% of 1 au, e < 0.03, period within 2% of 365.256 d, T_eq 245–265 K, habitable 0.
  - The Moon's host is Earth and its period is about 27.3 d.
  - The Sun is "observed" at 5772 K.
  - Preset 1 at 20,000 steps returns early, and looping completes 40,000.
  - A head-on star pair merges, and the real worker emits merged, then a paused snapshot, then the notice.
- `npm run check -- --require-browser`: 13 passed, 0 failed, 0 skipped.
- Manual Chrome probe (scratch script): selecting Empty space shows "No bodies to display", Play shows "Add at least two bodies to run.", and there are no console errors.

**Open**
- The UI's halted copy ("Run halted… last valid state. Reset…") reads oddly for the notReady refusal. That is for a UI task.
- No UI yet for `merged`, `derived` or the builder commands.
- An exactly radial two-body setup now shows NaN angular drift instead of halting.
