# Data sources

## Preset 0, idealized inner system (TASK-0005)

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
- **Earth: planet only (no Moon).** Preset 0 has no Moon body. Folding the Moon's GM (4902.800118 km³/s², about 1.23 % of Earth's) into Earth would misstate Earth's mass, the quantity users see and edit. The cost is that Earth's orbit is seeded at the Earth–Moon barycenter's semi-major axis but with Earth's mass only. The circular speed √(G(M☉+m)/a) then differs from the EM-barycenter speed by about ½ × 1.23 % × m/M☉ ≈ 2 × 10⁻⁸ relative, which is negligible.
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
- **Nova** (the one user-added body) is **generated data**. Its mass and orbit come from the user, within limits. Its radius is R⊕ (m / M⊕)^(1/3), Earth's mean density, so it gets a plausible contact radius. The radius is recomputed whenever Nova's mass is edited, so a Nova created at mass m and one edited to m are identical (review M1a #4). Catalog radii never change on edits. Its catalog mass is reported as NaN.

## Contract interpretations (docs/contracts/wasm-v1.md)
These interpretations apply to the original preset under v1.1. Under v1.2, loading a preset also restores its defaults.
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

## Preset 1, Solar System (JPL Horizons), TASK-0011

### Ephemeris data

Retrieved 2026-12-22 UTC from the [JPL Horizons API](https://ssd-api.jpl.nasa.gov/doc/horizons.html), version 1.2. The states are ephemeris estimates fitted to observations. Horizons supplied no component uncertainties in these responses. The first set seeds the simulation at **2026-Jan-01 00:00 TDB** (JD 2461041.5). The second set, **2026-Jan-31 00:00 TDB** (JD 2461071.5), is a test fixture only. Both use geometric Cartesian position (km) and velocity (km/s) relative to the Solar System barycenter, with no aberration or light-time corrections. The J2000 ecliptic frame has the ICRF x-axis and an 84381.448 arcsecond obliquity per the Horizons output.

All 22 headers give **DE441** for center 0. The target sources at both epochs were DE441 for the Sun (10), Mercury (199), Venus (299), Earth (399) and Moon (301), mar099 for Mars (499), jup365_merged for Jupiter (599), sat441l for Saturn (699), ura184_merged for Uranus (799), nep098_merged for Neptune (899) and plu060_merged for Pluto (999). These IDs select body centers. Using system barycenter IDs would change the initial velocities.

The exact requests were issued sequentially from the worktree root. `%400` decodes to `@0`. Run manually only when reviewing new data. The converter checks headers and dates and copies the six decimal components into `crates/simulation-wasm/src/horizons.rs` and `crates/simulation-wasm/tests/fixtures/day30.rs`. Builds and tests use those checked-in files offline.

```sh
mkdir -p target/horizons && for jd in 2461041.5 2461071.5; do
  for id in 10 199 299 399 301 499 599 699 799 899 999; do
    out="target/horizons/$jd-$id.txt"
    curl -fsS --retry 2 --max-time 60 "https://ssd.jpl.nasa.gov/api/horizons.api?format=text&COMMAND=$id&OBJ_DATA=NO&EPHEM_TYPE=VECTORS&CENTER=%400&TLIST=$jd&TIME_TYPE=TDB&REF_PLANE=ECLIPTIC&REF_SYSTEM=ICRF&OUT_UNITS=KM-S&VEC_TABLE=2&VEC_CORR=NONE&CSV_FORMAT=YES" -o "$out" || exit 1
    grep -E 'Target body name|^246' "$out" || exit 1
  done
done
node scripts/data/horizons.mjs
```

### Physical parameters and model choices

The first five bodies share the values above. Additional measured or fitted quantities were checked 2026-12-22 against the [JPL DE440 GM table](https://ssd.jpl.nasa.gov/astro_par.html), [planetary and dwarf planet mean radii](https://ssd.jpl.nasa.gov/planets/phys_par.html) and [satellite mean radii](https://ssd.jpl.nasa.gov/sats/phys_par/). The GM table gives no uncertainties. The satellite table independently lists lunar GM as 4902.800 ± 0.001 km³/s². Convert GM by multiplying by 10⁹ and mean radii by 1000. Catalog mass in kg is the SI GM divided by G.

| Body | GM (km³/s²) | GM (m³/s²) | Mean radius (km) | Radius (m) |
|---|---:|---:|---:|---:|
| Jupiter system | 126712764.100000 | 1.267127641e17 | 69911 ± 6 | 69911000 |
| Saturn system | 37940584.841800 | 3.79405848418e16 | 58232 ± 6 | 58232000 |
| Uranus system | 5794556.400000 | 5.7945564e15 | 25362 ± 7 | 25362000 |
| Neptune system | 6836527.100580 | 6.83652710058e15 | 24622 ± 19 | 24622000 |
| Moon | 4902.800118 | 4.902800118e12 | 1737.4 ± 0.1 | 1737400 |
| Pluto system | 975.500000 | 9.755e11 | 1188.3 ± 1.6 | 1188300 |

Earth and the Moon have separate masses. Mars, the giant planets and Pluto approximate each unresolved system by its total GM at the primary's center and use the primary's radius for contact. A mass edit on one of these bodies scales that system mass. In particular, the Pluto value includes Charon.

The adapter subtracts the Sun's vector from each input and multiplies all six components by 1000 for SI. Field 8 is the norm of this initial heliocentric position, even for the Moon. A mass edit restarts at the epoch with the same heliocentric catalog positions and velocities. Generated Nova uses a circular orbit in this plane at golden-angle slot 1 + the body count before insertion, held fixed through removals. Each rebuild subtracts the new mass-weighted position and velocity of the modeled bodies. Absolute coordinates can therefore change on an edit. The unedited preset gave |Σmx|/Σm|x| = 3.69e-17 and |Σmv|/Σm|v| = 1.95e-16 after the shift, below the 1e-13 cancellation budget.

### One-year numerical check

At h = 3600 s, the core tests q = h√((GM⊕ + GM☾)/r³) ≤ 0.1. The initial Earth–Moon distance of 361026011 m gives q = 0.0105419. Sampling the initial state and every step through 8766 steps gave 356644212–406442784 m and a peak q of 0.0107368. The limit is 9.31 times the peak phase, leaving a minimum margin of **0.0892632 rad**. Earth's heliocentric distance ranged from 0.98330206 to 1.01664413 au. These checks cover one unedited Julian year only.

### Thirty-day regression

Compare Euclidean errors in heliocentric position and velocity after 720 steps. Subtract the contemporaneous Sun separately in each dataset so a different barycenter or uniform drift cancels. The last column of measurements repeats the position comparison with 1440 steps of 1800 s using the same initial state. Reproduce with `cargo test -p simulation-wasm --test horizons -- --nocapture --test-threads=1`.

| Body | Error (km) | Error (m/s) | Half-step error (km) | Limits (km, m/s) |
|---|---:|---:|---:|---:|
| Mercury | 94.7206 | 0.0922515 | 20.1223 | 200, 0.2 |
| Venus | 17.5608 | 0.00437245 | 4.43138 | 40, 0.01 |
| Earth | 7.69625 | 0.00269856 | 1.99302 | 16, 0.006 |
| Mars | 1.89947 | 0.00005591 | 0.47710 | 4, 0.00015 |
| Jupiter | 4242.657 | 1.10691 | 4242.647 | 9000, 2.5 |
| Saturn | 3647.176 | 0.959764 | 3647.177 | 8000, 2 |
| Uranus | 702.0271 | 0.169511 | 702.0271 | 1500, 0.4 |
| Neptune | 2326.9073 | 0.592222 | 2326.9073 | 5000, 1.3 |
| Moon | 79.2410 | 0.261259 | 20.5641 | 170, 0.55 |
| Pluto | 64980.701 | 39.5515 | 64980.701 | 140000, 85 |

The per-body limits round up twice the measured residuals from a preliminary Python Verlet calculation in the original barycentric frame. This allows a comparable additional error while catching large changes, including the roughly fourfold numerical increase expected from doubling h in a second-order regime. A single limit sized for Pluto would mask severe inner-planet errors. These are empirical regression thresholds for this epoch and duration.

For the inner planets and Moon, halving h reduces the position error by factors of 3.85–4.71, consistent with a large Verlet contribution. The outer residuals barely change. The body-center velocities include reflex motion about each system's barycenter. Without the moons' forces this component persists as an initial velocity offset. Even 1 m/s sustained for 30 days gives 2592 km. Pluto's residual corresponds to about 25 m/s over this span.

**Reflex check (added 2026-12-22 by Claude, TASK-0011 takeover).** To test that explanation, the system barycenters 5–9 were fetched at JD 2461041.5 with the same query as above (only `COMMAND` changed to 5, 6, 7, 8, 9; all headers DE441). The body-center minus barycenter velocity |Δv|, times 30 d (2.592e6 s), predicts each outer residual to within 6 %:

| System | \|Δx\| (km) | \|Δv\| (m/s) | \|Δv\| × 30 d (km) | Measured 30-day error (km) |
|---|---:|---:|---:|---:|
| Jupiter | 112.5 | 1.661 | 4305 | 4243 |
| Saturn | 271.6 | 1.323 | 3429 | 3647 |
| Uranus | 1163.3 | 0.274 | 710 | 702 |
| Neptune | 387.8 | 0.915 | 2372 | 2327 |
| Pluto | 2131.3 | 24.269 | 62905 | 64981 |

So the outer residuals come from modelling each system as one point at the primary's center while seeding the primary's own reflex velocity, not from integration error (halving h changes them by < 0.01 km) or relativity. The 2× limits still hold if the satellites' phase shifts the reflex term slightly. These barycenter vectors only justify the bound. They are not compiled in, and they are not regenerated by `scripts/data/horizons.mjs`. The inner-planet and Moon residuals are dominated by Verlet error (the 3.85–4.71× reduction at h/2). The remainder after halving (about 2 km for Earth) bounds the combined contribution of omitted asteroids, relativity and other model effects over 30 days. The comparison does not isolate individual satellite, asteroid, relativistic or other model effects. It gives no long-term prediction guarantee.
