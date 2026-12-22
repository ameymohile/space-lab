# TASK-0053 science and Rust cross-review (M1c, overnight work)
Reviewer: Claude "codex-sci", covering for Codex (usage limit). Branch review/0053-codex-sci at 77601b9. Read-only for product code.
Status: H1, M1, L1, L2 fixed in TASK-0064 (branch task/0064-science-fixes); L3 fixed by the orchestrator (wasm-v1.md review clarifications, RELATIVITY.md adapter line).
Scope: commits since 928395b touching crates/**, docs/models/**, docs/SCIENCE.md, docs/DATA_SOURCES.md: astro-models evolution and tides (0029), adapter v1.3–v1.13 (0021, 0032, 0034, 0041, 0043, 0047, 0048, 0057, 0059) and the relativity crate (0036, 0059).

## Gates (run here, 2026-12-22)
- `cargo fmt --all -- --check`: clean.
- `cargo clippy --workspace --all-targets -- -D warnings`: clean.
- `cargo test --workspace`: all suites pass (2 ignored). No failures.

Scratch checks are in /private/tmp/claude-501/s/519490341426/scratchpad/rev-sci/chk (a small crate that uses `simulation_wasm::Lab` and `galaxy` by path). Outside sources were read with the web-fetch agent: the NSSDCA fact sheets (Bond albedos), and arXiv:1807.06209v4 HTML Table 2.

## Findings

### High
**H1. T_eq (`lab_derived` field 4) uses a stellar radius that doesn't match the star's L and T_eff. Displayed values are 21–48% off.**
`equilibrium_temperature` (crates/simulation-wasm/src/lab.rs:1498–1518) passes the star's dynamical radius `states[j].radius_m` and its model T_eff to `equilibrium_temperature_k`, which computes T★√(R★/d). That is only the flux L/(4πd²) when R★ = √(L/4πσT★⁴). Three paths break that:
1. A non-builder Sun's mass is edited (presets 0 and 1, the most common edit). The radius stays the observed R☉ ("Catalog radii are observations and stay fixed", lab.rs:633–634). L and T_eff switch to the ZAMS fit at the new mass (`zero_age_light`, lab.rs:669–691).
2. A star is replaced with kind 4 at a mass other than 1 M☉ (`star_model` PRESENT_SUN always returns R☉, lab.rs:375–379).
3. A star survives a merge. The radius becomes core's volume sum (simulation-core lib.rs:277; lab.rs:1322), while L and T_eff follow the model at the new mass.
Measured with Earth (A = 0.294, f = ¼). "From L" means [L(1−A)/(16πσd²)]^¼ with the adapter's own field 6:

| Scene | R_body / R_SB | T_eq (lab) | T_eq from L |
|---|---|---|---|
| Preset 0, Sun × 0.5 | 2.18 | 166.17 K | 112.55 K |
| Preset 0, Sun × 2 | 0.621 | 401.43 K | 509.39 K |
| Preset 1, Sun × 2 | 0.621 | 404.82 K | 513.69 K |
| Builder Sun-like star set to 2 M☉, then replaced with kind 4 | 0.621 | 401.43 K | 509.39 K (509.39 before the replace) |
| Two 1 M☉ ZAMS stars merged (planet at 2 au) | 0.695 | 298.99 K | ≈ 358 K |

The unedited presets are exact (R_SB = R☉ to 4 digits, T_eq 255.13 K both ways), which is why the existing tests (builder.rs:363–442, aging.rs:77–97, 288) pass. None of them edits a catalog Sun's mass or merges stars before reading field 4. The same scene is also self-inconsistent: field 5 (HZ status) uses L directly (lab.rs:1521–1533), and fields 1, 6 and 7 together break L = 4πR²σT⁴.
*Fix:* compute T_eq from the luminosity, T⁴ = L f(1−A)/(4πσd²). Equivalently, pass R_eff = √(L/(4πσT⁴)) from `entry.light` and keep `equilibrium_temperature_k`. Add a test that edits the preset-0 Sun to 0.5 and 2 M☉, and one that merges two stars, each checking field 4 against L. Also say in ASTRO_MODELS.md/DATA_SOURCES.md that a mass-edited catalog Sun keeps R☉ as its contact radius, which makes fields 1, 6 and 7 disagree.

### Medium
**M1. A black hole that absorbs a star takes the star's radius as its "Schwarzschild" contact radius (×19 000).**
Core merges with R = (R₁³ + R₂³)^⅓ (simulation-core lib.rs:277). The adapter copies the result back for every survivor (lab.rs:1322) and has no exception for `Origin::Star(BLACK_HOLE)`. Measured: a 10 M☉ black hole (R = 2.9533e4 m) absorbs a 1 M☉ Sun-like star and becomes 11 M☉ with R = 6.1796e8 m. r_s(11 M☉) = 3.2486e4 m. Later bodies now merge on contact with a 0.89 R☉ sphere. The contract says the radius is the Schwarzschild radius (wasm-v1.md v1.3, kind 5), and ASTRO_MODELS.md v1.9 says "r_s is only its contact radius". The Roche export is unaffected, because R ρ^⅓ = (3M/4π)^⅓ doesn't depend on R. No test covers a black-hole merge (no `merge` assertion in replace.rs or builder.rs touches kind 5).
*Fix:* in `Lab::step`, after a merge whose survivor is a black hole, set the radius to 2GM/c² at the new mass. Core keeps the merged radius in its own state until the next rebuild, so the core System's body radius must be updated as well (or the core merge rule needs a kind hook, which is a core contract change for the orchestrator). Add a test.

### Low
**L1. The Planck age is attributed to the wrong column.** ASTRO_MODELS.md:155 and apps/web/src/stellar/stages.ts:125 quote 13.787 Gyr as "Table 2, TT,TE,EE+lowE+lensing". arXiv:1807.06209v4 Table 2 gives 13.797 ± 0.023 for TT,TE,EE+lowE+lensing and 13.787 ± 0.020 for TT,TE,EE+lowE+lensing+BAO (read on the arXiv HTML). *Fix:* relabel it "+BAO" and drop "value as recalled". The value can stay.

**L2. Galaxy orbits with e in (1 − 1e-12, 1) are refused as NUMERICAL.** `Orbit::f_max` (galaxy.rs:133–139) takes the hyperbolic branch acos(−1/e) whenever e ≥ 1 − 1e-12, which is NaN for e < 1. `time_from_peri` uses a symmetric ±1e-12 band for Barker. Measured: e = 1 − 5e-13 gives f_max = NaN and `Galaxy::new` returns Numerical. e = 1 − 2e-12, 1, 1 + 5e-13 and 1 + 1e-9 all build. The input is inside the documented range 0–10, so a valid request fails. *Fix:* use the same band as Barker: `if (e − 1).abs() < 1e-12 { π } else if e < 1 { π } else { acos(−1/e) }`.

**L3. Stale or contradictory contract text.**
(a) RELATIVITY.md "Wormhole adapter" still says "The contract (docs/contracts/wasm-v1.md) does not list them yet", but wasm-v1.md v1.12 now does.
(b) wasm-v1.md v1.9 main bullet says kind 5 has "L = 0", and the clarification two bullets later says NaN. The code returns NaN (lab.rs:381). Strike "L = 0".
(c) wasm-v1.md v1.11 says that past t_MS, fields 0–3 are NaN. The code also returns NaN for field 5 (astro.rs:44; documented in its doc comment, astro.rs:27). Add field 5 to the contract sentence.
(d) wasm-v1.md v1.3 still describes field 0 as "the body exerting the largest acceleration". v1.5 replaced that with the Hill rule. Mark the v1.3 line superseded.

## Checked and found correct (no action)
- **Hurley et al. (2000) MS tracks** (evolution.rs). I re-read eqs. 12–13 structure, the hook terms (τ1, τ2 with ε = 0.01, ΔL and ΔR zero at or below M_hook), η (eq. 18), the eq. 24 floor with X = 0.76 − 3Z and the SSE M_hook − 0.3 gate, and the a17 clamp, all against the SSE forms named in ASTRO_MODELS.md. t_MS is the same `lifetime_parts` in `zero_age_star` and `main_sequence_star` (star.rs:67, evolution.rs:81–83), so the adapter's clamp and the crate's refusal agree. I didn't re-derive all 191 literals. The doc's script cross-check against `zdata.h` is the evidence for those.
- **End-state bins.** 7/10/15/25 M☉ with half-open edges as documented (evolution.rs:467–475). `astro_end_range` and `lab_end_state` share the constants.
- **Tides** (tides.rs). The 2GMR/d³ near-side correction 1 + 3R/(2d) checks by series expansion. The fluid Roche limit with 2.44 and the rigid one with 2^⅓ match the cited forms. Earth–Moon 2.44·6371·(5513/3344)^⅓ = 18 363 km. Solar/lunar tide ratio 0.459.
- **Lagrange overlay.** Collinear roots, frame (ŷ = ĥ × x̂, so L4 leads), and the barycentre offset (secondary lands at (1−μ)d). Routh μ = 0.0385209.
- **Relativity.** I checked these algebraically: boost, velocity addition and `sky_map` (derived from the photon 4-momentum boost); aberration and Doppler conventions; the closest-approach trigonometric root (k = 0 root of r³ − b²r + b²r_s); the redshift expansion y + 1.5y²; the strong-deflection value 13.42 rad at b/b_c − 1 = 1e-6 (−ln 1e-6 − 0.40); Sun-limb 1.7512″; Earth clock 0.02194 s/yr. The radial tide is invariant under radial boosts, so "exact in static or radially falling frames" is right.
- **Ellis wormhole.** Returning sweep 2K(b₀/b) and crossing sweep 2(b/b₀)K(b/b₀) re-derived from ∫ b dr/√((r²−b²)(r²−b₀²)). The edge value 12.753 rad matches −ln 1e-6 + ln 8 − π. The lateral tide γ²v²b₀²L/r⁴ re-derived from Morris–Thorne (γ²v²/2r²)|b′ − b/r| with b = b₀²/r, and the sign (stretching) from K_lθ = −b₀²/r⁴. The radial tide is 0.
- **Galaxy.** G = 4.4985e-12 kpc³ M☉⁻¹ Myr⁻², 1 kpc/Myr = 977.8 km/s. The disk tilt matches R_x(i)ẑ = (0, −sin i, cos i). The KDK split is as documented.
- **Bond albedos** (lab.rs:232–234). All 10 equal the NSSDCA per-body fact sheets read today (Earth 0.294, page updated 2024-11-15; Venus 0.77, Moon 0.11, Pluto 0.72, …).
- **Kelvin–Helmholtz.** 1 M☉ with ZAMS R = 0.888 R☉ and L = 0.698 L☉ gives ≈ 5.0e7 yr, as documented.

## Test strength
The crate-level tests pin their claims well: the relativity tests use independent quadrature and seeded random invariance checks, and the wormhole tests compare against the closed form. The adapter tests pin the unedited presets and age paths, but no test reads `lab_derived` 4 after a catalog-Sun mass edit or a star–star merge (H1), and none merges a black hole (M1). Those are exactly the paths where the defects sit.
