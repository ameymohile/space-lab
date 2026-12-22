# TASK-0059 Wormholes, clearly labelled Hypothetical (brief later layer 5)
Assigned. Owner: Claude "wormhole". Branch task/0059-wormholes, worktree .tools/0059-wormholes, base 796ae3a.
**Allowed:** crates/relativity/src/wormhole.rs (new) plus additive lines in its lib.rs, crates/relativity/tests/wormhole.rs, crates/simulation-wasm/src/wormhole.rs (new, `wh_*` stateless exports) plus additive lines in lib.rs (TASK-0057 adds galaxy.rs in parallel, so lib.rs only gets mod/export lines), apps/web/src/wormhole/** (new page with its own worker, modelled on relativity/), main.tsx (one ROUTES entry), ui/LabsNav.tsx (one link; TASK-0058 also adds one, so keep them in step), apps/web/src/education/** (new entries), docs/models/RELATIVITY.md (a new Wormholes section), tests/e2e/wormhole.mjs plus wormhole-unit.mjs, one smoke line and one check.mjs gate entry, this file.
## Spec (orchestrator decisions)
- The model is the Ellis (Ellis–Bronnikov) traversable wormhole, ds² = −dt² + dl² + (b₀² + l²) dΩ², the zero-tidal-force Morris–Thorne example (Morris & Thorne 1988, Am. J. Phys. 56, 395; Ellis 1973). Verify the citations with the web-fetch agent.
- It is labelled at every point of use "Hypothetical: requires exotic matter (negative energy density) that has never been observed; no evidence that traversable wormholes exist." It is visually distinct from the black hole lab, with a "Hypothetical" tag next to every number.
- Physics in Rust: null geodesics in the equatorial plane (the conserved impact parameter b; a ray with |b| < b₀ passes through the throat into the other universe, a ray with |b| > b₀ turns back at l where b₀² + l² = b²). Deflection angle by numerical integration with an error estimate, plus a closed form if one exists (cite it). Exports: `wh_deflection(b0, b, side_out)` and `wh_crosses(b0, b)`, plus the throat circumference and the travel time for a radial traveller at speed v (proper distance between l = ±L).
- Page: a lensing view (shader, as in the black hole lab per ADR-0003: a deflection table from Rust, and two procedural skies labelled art, "this side" and "the other side", seen through the throat), a throat-size control, a "trip" section (travel time and the tidal acceleration, which is zero radially for this metric; explain why it is a convenient idealisation), and an embedding-diagram SVG with a table alternative. Keyboard-first, WCAG 2.2 AA, reduced motion.
## Acceptance
- [x] Rust tests: crossing iff |b| < b₀; the turning point; the deflection tends to 0 as b → ∞ (compare with the weak-field asymptotic if you can derive or cite one); NaN on invalid input.
- [x] Unit gate against lab.wasm; e2e (the page, the labels, the controls, axe, no console errors, the nav link).
- [x] `node scripts/check.mjs --require-browser` passes (see Evidence).

## Result (Claude "wormhole", 2026-12-22)
Status: ready for review. Sole writer: Claude "wormhole".

### Built
- `crates/relativity/src/wormhole.rs` is `pub mod wormhole`. Every output has the new `Classification::Hypothetical`, added to lib.rs. `trace_ray` integrates the null geodesic numerically with an error estimate: a trapezoid rule in s after l = l_t cosh s or l = √(b₀² − b²) sinh s, plus a cancellation-free integrand for α on this side. `closed_form_deflection_rad` gives 2K(b₀/b) − π (Nakajima & Asada 2012, eq. 9) and 2(b/b₀)K(b/b₀) − π through the throat (derived). Also: `weak_field_deflection_rad` (π/4)(b₀/b)² (their eq. 14), `crosses_throat`, `turning_point_m`, `throat_circumference_m`, `areal_radius_m`, `embedding_height_m` (catenoid), `trip_time_static_s` 2L/v, `trip_time_traveller_s` 2L/(γv), `radial_tidal_acceleration` (0) and `lateral_tidal_acceleration` γ²v²b₀²L/r⁴. The lateral tide was added so the "zero tide" claim is not overstated.
- `crates/simulation-wasm/src/wormhole.rs` has the `wh_*` exports: `wh_crosses`, `wh_turning_point`, `wh_deflection(b0, b, side_out)`, `wh_deflection_error`, `wh_throat_circumference`, `wh_radius`, `wh_embedding_z`, `wh_trip_time`, `wh_trip_proper_time`, `wh_radial_tidal` and `wh_lateral_tidal`. Encodings are in RELATIVITY.md: side_out is 0 or 1 and must match the ray's fate, otherwise NaN; a crossing ray has turning point +∞.
- The page is `apps/web/src/wormhole/`: its own worker and engine, a shader with two procedural skies labelled art, a throat-size control, observer distance, the embedding SVG with a table alternative, and a trip section with travel times, radial (0) and lateral tides, and the idealisation explained. The verbatim Hypothetical sentence appears in the banner and in each of the three sections, and every readout carries a "Hypothetical" tag. A violet dashed theme keeps it distinct from the black hole lab. There is no animation loop, so reduced motion is respected.
- Also: route `#/wormhole` in main.tsx, a "Wormholes (hypothetical)" link in LabsNav (placed last, `LabId` "wormhole"), education entries `ellis-wormhole`, `wormhole-lensing` and `wormhole-travel` (classification "hypothetical"), a RELATIVITY.md "Wormholes (hypothetical)" section, the `wormhole-unit` gate in check.mjs, and `tests/e2e/wormhole.mjs` (9 steps) wired into smoke.mjs.

### Citations
These were checked on Crossref and arXiv by the web-fetch agent on 2026-12-22:
- Morris & Thorne, AJP 56(5), 395–412, doi:10.1119/1.15620: verified.
- Nakajima & Asada, PRD 85, 107501, arXiv:1204.3710: verified. Eq. 9 is α = 2K(k) − π with k = a/b, and eq. 14 is the weak-field series. Read on the arXiv v1 HTML.
- Chetouani & Clément, GRG 16(2), 111–119, doi:10.1007/BF00762440: verified.
- Tsukamoto, Harada & Yajima, PRD 86, 104062, arXiv:1207.0047: verified.
- Ellis, J. Math. Phys. 14, 104, doi:10.1063/1.1666161: corroborated by citing records only. Crossref returned 429 and the title was not confirmed, so the title is not quoted.
- Bronnikov, Acta Phys. Pol. B4, 251: seen in a citing reference list only. It is named in the text, not linked.
- Visser 1995 was not used.

### Evidence
- `cargo test -p relativity --test wormhole`: 9 passed. Integral vs closed form within the estimate on 30 rays from b/b₀ = 1e-6 to 1e6. Worst estimate 2.37e-12 rad. α(2b₀) = 2K(½) − π to 1e-14.
- `node tests/e2e/wormhole-unit.mjs --report`: 9 passed.
  - 2000 seeded rays: worst |engine − independent AGM closed form| 6.0e-14 rad, worst estimate 2.39e-12 rad.
  - Table: α from 12.753 rad (q = 1 + 1e-6) to 7.854e-9 rad (q = 1e4). Sweep from 15.895 rad to 0.
  - Shader interpolation: max rel 9.2e-5 on this side and max abs 2.8e-4 rad on the other side.
- e2e (`tests/e2e/wormhole.mjs`): 9 of 9 PASS, run alone against the build. The checks:
  - b₀ = 1 km at 3 b₀: circumference 6,283 m, throat angular diameter 36.9° = 2 asin(1/√10).
  - The centre pixel shows the other side's beacon and a corner shows this side's sky.
  - Keyboard slider.
  - Table: r = 1000 m and 5099 m, z = ±2.312 b₀.
  - 0.6c over 2 km: 11.12 µs on static clocks and ×0.8 for the traveller, radial tide 0, lateral tide 1.011e11 m/s² at the throat and ¼ of that at l = b₀.
  - axe: 0 violations. Nav link from the black hole lab works by keyboard. No console errors.
- `node scripts/check.mjs --require-browser`: 18 passed, 0 failed, 0 skipped before the merge. After merging task/0001-lab (0f3c7e8, galaxy page) and adding the wormhole line to the nav.mjs LABS table: 20 passed, 0 failed, 0 skipped, e2e smoke 87.9 s.

### Open
- docs/contracts/wasm-v1.md does not list the `wh_*` exports (the file is not in my allowed list). Please add a stateless "wormhole (TASK-0059)" block, or point at RELATIVITY.md "Wormhole adapter".
- The RELATIVITY.md "Not modelled" line still says wormholes are out of scope. My new section says it supersedes that line; please trim the line when integrating.
- task/0001-lab is merged in. Both sides are kept in main.tsx, LabsNav (galaxies, then wormhole), education/index.ts, smoke.mjs and check.mjs. nav.mjs has one new LABS line, and its tour now covers six labs.
- The lensing uses distant-observer (thin-lens) geometry. The page labels it qualitative near the throat (it allows l ≥ 3 b₀). A finite-observer trace would need an extra export.
- There are no adapter tests in crates/simulation-wasm/tests (not in my allowed list). The ABI encodings are covered by the wormhole-unit gate instead.
