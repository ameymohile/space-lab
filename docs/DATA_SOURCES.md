# Data sources: inner-system seed catalog (TASK-0005)

These values seed the Wasm adapter (`crates/simulation-wasm/src/lab.rs`, `CATALOG`). They are immutable catalog inputs. User edits change config copies and never the catalog.

Retrieval date for every page below: **2026-12-22**. Pages were fetched in this session with an automated fetch tool, and each value was checked against the text that came back. Where a page shows no version, the citation it gives is recorded.

## Classification
- **Observed**: a published value derived from measurement (here, ephemeris-fit GM and geodetic radii).
- **Derived**: computed by us from observed values (mass = GM / G, km→m, au→m).
- **Model**: a choice made for the simulator rather than a measurement (circular orbits, synthetic phases, Nova radius).

## Constants
| Quantity | Value | Source | Notes |
|---|---|---|---|
| G | 6.67430 × 10⁻¹¹ m³ kg⁻¹ s⁻² (± 0.00015 in the mantissa) | JPL SSD astrodynamic parameters, https://ssd.jpl.nasa.gov/astro_par.html (CODATA 2018) | Defined in simulation-core (`G`). Verified 2026-12-22. |
| au | 149 597 870 700 m (exact by definition) | Same page, IAU 2012 Resolution B1 | Verified 2026-12-22. |

## Per-body seed values
GM is the quantity that ephemerides determine directly. Mass = GM / G is **derived**, and it carries G's relative uncertainty of 2.2 × 10⁻⁵, which is far larger than the GM uncertainty. The dynamics use only G·m, so that uncertainty cancels: G·(GM/G) gives back GM to within rounding.

### GM (m³/s²). Observed
Source: JPL SSD astrodynamic parameters, https://ssd.jpl.nasa.gov/astro_par.html, from Park et al. 2021, *AJ* 161:105 (DE440/DE441). The page lists planetary GM in km³/s², and the Sun's in m³/s². It gives **no uncertainties**. Transformation: km³/s² × 10⁹ → m³/s².

| Body | Published | Used (m³/s²) | Derived mass GM/G (kg) | Verified |
|---|---|---|---|---|
| Sun | 1.32712440041279419 × 10²⁰ m³ s⁻² | 1.32712440041279419e20 (identical binary64 to the literal `1.3271244004127942e20` in code) | 1.98840987e30 | Yes |
| Mercury | 22031.868551 km³ s⁻² | 2.2031868551e13 | 3.30100064e23 | Yes |
| Venus | 324858.592000 km³ s⁻² | 3.24858592e14 | 4.86730581e24 | Yes |
| Earth | 398600.435507 km³ s⁻² | 3.98600435507e14 | 5.97216840e24 | Yes |
| Mars (system) | 42828.375816 km³ s⁻² | 4.2828375816e13 | 6.41690901e23 | Yes |

Cross-check: JPL planetary physical parameters (https://ssd.jpl.nasa.gov/planets/phys_par.html, change log 2019-Dec-12, where masses were "updated from current estimates of GM") gives masses (10²⁴ kg) of Mercury 0.330103 ± 0.000021, Venus 4.86731 ± 0.00023, Earth 5.97217 ± 0.00028 and Mars 0.641691 ± 0.000030. Our derived masses agree to within those uncertainties. The NASA Planetary Fact Sheet (https://nssdc.gsfc.nasa.gov/planetary/factsheet/, last updated 13 November 2026) gives 0.330, 4.87, 5.97 and 0.642, and the Sun fact sheet (https://nssdc.gsfc.nasa.gov/planetary/factsheet/sunfact.html, last updated 9 May 2024) gives GM 132 712 × 10⁶ km³/s² and mass 1 988 400 × 10²⁴ kg. Both are consistent.

**GM choice, planet-only or system:**
- **Earth: planet only (no Moon).** The simulator has no Moon body. Folding the Moon's GM (4902.800118 km³/s², about 1.23 % of Earth's) into Earth would misstate Earth's mass, the quantity users see and edit. The cost is that Earth's orbit is seeded at the Earth–Moon barycenter's semi-major axis but with Earth's mass only. The circular speed √(G(M☉+m)/a) then differs from the EM-barycenter speed by about ½ × 1.23 % × m/M☉ ≈ 2 × 10⁻⁸ relative, which is negligible.
- **Mars: system GM.** It is the only Mars value on astro_par. Phobos and Deimos add about 1.1 × 10⁻³ km³/s² (not re-verified this session), so the system and planet-only values differ by about 2.5 × 10⁻⁸ relative, far below anything the simulator resolves.
- **Mercury and Venus have no satellites**, so the planet and system values are the same.
- **Sun**: GM☉ alone, not the solar-system total.

### Mean radius (m). Observed
Transformation: km × 10³ → m. Radii serve only as contact (exclusion) radii in the core.

| Body | Published | Used (m) | Uncertainty | Source | Verified |
|---|---|---|---|---|---|
| Sun | 695 700 km (volumetric mean radius) | 6.957e8 | none stated | NASA Sun Fact Sheet, https://nssdc.gsfc.nasa.gov/planetary/factsheet/sunfact.html | Yes, 695 700 km on the fact sheet |
| Mercury | 2439.4 km | 2.4394e6 | ± 0.1 km | JPL phys_par (Archinal et al. 2018) | Yes |
| Venus | 6051.8 km | 6.0518e6 | ± 1.0 km | JPL phys_par | Yes |
| Earth | 6371.0084 km | 6.3710084e6 | ± 0.0001 km | JPL phys_par | Yes |
| Mars | 3389.50 km | 3.3895e6 | ± 0.2 km | JPL phys_par | Yes |

