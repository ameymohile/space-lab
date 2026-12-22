# TASK-0110: report a circumbinary body's host as the pair (TASK-0103 contract proposal)
Base: 45af01d. Sole writer: Claude "pair". Branch task/0110-circumbinary-host, worktree .tools/0110-circumbinary-host.
Accepted in principle (orchestrator, 2026-12-22): when a body's Hill-sphere host rule finds no single star but it is bound to a two-star pair (negative two-body energy about the pair's barycentre with combined mass), lab_derived reports the host as the pair, with osculating elements about the barycentre and combined mass. Write the exact ABI amendment as wasm-v1.16 in docs/contracts/wasm-v1.md (how "pair" is encoded so older UI fails safe; field layout unchanged if possible, e.g. host index sentinel plus the two star indices). Keep physics in Rust.
- UI: "Bodies you added", Readout and Compare name the host "Star 1 and Star 2 (both stars)" and use barycentric distance; TASK-0101 host-chain distance logic follows the new host.
- Tests: Rust unit tests (4 au circumbinary planet → pair host, a ≈ 4 au, period from combined mass; S-type planet → single star; unbound → none); ABI test; browser test via builder circumbinary placement.
Files: crates/**, apps/web/public/lab.wasm (scripts/build-wasm.mjs), apps/web/src/sim/** , apps/web/src/ui/{Builder.tsx,Readout.tsx,Compare.tsx}, docs/contracts/wasm-v1.md, tests, this file. Not App.tsx/Transport/styles/education (TASK-0109), not Library/replay/persistence/useSim (TASK-0108). Failing-before tests. Full gate; one commit; no push.

## Outcome (Claude "pair", 2026-12-22)
Amendment **wasm-v1.16** is in docs/contracts/wasm-v1.md. The v1.3 field list now points to it. The `lab_derived` layout is unchanged. When a body orbits a star pair:
- field 0 is the sentinel **−1**;
- fields 1–3 are the osculating a, e and P about the pair's barycentre, with μ = G(m + M₁ + M₂);
- the new fields **10 and 11** hold the two star indices, ascending (NaN otherwise).

The pair is the Hill host h plus the star or black hole c nearest to h, used only when all four conditions hold: (1) h is a star; (2) h and c are mutually bound; (3) the body is farther than the h–c separation from both h and the barycentre, so S-type orbits are excluded; (4) the body has negative energy about the barycentre. In every other case, including unbound bodies, v1.5 applies unchanged.

**Why −1 and not NaN:** NaN already means "dominant body". A pre-v1.16 UI would read NaN as "None: this is the dominant body" and show barycentric a and P with no host named. −1 falls outside every older validator's [0, n) host range, so an older UI rejects the snapshot visibly and never names one star as the host.

### Files
- `crates/simulation-wasm/src/lab.rs`: `pair_host`, `pair_body`, `PAIR_HOST`, and fields 0–3 and 10–11 in `derived`.
- `crates/simulation-wasm/tests/circumbinary.rs` (new).
- `apps/web/src/sim/abi.ts`: reads fields 10–11 and maps the sentinel to `derived.host = null` plus `derived.pair = [i, j]`. `validPair` requires distinct, ascending star indices with `host === null`, and treats a missing pair as null.
- `apps/web/src/model.ts`: the `DerivedValues.pair` type. This file is **outside the listed set**. It is the one-line shared type the snapshot needs, and no parallel task touches it.
- `apps/web/src/ui/Compare.tsx`: `hostReference`, `pairOf` and `pairName`. The TASK-0101 chain walk now stops at the first pair host and measures from the pair's mass-weighted barycentre, so a moon of a circumbinary planet is measured from the pair as well. The single-star path still uses `referenceBody`.
- `apps/web/src/ui/Readout.tsx`:
  - Host row: "Star 1 and Star 2 (both stars)", with an explanation.
  - Distance row: "Distance from Star 1 and Star 2 (both stars) now … from their centre of mass".
  - Period: "around Star 1 and Star 2 (both stars)".
  - Unbound text names the pair.
- `apps/web/src/ui/Builder.tsx` "Bodies you added": "orbits Star 1 and Star 2 (both stars), a 4 au, period 2,066 days"; the hint mentions the centre of mass.
- Tests: `tests/e2e/abi-wasm.mjs` (new v1.16 test), `tests/e2e/builder.mjs` (new TASK-0110 step), and `tests/e2e/worker-unit.mjs` (two expected objects gain `pair: null`).
- This file.

No App.tsx, Transport, styles, education, Library, replay, persistence or useSim changes. Determinism and the golden fixtures are untouched: `lab_derived` is display only, and every earlier Rust test passes unchanged.

### Evidence
Logs are in the scratchpad (`0110/`).
- **Rust, failing before** (new tests, old lab.rs): 2 of 5 fail.
  - `a_circumbinary_planet_orbits_the_pair`: field 0 was 0.0, not −1.
  - `the_abi_passes_the_pair_through`: same failure.
  - The S-type, unbound and single-star tests pass before and after. They are guards that the old behaviour is kept.
- **Rust after:** 5/5 pass.
  - a = 4 au to 1e-9; P = 2π√(a³/μ) to 1e-9 (≈ 2,066 d).
  - Still the pair after 200 days of N-body, with a within 3 % (quadrupole order (a_bin/r)²).
  - S-type planets around each star keep host 0 or 1, and fields 10–11 are NaN.
  - An unbound body (1.5 × circular speed) keeps Hill host 0, and fields 1–3 and 10–11 are NaN.
  - The Solar System preset never reports a pair.
- **Node ABI, failing before** (old lab.wasm, new abi-wasm.mjs): "v1.16: a circumbinary planet reports the pair as host; an older reader fails safe" fails, 29 pass and 1 fails. **After:** 30/30. This includes the older-reader check: a snapshot with host −1 and no `pair` is rejected by the validator. Bad pairs ([0, 2], descending, or with a host as well) are also rejected.
- **Browser, failing before** (old wasm and UI, new builder.mjs): the TASK-0110 step fails with `built list: Earth 1 not bound to a host (no period)`. That is a second, worse symptom than the 6.02 au TASK-0103 saw, because at this phase the single-star energy about Star 1 is positive. **After:** the builder suite passes 12/12, including:
  - built list a 4.00 au and period ≈ 2,066 d;
  - Readout host "Star 1 and Star 2 (both stars)", distance 4.000 AU "from their centre of mass", and period "around Star 1 and Star 2 (both stars)";
  - the Compare row at 4.00x from the pair.

  The compare and readout suites also pass with no failures.

### Gate
`node scripts/check.mjs --require-browser` passed: 23 passed, 0 failed, 0 skipped. That includes cargo fmt, clippy, cargo test, tsc, biome, the mock-ABI worker, abi.ts against lab.wasm, STATE-M1c, vite build and e2e smoke in Chrome (206.9 s, with the new builder step). The first gate run failed one step: worker-unit's exact `derived` objects lacked `pair: null`. That test is updated. No push.

### Open issues
1. worker-v1.md, clarification TASK-0028, still says `derived.host === null` means only "dominant body". The suggested text is in wasm-v1.16. The orchestrator owns that contract.
2. Phase flicker close to the pair, about 1–1.5 separations from it (wasm-v1.16 "Known edge"). Stable circumbinary orbits (≳ 2–4 separations, Holman & Wiegert 1999) are steady.
3. Consumers outside this task's files read only `derived.host`, so they treat a circumbinary body as hostless. These are format.ts `referenceBody`, builderFlow `starOf`/`defaultHost`, Graphs and graphData, scene/scale.ts, overlays and Transport's SelectionSummary through `compareRow`. That is safe (no wrong star is named), but it is incomplete. For example, an orbit-overlay ellipse about the barycentre, and the scene's host chain, do not know about the pair yet. `compareRow` (used by Transport) already follows the pair.
4. Compare's mixed-reference column heading still says "Distance from host star", and the per-row note names the pair.
