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

`Preset::{RedDwarf, SunLike, FType, BlueB}` are 0.2, 1.0, 1.4 and 8.0 M☉ at Z = 0.02, passed through `zero_age_star`. Nothing but the mass is hard-coded. They come out as M (3300 K), G (5597 K), F (6689 K) and B (22 343 K).

## Zero age is not today
The Tout fits give zero-age main-sequence (ZAMS) values. At 1 M☉ and Z = 0.02 they give L = 0.698 L☉ and R = 0.888 R☉, which is the young Sun, not today's. The test compares them with the standard solar model of Bahcall, Pinsonneault & Basu (2001, ApJ 555, 990), Tables 1–2, age 0: L = 0.677 L☉, R = 0.869 R☉. The differences are +3.06% and +2.21%. The budgets are 5.5% for L (Tout's 3% fit error at Z = 0.02 plus the 2.5% ZAMS spread between BP2000 models) and 2.7% for R (Tout's 1.2% plus the 1.5% radius change over the first 0.2 Gyr in BP2000, since the two grids define the ZAMS point differently). The Tout grid uses X = 0.76 − 3Z, Y = 0.24 + 2Z. Main-sequence brightening is not modelled. A star of age t needs an evolutionary model, which is out of scope.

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

The numeric regression values in `stellar_fits_use_metallicity_and_cover_both_mass_limits` come from an independent Python evaluation of the formulae with coefficients parsed straight from `zdata.h`. They agree to rounding.

## Adapter diagnostics (`lab_derived`, wasm-v1.3/v1.5, TASK-0021)
Display-only values the Wasm adapter computes from the current state with these relations. Sources and tests: docs/DATA_SOURCES.md "Builder (wasm-v1.3, TASK-0021)".

| Field | Relation | Class |
|---|---|---|
| 0 host | Hill-sphere rule: least massive more-massive body whose Hill sphere d (m/3M)^(1/3) about its own host contains the body; else the most massive body | Approximation |
| 1–3 a, e, P | Osculating two-body elements about the host, μ = G(m + M); NaN when unbound | EstablishedTheory (other bodies ignored) |
| 4 T_eq | T⁴ = Σ T_j⁴ over luminous stars, each from `equilibrium_temperature_k` with f = 1/4 and the body's Bond albedo (default 0.3) | Approximation |
| 5 HZ status | `habitable_zone` of the most luminous star: −1 inside, 0 within, 1 outside; NaN outside 2600–7200 K | EmpiricalFit |
| 6, 7 L, T_eff | Zero-age kinds: `zero_age_star` at the current mass (Z = 0.02). Present-day Sun: IAU 2015 B3 nominal values at its observed mass, otherwise `zero_age_star` | EmpiricalFit, or observed nominal values |
| 8 | Class of fields 6 and 7: 0 observed, 1 EmpiricalFit | n/a |

## References
- Tout C. A., Pols O. R., Eggleton P. P., Han Z., 1996, MNRAS 281, 257.
- Hurley J. R., Pols O. R., Tout C. A., 2000, MNRAS 315, 543 (arXiv:astro-ph/0001295).
- Kopparapu R. K. et al., 2013, ApJ 765, 131. Kopparapu R. K. et al., 2014, ApJL 787, L29 (arXiv:1404.5292).
- Bahcall J. N., Pinsonneault M. H., Basu S., 2001, ApJ 555, 990 (arXiv:astro-ph/0010346).
- Fraknoi A., Morrison D., Wolff S., Astronomy 2e, OpenStax, Table 17.2.
- NASA NSSDCA Earth fact sheet (black-body temperature 254.0 K at 1361.0 W/m²).