IAU 2015 Resolution B3 defines the nominal solar radius R☉ᴺ = 6.957 × 10⁸ m (Mamajek et al. 2015, arXiv:1510.07674). The page for that paper was reached, but its abstract gives no numbers and the PDF text could not be extracted, so **the IAU figure itself was not re-verified this session**. The NASA value that was verified is numerically identical.

### Semi-major axis (m). Observed (mean element), used as a model circular radius
Source: JPL SSD "Approximate Positions of the Planets", https://ssd.jpl.nasa.gov/planets/approx_pos.html, Table 1: "Keplerian elements and their rates, with respect to the mean ecliptic and equinox of J2000", valid 1800 AD–2050 AD (Standish & Williams 1992). The table gives a₀ at J2000 in au. We ignore the rates ȧ (≤ 1.9 × 10⁻⁵ au/century). Uncertainty: none published. These are fitted mean elements, and the page states the accuracy of the resulting positions rather than of a. Transformation: au × 149 597 870 700 → m.

| Body | a (au) | Used (m) | Verified |
|---|---|---|---|
| Mercury | 0.38709927 | 5.79092265e10 | Yes |
| Venus | 0.72333566 | 1.08209475e11 | Yes |
| Earth ("EM Bary") | 1.00000261 | 1.49598261e11 | Yes. This is the Earth–Moon barycenter's value |
| Mars | 1.52371034 | 2.27943822e11 | Yes |

Cross-check: the NASA Planetary Fact Sheet "Distance from Sun" values (57.9, 108.2, 149.6 and 228.0 × 10⁶ km) agree to the digits shown.

## Model choices (not observations; the UI must label them)
- **Circular, coplanar, prograde orbits** at radius a. Real eccentricities (Mercury 0.206, Mars 0.093) and inclinations are discarded. The speed relative to the Sun is √(G(M☉ + m)/a), in the direction ẑ × r̂.
- **Synthetic phases.** Body k starts at angle k × 2.399963 rad (the golden angle) from +x. k is the body's catalog slot (Mercury 1, Venus 2, Earth 3, Mars 4, Nova 5). This is **not an ephemeris**, and simulated time has no calendar epoch.
- **Barycentric frame.** After seeding, every position and velocity is shifted so that the barycenter is at rest at the origin.
- **Nova** (the one user-added body) is **generated data**. Its mass and orbit come from the user, within limits. Its radius is R⊕ (m / M⊕)^(1/3), Earth's mean density, so it gets a plausible contact radius. Its catalog mass is reported as NaN.

## Contract interpretations (docs/contracts/wasm-v1.md)
These are points the contract leaves open, recorded for orchestrator review.
1. **Phase index after removal.** "Body k (catalog order, then Nova)" is read as the *catalog slot*, not the current array position. Removing Venus therefore does not move Earth's or Mars's starting phase. In the default config the two readings coincide.
2. **"At most one added body"** means at most one Nova *present at a time*. After Nova is removed, a new one may be added. The task's "Nova at most once" test checks that a second add is refused while one exists.
3. **Nova radius.** The contract does not specify it. We use an Earth-density radius (above).
4. **NOT_READY reads.** Before `lab_reset`, f64 queries (`lab_body`, `lab_elapsed_s`, drifts) return NaN, u32 queries return 0, and edits return 4. `lab_limit` works without a lab.
5. **`lab_step` with INVALID count** (> 20 000) sets `lab_steps_taken` to 0. `count = 0` returns OK with 0 steps.
6. **Removing a catalog body** is undone only by `lab_reset`. No "restore body" export exists.

## Test tolerances (justification; see crates/simulation-wasm/tests/lab.rs)
- **Barycenter and momentum at t = 0: ≤ 1e-13**, relative to Σm|x| and Σm|v|. Each is a cancellation of ≤ 6 rounded products, so the worst case is about 2nε ≈ 1.3e-15. The extra margin covers the shift arithmetic.
- **Earth period, Sun + Earth only: ≤ 1e-6 relative** to 2π√(a³/G(M☉+m)). Velocity Verlet's circular phase lag is 2πq²/3 per orbit, with q = 2πh/T ≈ 7.2e-4 (SCIENCE.md), so the relative period error should be q²/3 ≈ 1.71e-7. Measured: 1.7124461e-7, against a predicted 1.7124466e-7.
- **Earth period, default 5-body system: ≤ 1e-4.** Here the deviation is physical, not numerical. Perturbations from Mercury, Venus and Mars scale like Σm/M☉ ≈ 2.9e-6. Near conjunction this is amplified by up to (a/Δ)² ≈ 13 for Venus (Δ ≈ 0.28 au), giving about 4e-5. The 1e-4 tolerance is about 2.5× that estimate. Measured: 9.68e-6.
- **Energy drift after 1 simulated year (8766 steps): ≤ 4q²_Mercury ≈ 3.5e-5.** This is the SCIENCE.md bound, taken at the fastest orbit. Measured: −1.81e-11.
- **Momentum and angular-momentum drift after 1 year: ≤ 1e-11.** Pairwise Verlet conserves both exactly in exact arithmetic, so only roundoff remains. 1e-11 is the binary64 budget in SCIENCE.md. Measured: 2.7e-15 and 7.2e-15.

## Not re-verified this session
- IAU 2015 B3 nominal solar radius document text (the identical NASA value was verified).
- The Phobos and Deimos GM figure used in the planet-versus-system note above. It is used only for that order-of-magnitude statement and does not enter the code.
