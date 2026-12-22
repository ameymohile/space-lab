# TASK-0011 Solar System epoch preset from JPL Horizons
In review. Owner: **Codex** contributor "data", taken over by **Claude** (Opus 5.5 subagent) on 2026-12-22 after Codex hit its usage limit mid-task (WIP commit 4d2b6c0). Supervisor: Claude orchestrator. Branch task/0011-horizons, worktree .tools/0011-horizons, listed base 4eac816. Sole writer Codex data starts at f9c3455, the assignment and v1.2 contract commit on that base.
**Value.** Learners start from where the planets actually were, not idealized circles. This begins M1b.
**Contract.** docs/contracts/wasm-v1.md v1.2 additions (binding). Keep preset 0 behaviour and every existing export unchanged.
**Allowed paths.** crates/simulation-wasm/**, docs/DATA_SOURCES.md, scripts/data/** (an optional reproducible fetch script, never run at build or runtime), this file.
## Acceptance
- [x] Retrieve Horizons vectors (VECTORS, CENTER=@0 solar system barycenter, REF_PLANE=ECLIPTIC, REF_SYSTEM=ICRF, OUT_UNITS=KM-S, a single epoch such as 2026-Jan-01 00:00 TDB) for the Sun, 199, 299, 399, 301, 499, 599, 699, 799, 899 and 999 (Pluto). Use the Horizons API (https://ssd.jpl.nasa.gov/api/horizons.api) if reachable. Record the exact query, retrieval date, ephemeris version (DE440/441) and units in DATA_SOURCES.md. If unreachable, **stop and report**; never invent vectors.
- [x] GM and radii for the added bodies are cited from JPL SSD as in TASK-0005.
- [x] Moon–Earth stability at 3600 s: compute and record the local-phase margin. The core's limit is 0.1.
- [x] Native tests: the preset loads; momentum ≈ 0 after re-zeroing; after 1 simulated year (8766 steps) Earth's heliocentric distance stays in [0.98, 1.02] au and the Moon stays within 3.4e8–4.2e8 m of Earth; mass-edit semantics keep the initial positions; switching presets is atomic; and a **Horizons regression**: integrate preset 1 for 30 days and compare to a second Horizons fetch at epoch+30 d for the planets (store those vectors as a test fixture). Justify the residual bound (expect it to be dominated by omitted bodies/relativity; record the actual residuals).
- [x] Pass fmt, clippy -D warnings, cargo test --workspace, and node scripts/build-wasm.mjs.
- [x] (Added at takeover) Fix review M1a #4: Nova's radius follows the Earth-density rule on mass edits; direct creation equals edit-to-same-mass.

## Contributor report, 2026-12-22

### Files and decisions

- `crates/simulation-wasm/src/lab.rs` and `src/lib.rs` implement the five v1.2 exports and atomic replacement. Preset 0 is named “Inner System (idealized)” and remains the startup default. Reset restores the selected preset. Unknown names return 0/0.
- `crates/simulation-wasm/src/horizons.rs` stores the JD 2461041.5 TDB vectors. The order is Sun, Mercury through Neptune, Moon, Pluto. Catalog mass edits preserve heliocentric epoch positions and velocities and recenter the edited system. Nova takes the pre-insertion count plus one as its fixed phase slot in preset 1.
- `crates/simulation-wasm/tests/horizons.rs` and `tests/fixtures/day30.rs` check the January 31 vectors independently, plus hourly ranges, edits, metadata and rollback.
- `scripts/data/horizons.mjs` converts saved API responses manually. `docs/DATA_SOURCES.md` records the exact fetch loop, target sources, conversion, GM choices, tolerances and measurements. This task records the handoff. No dependency changes. Local raw responses and `apps/web/public/lab.wasm` are ignored.

### Commands and outcomes

`git status -sb` showed a clean task/0011-horizons initially. `git log -5 --oneline` and `git diff --stat 4eac816..HEAD` confirmed that only the contract and assignments intervened.

The initial probe exited 6 on sandbox DNS and returned a valid DE441 Sun state on the approved network retry.

```sh
curl -fsS --max-time 30 'https://ssd.jpl.nasa.gov/api/horizons.api?format=text&COMMAND=10&OBJ_DATA=NO&EPHEM_TYPE=VECTORS&CENTER=%400&TLIST=2461041.5&TIME_TYPE=TDB&REF_PLANE=ECLIPTIC&REF_SYSTEM=ICRF&OUT_UNITS=KM-S&VEC_TABLE=2&VEC_CORR=NONE&CSV_FORMAT=YES'
```

The exact two-epoch curl loop in [DATA_SOURCES.md](../DATA_SOURCES.md#ephemeris-data) exited 0 with all 22 vectors. `node scripts/data/horizons.mjs` exited 0 and validated both sets. A preliminary Python Verlet calculation on the raw SSB vectors informed the budgets. The committed Rust regression below measures heliocentric residuals.

```sh
export RUSTUP_HOME=/Users/amey/Documents/Projects/space-lab/.tools/rustup CARGO_HOME=/Users/amey/Documents/Projects/space-lab/.tools/cargo PATH=/Users/amey/Documents/Projects/space-lab/.tools/cargo/bin:$PATH
```

- `cargo test --workspace --quiet` before changes passed 28 tests with one ignored.
- `cargo fmt -p simulation-wasm` exited 0. `cargo test -p simulation-wasm --quiet` passed all 16 existing adapter tests before adding the new suite.
- `cargo test -p simulation-wasm --test horizons -- --nocapture` and `cargo test -p simulation-wasm --test horizons -- --nocapture --test-threads=1` each passed all five new tests. Peak Moon phase was 0.0107368, leaving 0.0892632 rad. Earth stayed within 0.983302–1.016645 au and the Moon within 356644–406443 km of Earth.
- `cargo fmt --check` and `cargo clippy --workspace --all-targets -- -D warnings` both exited 0.
- `cargo test --workspace` passed 33 tests, 0 failed, 1 ignored. `cargo test --workspace --release -- --ignored --nocapture` passed the remaining core millennium test.
- `node scripts/build-wasm.mjs` exited 0 and wrote 53544 bytes. The following check printed “Wasm preset smoke passed” and exited 0.

```sh
node --input-type=module <<'JS'
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const {module, instance: {exports: w}} = await WebAssembly.instantiate(readFileSync('apps/web/public/lab.wasm'));
assert.deepEqual(WebAssembly.Module.imports(module), []);
assert.equal(w.lab_preset_count(), 2);
const name = id => new TextDecoder().decode(new Uint8Array(w.memory.buffer, w.lab_preset_name_ptr(id), w.lab_preset_name_len(id)));
assert.deepEqual([name(0), name(1)], ['Inner System (idealized)', 'Solar System (JPL Horizons)']);
assert.equal(w.lab_reset(), 0);
assert.equal(w.lab_body_count(), 5);
assert.equal(w.lab_load_preset(1), 0);
assert.equal(w.lab_body_count(), 11);
assert.equal(w.lab_epoch_jd_tdb(), 2461041.5);
assert.equal(w.lab_step(8766), 0);
assert.equal(w.lab_load_preset(2), 1);
assert.equal(w.lab_elapsed_s(), 31557600);
assert.equal(w.lab_reset(), 0);
assert.equal(w.lab_body_count(), 11);
assert.equal(w.lab_elapsed_s(), 0);
console.log("Wasm preset smoke passed");
JS
```

### Limitations and next steps

Only the Earth–Moon pair resolves a satellite. The other systems use system GM at the primary center. After 30 days Earth's heliocentric position differed from Horizons by 7.70 km and Pluto's by 64981 km. Halving the timestep reduced Earth's error to 1.99 km and barely changed Pluto's. The thresholds cover this particular experiment only.

Claude Code owns review and integration. Worker and UI wiring, including the epoch, system-mass labels and edit explanation, are outside this assignment. Browser behavior was not tested.

## Takeover report (Claude, 2026-12-22)

Codex's work was committed unverified as WIP 4d2b6c0. Claude finished and verified it.

- **Data re-verified.** All 22 vectors were re-fetched independently into a scratch directory with the exact curl loop in DATA_SOURCES.md (both JDs; COMMAND 10, 199, 299, 399, 301, 499, 599, 699, 799, 899, 999). Running `scripts/data/horizons.mjs` on them regenerated `src/horizons.rs` and `tests/fixtures/day30.rs` **byte-identical** to the WIP. The headers give API version 1.2 and DE441 for center 0. The added GM values (astro_par) and mean radii (planets/phys_par: 69911 ± 6, 58232 ± 6, 25362 ± 7, 24622 ± 19, 1188.3 ± 1.6 km; sats/phys_par Moon 1737.4 km) were checked against the live pages.
- **Residual justification.** Fetched barycenters 5–9 at the epoch. The reflex |Δv| × 30 d predicts each outer-planet residual to within 6 % (table in DATA_SOURCES.md).
- **M1a #4.** `Lab::set_mass` recomputes the radius of a non-catalog body (Nova) with `nova_radius_m`. New test `nova_radius_is_independent_of_edit_history` (tests/lab.rs) checks both presets: edit to 8 M⊕ after creating at 1 M⊕ is bit-identical to direct creation at 8 M⊕, and the radius is 2 R⊕. Catalog radii are unchanged by catalog mass edits.
- **Commands (actual).** `cargo fmt --check` 0. `cargo clippy --workspace --all-targets -- -D warnings` 0. `cargo test --workspace` 0 (34 passed, 1 ignored). `node scripts/build-wasm.mjs` 0 (53592 bytes). The Wasm smoke above, extended with Nova add and edit-radius checks, passed.
- **Residuals unchanged** from the contributor table: Earth 7.70 km and Pluto 64981 km at h = 3600 s.
- **Open.** The UI must label the epoch, system masses and the edit semantics (TASK-0006/worker). Nova's radius exception needs a UI explanation (the review's M1a #4 UI half). Browser behaviour was not tested.
