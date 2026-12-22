# Astro models (crates/astro-models)
Static relations for generated stars and planets. SI f64 in and out, no dependencies, `#![forbid(unsafe_code)]`. Every function returns `Result<_, Error>`. It refuses non-finite or non-physical input and anything outside the relation's validity domain with `Error::InvalidInput`. A result that would not be finite and positive gives `Error::NumericalFailure`. Each value comes wrapped in `Output<T>`, whose `classification()` says what kind of relation produced it. The classification describes the relation, not where its inputs came from.

## Classifications
| Class | Meaning |
|---|---|
| `EstablishedTheory` | Follows from conservation laws or exact geometry (Stefan–Boltzmann, inverse square, Newtonian gravity). |
| `EmpiricalFit` | A published fit to a grid of detailed stellar or climate models, used inside its fitted domain. Accuracy is limited by the fit error and by the physics of the underlying models. |
| `Approximation` | A simplified model with stated assumptions, a fit used partly by extrapolation, or a coarse binning. |

## Constants
IAU 2015 Resolution B3 nominal values: R☉ = 6.957e8 m, L☉ = 3.828e26 W. M☉ = GM☉ / G with GM☉ = 1.32712440041279419e20 m³ s⁻² (DE440) and G = 6.67430e-11 (CODATA 2018), matching simulation-core. au = 149 597 870 700 m (IAU 2012). σ = 5.670374419e-8 W m⁻² K⁻⁴ (CODATA 2018). Year = 365.25 d.

## Outputs
| Function / field | Relation | Domain | Class |
|---|---|---|---|
| `zero_age_star().luminosity_w` | Tout et al. (1996) eq. 1, Table 1 | 0.1–100 M☉, Z 0.0001–0.03 | EmpiricalFit |
| `zero_age_star().radius_m` | Tout et al. (1996) eq. 2, Table 2 | same | EmpiricalFit |
| `effective_temperature_k`, `Star::effective_temperature_k` | L = 4πR²σT⁴ | L, R > 0 | EstablishedTheory |
| `Star::main_sequence_lifetime_s` | Hurley, Pols & Tout (2000) eqs. 4–7 | same as Tout; calibrated 0.5–50 M☉ | Approximation |
| `spectral_class` | OpenStax Astronomy 2e Table 17.2 bins | T ≥ 2400 K | Approximation |
| `equilibrium_temperature_k` | T = T★ √(R★/a) [f (1−A)]^¼ | a > R★, 0 ≤ A ≤ 1, ¼ ≤ f ≤ ½ | Approximation |
| `insolation` | S/S⊕ = (L/L☉)(au/d)² | L, d > 0 | EstablishedTheory |
| `habitable_zone` inner, outer | Kopparapu et al. (2014) eqs. 4–5, Table 1 | 2600–7200 K | EmpiricalFit |
| `escape_speed_m_s` | √(2GM/R) | M, R > 0 | EstablishedTheory |
| `bulk_density_kg_m3` | M / (4/3 πR³) | M, R > 0 | EstablishedTheory |
| `surface_gravity_m_s2` | GM/R² | M, R > 0 | EstablishedTheory |
| `main_sequence_star(M, Z, t)` L, R | Hurley, Pols & Tout (2000) §5.1.1, eqs. 8–24, from the Tout ZAMS | 0.1–100 M☉, Z 0.0001–0.03, 0 ≤ t ≤ t_MS | EmpiricalFit for 0.5–50 M☉, else Approximation |
| `MainSequenceStar::effective_temperature_k` | L = 4πR²σT⁴ | as above | EstablishedTheory |
| `MainSequenceStar::fractional_age`, `main_sequence_lifetime_s` | τ = t/t_MS, eqs. 4–7 | as above | Approximation |
| `end_state(M)` | Literature ranges for the WD/NS and NS/BH transitions (single star, ~solar Z) | 0.1–100 M☉ | Approximation |
| `tidal_acceleration_m_s2` | 2GMR/d³ | R < d | Approximation |
| `roche_limit_fluid_m` | 2.44 R_M (ρ_M/ρ_m)^⅓ (Roche) | R, ρ > 0 | Approximation |
| `roche_limit_rigid_m` | R_M (2ρ_M/ρ_m)^⅓ = 1.26 R_M (ρ_M/ρ_m)^⅓ | R, ρ > 0 | Approximation |
| `hill_radius_m` | d (m/3M)^⅓ | 0 < m < M | Approximation |

`Preset::{RedDwarf, SunLike, FType, BlueB}` are 0.2, 1.0, 1.4 and 8.0 M☉ at Z = 0.02, passed through `zero_age_star`. Nothing but the mass is hard-coded. They come out as M (3300 K), G (5597 K), F (6689 K) and B (22 343 K).

## Zero age is not today
The Tout fits give zero-age main-sequence (ZAMS) values. At 1 M☉ and Z = 0.02 they give L = 0.698 L☉ and R = 0.888 R☉, which is the young Sun, not today's. The test compares them with the standard solar model of Bahcall, Pinsonneault & Basu (2001, ApJ 555, 990), Tables 1–2, age 0: L = 0.677 L☉, R = 0.869 R☉. The differences are +3.06% and +2.21%. The budgets are 5.5% for L (Tout's 3% fit error at Z = 0.02 plus the 2.5% ZAMS spread between BP2000 models) and 2.7% for R (Tout's 1.2% plus the 1.5% radius change over the first 0.2 Gyr in BP2000, since the two grids define the ZAMS point differently). The Tout grid uses X = 0.76 − 3Z, Y = 0.24 + 2Z. Main-sequence brightening is modelled separately by `main_sequence_star` (below), which starts from exactly these ZAMS values.

## Assumptions and limits
- **Tout fits.** The paper reports errors under 7.5% in L and 5% in R over the whole domain (14% at 0.1 M☉, Z = 0.0003), and under 3% and 1.2% at Z = 0.02. It warns against extrapolating in Z because the coefficients can go negative, so Z outside 0.0001–0.03 is refused, as is mass outside 0.1–100 M☉.
- **Lifetime.** t_MS = max(µ, x) t_BGB from Hurley et al. (2000), the same combination as their SSE code. It assumes constant mass, so no winds or binary transfer, and the Pols et al. (1998) overshooting. The t_BGB fit has 1.9% rms and 4.8% maximum error against tracks from 0.5 to 50 M☉. Below 0.5 and above 50 M☉ it extrapolates, as SSE does, which is why it is labelled an approximation. Equation 6 (x) is used as printed in the paper. The SSE code distributed later uses a different, Z-linear expression, and the two differ slightly for Z ≠ 0.02.
- **Spectral class.** Temperature bins only, no luminosity class or subtypes. The lower edge of each bin belongs to the hotter class. Below 2400 K (L/T/Y) is refused.
- **Equilibrium temperature.** A blackbody planet in radiative balance with no internal heat, greenhouse effect or eccentricity averaging. `redistribution` f is projected area over emitting area: ¼ for a fast rotator that re-radiates from the whole globe, ½ for dayside-only re-emission (tidally locked, no transport). It uses the far-field (point-source) flux, and a ≤ R★ is refused. A = 1 returns 0 K.
- **Habitable zone.** The 1 M⊕ conservative limits: runaway greenhouse inside, maximum CO₂ greenhouse outside. 1-D cloud-free climate models with an Earth-like N₂–H₂O–CO₂ atmosphere. The 2014 coefficients supersede the 2013 ones for these limits. The 0.1 and 5 M⊕ inner edges and the optimistic Recent Venus and Early Mars limits are not exposed. L is taken relative to the nominal L☉. Edges: d = √(L/L☉ / S_eff) au, with S_eff = S☉ + aT + bT² + cT³ + dT⁴ and T = T_eff − 5780 K.
- **Bodies.** Spherical, non-rotating, isolated Newtonian body. `radius` is the volume-equivalent radius.

## Coefficient verification (TASK-0016, Claude takeover, 2026-12-22)
| Set | Primary source checked | Cross-check | Status |
|---|---|---|---|
| Tout et al. 1996 Table 1 (L, 35 values) and Table 2 (R, 41 values), eqs. 1–4 | ADS scan of MNRAS 281, 257 (1996MNRAS.281..257T), read page by page | SSE `zdata.h` `xz(1..76)` and `zfuncs.f` `lzamsf`/`rzamsf` (COSMIC distribution): all 76 equal by script | Verified |
| Hurley et al. 2000 a1–a10, eqs. 4–7 | arXiv:astro-ph/0001295, Appendix A and section 5.1 | SSE `zdata.h` `xt(1..31)` and `tbgbf`/`thookf`: all 31 equal by script | Verified |
| Kopparapu et al. 2014 Table 1, 1 M⊕ runaway greenhouse and maximum greenhouse, eqs. 4–5 | arXiv:1404.5292 (ApJL 787, L29) text of Table 1 | none | Verified |
| Kopparapu et al. 2013 coefficients | arXiv:1301.6674v2 is the pre-erratum text | none | Not used, not verified |
| Spectral bins | OpenStax Astronomy 2e, Table 17.2 (web) | none | Verified |
| Hurley et al. 2000 a11–a81 (L_TMS, R_TMS, ΔL, ΔR, α_L, β_L, α_R, β_R, γ), eqs. 1, 8–24 (TASK-0029) | arXiv:astro-ph/0001295 Appendix A text, all 229 tabulated values compared by script with the Rust literals | SSE `zdata.h` `xl(1..72)`, `xr(1..119)`: all 191 Rust literals equal by script. Clamp formulas checked by hand against the Appendix and `zcnsts.f`. Tracks agree with an independent Python port of `zcnsts.f`/`zfuncs.f`/`hrdiag.f` to ≤4e-9 at 2548 points (7 Z × 28 M × 13 τ), and to ≤1e-10 once eq. 6 uses log10 2 | Verified, with the SSE-versus-paper choices listed above |
| End-state boundaries (TASK-0029) | Heger et al. 2003, Smartt 2009, Doherty et al. 2015, Sukhbold et al. 2016, arXiv full texts | none | Verified as ranges. The choice of the 7–10 and 15–25 M☉ envelopes is this crate's synthesis of those sources |
| Roche coefficients 2.44 and 2^⅓, Hill radius (TASK-0029) | Wikipedia "Roche limit", "Hill sphere" | NSSDCA Earth and Moon fact sheets for the test inputs | Verified. A primary textbook (e.g. Murray & Dermott) was not consulted |

The numeric regression values in `stellar_fits_use_metallicity_and_cover_both_mass_limits` come from an independent Python evaluation of the formulae with coefficients parsed straight from `zdata.h`. They agree to rounding.

## Main-sequence evolution (TASK-0029)
`main_sequence_star(mass_kg, Z, age_s)` returns L, R, T_eff, τ = t/t_MS and t_MS. It follows Hurley, Pols & Tout (2000) §5.1.1: log(L/L_ZAMS) = α_L τ + β_L τ^η + (log(L_TMS/L_ZAMS) − α_L − β_L) τ² − ΔL (τ1² − τ2²) (eq. 12), and log(R/R_ZAMS) = α_R τ + β_R τ¹⁰ + γ τ⁴⁰ + (log(R_TMS/R_ZAMS) − α_R − β_R − γ) τ³ − ΔR (τ1³ − τ2³) (eq. 13), with L_TMS (eq. 8), R_TMS (eqs. 9, 9a), the hook terms ΔL, ΔR (eqs. 14–17, ε = 0.01, t_hook = µ t_BGB), η (eq. 18), α_L, β_L, α_R, β_R, γ (eqs. 19–23), M_hook (eq. 1) and the degenerate radius floor 0.0258 (1 + X)^{5/3} M^{−1/3} (eq. 24, X = 0.76 − 3Z). t_MS is the same eqs. 4–7 value as `zero_age_star`, so the two agree at t = 0.
- **Refusal.** Ages over t_MS give `EvolutionError::LeftMainSequence { main_sequence_lifetime_s }`. The comparison is made in seconds, so passing back the returned t_MS is accepted (τ = 1). Negative or non-finite ages, and mass or Z outside the `zero_age_star` domain, give `EvolutionError::InvalidInput`. `EvolutionError` is a separate type because adding a variant to `Error` would break the exhaustive match in simulation-wasm, which this task may not edit; `From<Error>` converts.
- **Accuracy.** The paper states that the formulae are accurate to within 5% of the detailed models (abstract) and aims for RMS errors under 5%, preferably with no individual error over 5% (section 4). The Sun test (1 M☉, Z = 0.02, 4.57 Gyr) therefore allows 5% against L☉ and R☉. Actual: L = 0.9560 L☉ (−4.40%), R = 0.9847 R☉ (−1.53%), τ = 0.415, t_MS = 11.0 Gyr.
- **Classification.** L and R are `EmpiricalFit` for 0.5–50 M☉, the mass range of the detailed tracks they fit, and `Approximation` outside it, where SSE also extrapolates. Constant mass: no winds, rotation or transfer.
- **Continuity at t = 0.** L(0) = L_ZAMS and R(0) = R_ZAMS exactly, except below about 0.12 M☉, where the eq. 24 floor exceeds the Tout radius and R(0) is the floor (0.1346 vs 0.1305 R☉ at 0.1 M☉, Z = 0.02).
- **Monotonicity.** L(t) rises monotonically for 0.3 M☉ ≤ M ≤ M_hook, tested at 0.5–0.9 M☉ and Z 0.0001–0.03. Above M_hook (≈1.02 M☉ at Z = 0.02) the hook term makes L dip briefly near t_hook, as the detailed models do (paper Figs. 7–8). Below about 0.3 M☉, where the fits are extrapolated far beyond the grid and t_MS exceeds 10¹² yr, L(t) is not monotonic (at 0.1 M☉, Z = 0.02 it falls between τ ≈ 0.17 and 0.8). That is an artefact of extrapolation, and it is one reason those masses are labelled `Approximation`.

### Paper versus SSE code
The coefficients and functional forms follow the authors' SSE code wherever the arXiv text and the code differ:
| Item | arXiv:astro-ph/0001295 text | SSE (zcnsts.f/zfuncs.f/hrdiag.f) | Used | Effect |
|---|---|---|---|---|
| Eq. 21, α_R | a58 M^a60 / (a59 M^a61) | a58 M^a60 / (a59 + M^a61) | SSE | The coefficients were fitted with the SSE form |
| Eq. 22a, β′_R slope | (a72 − 1.06)(M − 1)/(a74 − 1.06) | …/(a74 − 1.0) | SSE | Only SSE is continuous at M = a74 |
| Eq. 23, γ for M ≤ 1 | a77 (M − a78)^a79 | a77 \|M − a78\|^a79 | SSE | The printed form is undefined for M < a78 |
| R_TMS ≥ 1.5 R_ZAMS guard | M < 0.5 | M ≤ a17 | Paper | Identical: on a 0.01 M☉ grid at five Z it binds only below 0.33 M☉ |
| Eq. 24 degenerate floor | "below about 0.1 M☉" | M < M_hook − 0.3 | SSE | It binds only at or below 0.12 M☉ |
| Eq. 6, x | 0.30103 | n/a (SSE uses another x) | log10 2 | Relative change in t_MS ~1e-10 |

## End states (TASK-0029)
`end_state(initial_mass_kg)` gives the possible remnant of a single, non-rotating star of roughly solar metallicity, and returns both literature ranges with it. The result is always `Approximation`: the boundaries depend on metallicity, rotation, binarity, mass loss and the explosion mechanism. No single threshold mass is claimed.
| Initial mass | `Remnant` |
|---|---|
| < 7 M☉ | `WhiteDwarf` |
| 7–10 M☉ (WD/NS transition range) | `WhiteDwarfOrNeutronStar` |
| > 10 and < 15 M☉ | `NeutronStar` |
| ≥ 15 M☉ (black holes start in 15–25 M☉; no upper boundary) | `NeutronStarOrBlackHole` |

Sources, read in the full texts (arXiv PDFs):
- WD/NS, 7–10 M☉. Smartt (2009) abstract: "The minimum initial mass that can produce a supernova has converged to 8 ± 1 solar masses." Heger et al. (2003), describing their Fig. 1: stars "below ∼ 9 M⊙ … end their lives as white dwarfs. Just above this mass lies a narrow range, ∼ 9 − 10 M⊙, where degenerate oxygen-neon cores are formed that either collapse … and make a neutron star or lose their envelopes and make white dwarfs", and in §4.1 estimates "range from 6 to 11 M⊙". Doherty et al. (2015) Table 3, Z = 0.02: M_up = 8.0, M_n = 9.8, M_mass = 9.9 M☉.
- NS/BH onset, 15–25 M☉. Sukhbold et al. (2016): "stars below 15 M⊙ always explode easily, while those from 22 - 25 and 27 - 30 M⊙ rarely explode. The outcome for other masses is either variable (15 - 22 M⊙ and 25 - 27 M⊙), or sensitive to the treatment of mass loss (M > 30 M⊙)" and "There was no single mass below which all stars exploded and above which black holes formed, but rather there were islands of 'explodability'." Heger et al. (2003), citing Fryer (1999): fallback black holes from a helium core of about 8 M⊙ ("a ≲ 25 M⊙ main sequence star"), with direct collapse above about 40 M⊙ without mass loss. Smartt (2009) abstract: "the majority of massive stars above ~20 solar masses may collapse quietly to black-holes".
- Why there is no upper bound for neutron stars. Heger et al. (2003): "at higher metallicities black holes of smaller mass are produced by fall back until, ultimately, only neutron stars are made." Sukhbold et al. (2016) §6.3: some stars of 60 M⊙ and above explode because winds have stripped them.

Domain 0.1–100 M☉. Pair-instability regimes (≳100 M☉ without mass loss) are not covered. Metallicity is not an argument.

## Tides and Roche limits (TASK-0029)
- `tidal_acceleration_m_s2(M, R, d)` = 2GMR/d³: the difference in Newtonian pull across radius R along the line of centres, to first order in R/d. The exact near-side difference is larger by about 3R/(2d). R < d is required. Moon on Earth: 1.100e-6 m/s². The solar value is 0.459 of the lunar one.
- `roche_limit_fluid_m` = 2.44 R_M (ρ_M/ρ_m)^⅓, Roche's approximate solution for a strengthless fluid satellite (Wikipedia "Roche limit", "Fluid satellites"). More detailed treatments with oblateness corrections give slightly different coefficients. They are not used.
- `roche_limit_rigid_m` = R_M (2ρ_M/ρ_m)^⅓ for a rigid sphere held together only by self-gravity (Wikipedia "Roche limit", "Rigid satellites"). The coefficient 2^⅓ ≈ 1.26 is used unrounded.
- Moon around Earth, with NSSDCA values (R⊕ = 6371.0 km, ρ⊕ = 5513 kg/m³, ρ☾ = 3344 kg/m³): fluid 18 364 km and rigid 9 483 km, both checked against a hand evaluation. The fluid value is the textbook ≈18 000 km. The test allows 3% for the rounding of that figure.
- `hill_radius_m(M, m, d)` = d (m/3M)^⅓, the same rule the adapter uses (circular orbit, m ≪ M; m ≥ M refused). Earth with the Wikipedia "Hill sphere" inputs: 1.496e6 km ("about 1.5 million km"). Variants that use M + m in place of M, or a(1 − e), are not exposed.
- All four are labelled `Approximation`, because each is a leading-order or idealised result with stated assumptions.

## Adapter diagnostics (`lab_derived`, wasm-v1.3/v1.5, TASK-0021)
Display-only values the Wasm adapter computes from the current state with these relations. Sources and tests: docs/DATA_SOURCES.md "Builder (wasm-v1.3, TASK-0021)".

| Field | Relation | Class |
|---|---|---|
| 0 host | Hill-sphere rule: least massive more-massive body whose Hill sphere d (m/3M)^(1/3) about its own host contains the body; else the most massive body | Approximation |
| 1–3 a, e, P | Osculating two-body elements about the host, μ = G(m + M); NaN when unbound | EstablishedTheory (other bodies ignored) |
| 4 T_eq | T⁴ = (1 − A) f Σ L_j / (4πσ d_j²) over luminous stars, from each star's field-6 L, with f = 1/4 and the body's Bond albedo A (default 0.3); NaN inside a star's contact radius (TASK-0064) | Approximation |
| 5 HZ status | `habitable_zone` of the most luminous star: −1 inside, 0 within, 1 outside; NaN outside 2600–7200 K | EmpiricalFit |
| 6, 7 L, T_eff | Zero-age kinds: `zero_age_star` at the current mass (Z = 0.02). Present-day Sun: IAU 2015 B3 nominal values at its observed mass, otherwise `zero_age_star` | EmpiricalFit, or observed nominal values |
| 8 | Class of fields 6 and 7: 0 observed, 1 zero-age EmpiricalFit, 2 evolved (Hurley et al. 2000, v1.7) | n/a |
| 9 | Bond albedo used by field 4: NSSDCA value for catalog templates, else the 0.3 default; NaN for stars (v1.7) | n/a (input parameter) |

- **Contact radius versus L (TASK-0064, review M1c H1).** Field 1 (radius) is the dynamical contact radius, not a photospheric model. It does not always satisfy L = 4πR²σT_eff⁴ with fields 6 and 7: a mass-edited catalog Sun keeps the observed R☉ while L and T_eff follow `zero_age_star` at the new mass (R / R_SB = 2.18 at 0.5 M☉, 0.621 at 2 M☉), and a merged star takes core's volume-sum radius (two 1 M☉ ZAMS stars: 0.695 R_SB). T_eq is therefore computed from L, which keeps fields 4 and 5 consistent with each other. Preset 0, Earth, A = 0.294: Sun × 0.5 gives 112.55 K (was 166.17 K from T★√(R★/d)), Sun × 2 gives 509.39 K (was 401.43 K); unedited 255.13 K either way. Test: `crates/simulation-wasm/tests/encounters.rs`.
- **Black-hole merges (TASK-0064, review M1c M1; resolved in core by TASK-0068).** The adapter marks every black hole (body kind 4) as compact in core (`System::set_compact`). Core's merge rule: if exactly one body of the pair is compact it survives, whatever the masses; if both or neither are, the heavier survives (lower index on ties). A compact survivor's radius is set inside the merge to r_s = 2GM/c² at the merged mass; non-compact merges keep the volume sum. Because core sets it, a later merge in the same `step` interval sees r_s, and the adapter no longer resets the radius after `step`. Results: 10 M☉ + 1 M☉ Sun-like star 3.2486 × 10⁴ m (was 6.18 × 10⁸ m before TASK-0064); 20 M☉ star + 10 M☉ black hole leaves the black hole with r_s(30 M☉) = 8.8598 × 10⁴ m and the pair's momentum (before TASK-0068 the star survived as a star); a Sun-like star 9 × 10⁸ m from a black hole that swallows another one in the same 60 s step is no longer absorbed by the volume-sum radius. Review CODEX-SECOND-M1c M1: in its preset-2 probe one 120 s interval and two 60 s intervals now both give one merge, with Earth 4.9632381 × 10⁸ m from the hole (before, the 120 s interval also swallowed Earth). M2: a comet whose mass is below half an ulp of the 10 M☉ hole's keeps the radius at 29532.500770 m, live and after a rebuild (before, the volume sum grew it to 29586.14 m because the adapter's reset only ran on a mass change). Tests: `crates/simulation-core/tests/merging.rs`, `crates/simulation-wasm/tests/encounters.rs`.
- Why the black hole survives (physics, then modelling choice). In classical general relativity the area of a black hole's event horizon never decreases (Hawking 1971, "Gravitational radiation from colliding black holes", Phys. Rev. Lett. 26, 1344), so no collision with ordinary matter removes the horizon: whatever is left containing it is a black hole. That is the physical part. Accreting the whole star at once, with all its mass inside r_s at the merged mass and no ejecta, tidal disruption, accretion light or kick, is a modelling choice of this perfectly inelastic point-mass rule, not a prediction. Real encounters can unbind much of the star.

### Rebuilding after a merge (TASK-0071)

Presets 0 and 1 start with the Sun as their protected catalog anchor. If it is absorbed, the survivor takes that role and keeps its own configured starting position and velocity. A later edit rebuilds circular orbits about that state with relative speed √(G(M + m)/a), where M is the anchor's updated mass. The common barycenter shift follows. Fixed Horizons vectors keep their configured values before the shift. This is a new initial condition at t = 0. The live trajectory still uses the core's mass-weighted merge state.

In the [CODEX-0068 M1 example](../reviews/CODEX-0068.md), removing Mars leaves Mercury first and the 3 M☉ black hole last. Earth's rebuilt relative speed is 51,588.558 m/s (test tolerance 0.001 m/s in `crates/simulation-wasm/tests/encounters.rs`). The merge notice gives the enclosing step's end as an upper bound. Multiple contacts can share that bound, and the survivor at the end of a batch can differ from the immediate survivor.

## Adapter star age and end state (wasm-v1.7 draft, TASK-0034)
Contract: docs/contracts/wasm-v1.7-draft.md. Tests: `crates/simulation-wasm/tests/aging.rs`.
- `lab_set_star_age` sets R, L and T_eff of a generated star (kinds 0–3) from `main_sequence_star(M, Z = 0.02, t)`. The adapter stores no per-star metallicity, so every generated star is at the presets' Z = 0.02. Age 0 keeps the `zero_age_star` values exactly. That matters below about 0.12 M☉, where `main_sequence_star(t = 0)` would apply the eq. 24 radius floor instead. Constant mass, and the age isn't advanced by stepping.
- Body field 14 (t_MS) is `zero_age_star(...).main_sequence_lifetime_s`, the same eqs. 4–7 value `main_sequence_star` refuses ages against.
- A mass change keeps the age, clamped to the new t_MS, or resets it to 0 when the new mass is outside 0.1–100 M☉. A merger product isn't rejuvenated: its age is a bookkeeping choice, not a model of merger evolution.
- `lab_end_state` forwards `end_state(current mass)` for star kinds 0–4 (Approximation). For merger products the current mass stands in for the initial mass.
- Result: 1 M☉ at 4.57 Gyr gives L = 0.955962 L☉, R = 0.984707 R☉, T_eff = 5751.5 K, t_MS = 11.0031 Gyr. t_MS(2 M☉) = 1.1642 Gyr.

## Adapter overlays (wasm-v1.6, TASK-0032)
Display-only geometry the Wasm adapter computes from the current snapshot. Nothing here feeds back into the dynamics. Code: `crates/simulation-wasm/src/overlays.rs` and `Lab::{hz_edge, roche_limit, lagrange, lagrange_stable}`. Tests: `crates/simulation-wasm/tests/overlays.rs`.

| Export | Relation | Class |
|---|---|---|
| `lab_hz_edges(star, edge)` | `habitable_zone` (Kopparapu et al. 2014) at the star's current L and T_eff, metres from the star. NaN for non-luminous bodies (planets, black holes) and outside 2600–7200 K | EmpiricalFit |
| `lab_roche_limit(p, s, rigid)` | `roche_limit_fluid_m` (2.44) or `roche_limit_rigid_m` (2^⅓) with both bulk densities from current mass and radius (`bulk_density_kg_m3`). For a black-hole primary R_M ρ_M^⅓ = (3M/4π)^⅓, so the result is still defined | Approximation |
| `lab_lagrange(p, s, point, axis)` | Circular restricted three-body problem at the pair's **instantaneous** separation d, with μ = m_s/(m_p + m_s). L1–L3: the root of the collinear condition x − (1−μ)(x+μ)/\|x+μ\|³ − μ(x−1+μ)/\|x−1+μ\|³ = 0 on each body-free interval, solved by bisection (the function increases monotonically there, so the root is unique). L4/L5: the equilateral points (½ − μ, ±√3/2) d. The frame: x̂ from primary to secondary, ŷ = ĥ × x̂ with h the relative angular momentum, so L4 leads the secondary. Origin: the pair's barycenter. NaN for bad arguments or a pair with no orbital plane (h = 0) | Approximation: "instantaneous, circular-restricted approximation; not valid for comparable masses or eccentric pairs" (the third body is massless, other bodies are ignored) |
| `lab_lagrange_stable(p, s)` | Routh (1875) criterion for linear stability of L4/L5: min(m)/(m_p + m_s) < (1 − √(23/27))/2 = 0.0385209, equivalently m₁/m₂ > (25 + 3√69)/2 ≈ 24.96. 1 stable, 0 unstable or bad indices | EstablishedTheory (linear stability of the CR3BP) |

Checks with real output: the Sun's edges at L☉ and 5772 K are 0.950901 and 1.677167 au. The task brief quoted 0.9504 and 1.6760 au, which are √(1/S_eff☉), the values at the fit's reference of 5780 K. The 8 K offset moves the edges out by 0.05% and 0.07%. The Earth–Moon fluid limit is 18 364.9 km and the rigid one 9 482.9 km (catalog GM and mean radii: ρ⊕ = 5513.4, ρ☾ = 3343.9 kg/m³). Sun–Earth L1 in the idealized preset is 1.4916e9 m from Earth, along the Earth→Sun line, against the Hill series d(α − α²/3), α = (μ/3)^⅓, to under 1e-4 and "about 1.5 million km" (Wikipedia). L4 sits 60° ahead to 1e-9°. Sun–Jupiter (μ ≈ 9.5e-4) is stable and an equal-mass binary is not. The μ = ½ collinear root x = 1.198406 was checked against an independent Python bisection.

Verification: the 24.96 ratio is quoted on Wikipedia "Lagrange point" (Stability) and NASA "What is a Lagrange point?" (fetched 2026-12-22). (1 − √(23/27))/2 is the same value in μ form, checked algebraically in a unit test. The Routh 1875 attribution and the collinear equation as written in Murray & Dermott (1999) §3.6 come from the textbook as recalled. Neither web page shows them, and the book was not consulted this session.

## Adapter star replacement (wasm-v1.9, TASK-0043)
Contract: docs/contracts/wasm-v1.md "v1.9". Code: `Lab::replace_star`. Tests: `crates/simulation-wasm/tests/replace.rs`.
- `lab_replace_star(i, kind)` keeps the star's mass and initial state bit for bit and takes radius, L, T_eff and provenance from the new kind at that mass: `zero_age_star` (age 0) for kinds 0–3, the IAU 2015 B3 nominal values for kind 4 at the observed mass (otherwise `zero_age_star`), and r_s = 2GM/c² for kind 5. The black hole is a Newtonian point mass. r_s is only its contact radius, and relativistic effects aren't modelled.
- Why the orbits don't change: outside the bodies, Newtonian gravity depends only on mass and position (shell theorem), so only the contact radius differs. Result for preset 0: r_s(1 M☉) = 2953.2501 m. After one year (8766 steps of 3600 s) every position matches the unreplaced run bit for bit (0 m difference, nothing merges), and Earth's osculating a = 1.495997e11 m in both runs.
- Black-hole L: the adapter reports L (field 6) as NaN for every black hole, as since v1.3, not 0. The worker's snapshot check refuses a luminosity that isn't positive. A dark body adds no flux, so with the Sun replaced Earth's T_eq and HZ status are NaN ("no luminous star"). Hawking radiation and accretion aren't modelled.
- The black-hole lower mass limit is now exactly 1 M☉. Before, it was 0.1 × 10 M☉, which only happened to round to 1 M☉. Real stellar black holes start at roughly 3–5 M☉, so the 1 M☉ case is a thought experiment, labelled as such.

## "Life of a star" page (wasm-v1.11, TASK-0048)
Route `#/stars-life`. Code: `crates/simulation-wasm/src/astro.rs` (exports), `apps/web/src/stellar/` (page, worker, engine). Tests: `crates/simulation-wasm/tests/astro.rs`, `tests/e2e/stellar-unit.mjs` (gate `stellar-unit`), `tests/e2e/stellar.mjs` (e2e).
- **Exports.** `astro_ms(mass_kg, z, age_s, field)` forwards `main_sequence_star`; field 5 is the classification of L and R (0 EmpiricalFit, 1 Approximation). Past t_MS only field 4 (t_MS) is finite. `astro_end_state` uses the `lab_end_state` codes; `astro_end_range(0–3)` returns the `end_state` envelopes 7, 10, 15, 25 M☉. Stateless: no Lab is created, and they work before `lab_reset`. Values are bit-identical to the crate (tested).
- **Computed on the page.** Main-sequence lifetime, L, R, T_eff and τ along the track at Z = 0.02 (the Lab's fixed metallicity), the ZAMS line for 0.1–100 M☉ (120 masses uniform in log M), and the HR diagram from them. 1 M☉: t_MS = 11.0031 Gyr; at 4.57 Gyr L = 0.955962 L☉, R = 0.984707 R☉, T_eff = 5751.5 K (the TASK-0034 values).
- **Kelvin–Helmholtz time.** t_KH = GM²/(RL) with the zero-age R and L, computed in the worker with G = 6.67430e-11 and M☉ = GM☉/G (the constants above). Labelled "order of magnitude": real pre-main-sequence stars are larger than at the ZAMS and their contraction is not homologous. 1 M☉: 5.07e7 yr; 8 M☉: 2.2e5 yr; 30 M☉: 3.1e4 yr.
- **Descriptive, not computed.** The formation stages and every stage after the main sequence (subgiant, giant, helium burning, AGB or super-AGB or supergiant, the remnant) are text, labelled "Descriptive — not computed in this lab". The stage list is chosen by `astro_end_state`, and the uncertainty sentences take their mass edges from `astro_end_range`, so the UI contains no boundary mass. Sources as in "End states" above; the formation and massive-star summaries also cite OpenStax Astronomy 2e §21.1 and §23.2.
- **Age of the universe.** When t_MS exceeds 13.787 Gyr (Planck 2018 VI, arXiv:1807.06209v4, Table 2, column TT,TE,EE+lowE+lensing+BAO, 13.787 ± 0.020 Gyr; read on the arXiv HTML 2026-12-22 by the M1c review. The TT,TE,EE+lowE+lensing column gives 13.797 ± 0.023) the page says that no such star has left the main sequence yet. In this model that is every star below 0.9436 M☉ at Z = 0.02.
- **Classification boundary.** Field 5 is 0 only for 0.5 ≤ M/M☉ ≤ 50 as computed in kg. 50 M☉ entered in solar masses becomes 50.00000000000001 after the round trip through kg and is labelled Approximation; 0.5 and 1 round-trip exactly.
- **Frame.** The HR diagram's default frame is fixed (60 000–1 800 K, 10⁻⁴–10⁷ L☉) so tracks of different masses can be compared; "Zoom to this star" fits it to the track. Low-mass tracks below about 0.3 M☉ are extrapolations (see "Monotonicity") and carry the Approximation label.

## References
- Tout C. A., Pols O. R., Eggleton P. P., Han Z., 1996, MNRAS 281, 257.
- Hurley J. R., Pols O. R., Tout C. A., 2000, MNRAS 315, 543 (arXiv:astro-ph/0001295).
- Kopparapu R. K. et al., 2013, ApJ 765, 131. Kopparapu R. K. et al., 2014, ApJL 787, L29 (arXiv:1404.5292).
- Bahcall J. N., Pinsonneault M. H., Basu S., 2001, ApJ 555, 990 (arXiv:astro-ph/0010346).
- Fraknoi A., Morrison D., Wolff S., Astronomy 2e, OpenStax, Table 17.2.
- Heger A., Fryer C. L., Woosley S. E., Langer N., Hartmann D. H., 2003, ApJ 591, 288 (arXiv:astro-ph/0212469).
- Smartt S. J., 2009, ARA&A 47, 63 (arXiv:0908.0700).
- Doherty C. L., Gil-Pons P., Siess L., Lattanzio J. C., Lau H. H. B., 2015, MNRAS 446, 2599 (arXiv:1410.5431).
- Sukhbold T., Ertl T., Woosley S. E., Brown J. M., Janka H.-T., 2016, ApJ 821, 38 (arXiv:1510.04643).
- Pols O. R., Schröder K.-P., Hurley J. R., Tout C. A., Eggleton P. P., 1998, MNRAS 298, 525 (the tracks fitted by Hurley et al.).
- Wikipedia, "Roche limit" and "Hill sphere" (accessed 2026-12-22).
- Wikipedia, "Lagrange point"; NASA Science, "What is a Lagrange point?" (accessed 2026-12-22).
- Murray C. D., Dermott S. F., 1999, Solar System Dynamics, Cambridge University Press, ch. 3.
- Routh E. J., 1875, Proc. London Math. Soc. 6, 86.
- NASA NSSDCA Moon fact sheet (Earth/Moon bulk parameters).
- NASA NSSDCA Earth fact sheet (black-body temperature 254.0 K at 1361.0 W/m²).
