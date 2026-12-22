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

## Builder (wasm-v1.3, TASK-0021)

Code: `crates/simulation-wasm/src/lab.rs` (`STAR_KINDS`, `TEMPLATES`, `archetype`, `CATALOG_ALBEDO`). Tests: `crates/simulation-wasm/tests/builder.rs`. Every page below was read on **2026-12-22**, by direct download (curl) unless marked otherwise, and each value was checked against the returned text.

### Star kinds (`lab_add_star`, `lab_add_companion`)
| Kind | Mass | Radius, L, T_eff | Class |
|---|---|---|---|
| 0 Red dwarf, 1 Sun-like, 2 F-type, 3 B-type | 0.2, 1.0, 1.4, 8.0 M☉ (astro-models `Preset`, Z = 0.02) | Tout et al. (1996) ZAMS fits via `astro_models::zero_age_star`; T_eff from Stefan–Boltzmann. See docs/models/ASTRO_MODELS.md | Empirical fit (generated) |
| 4 Sun (present day) | GM☉ / G (JPL DE440, above) | R = 6.957e8 m, L = 3.828e26 W (IAU 2015 B3 nominal, as in astro-models), T_eff = 5772 K (IAU 2015 B3 nominal) | Observed (nominal) |
| 5 Black hole | 10 M☉ (model choice) | Contact radius = Schwarzschild radius 2GM/c² ≈ 29.5 km, c = 299 792 458 m/s (exact). No L or T_eff | Newtonian point-mass approximation; relativistic effects not modelled |

The catalog Sun in presets 0 and 1 reports kind 0 and star-kind id 4 with the same L and T_eff. The 5772 K figure was not re-read from the IAU resolution text this session (the astro-models note on IAU B3 applies); it is consistent with L and R: 4πR²σT⁴ = 3.8280e26 W.

Mass edits on builder stars: limits are [0.1, 10] × the kind's default mass, clipped to 0.1–100 M☉ for kinds 0–3 (the Tout domain). Kinds 0–3 recompute R, L and T_eff with `zero_age_star`. Kind 5 recomputes its Schwarzschild radius. Kind 4 keeps the observed R. Since v1.5 its L and T_eff (and the catalog Sun's) are the observed values only at the observed mass; at any other mass, after an edit or a merge, they come from the zero-age relation at Z = 0.02 (`lab_derived` field 8 = 1). Outside 0.1–100 M☉ a zero-age star has no L or T_eff (NaN). The limits are exported as `lab_star_kind_limit(kind, 0|1)` (v1.5).

### Catalog templates 0–9 (`lab_add_body`)
Mass and radius are the catalog values above (Mercury … Pluto), with the same limits as a catalog mass edit, [0.1, 10] × the catalog mass. The radius stays the observed catalog radius at any mass, as for catalog mass edits.

**Bond albedo** (used only by `lab_derived` field 4), from the NASA NSSDCA fact sheets, https://nssdc.gsfc.nasa.gov/planetary/factsheet/<body>fact.html, "Bond albedo" row, planet column:

| Body | Bond albedo | Page last updated |
|---|---:|---|
| Mercury | 0.068 | 11 Jan 2024 |
| Venus | 0.77 | 11 Jan 2024 |
| Earth | 0.294 | 15 Nov 2024 |
| Mars | 0.250 | 19 May 2025 |
| Jupiter | 0.343 | 2 Oct 2024 |
| Saturn | 0.342 | 18 Mar 2025 |
| Uranus | 0.300 | 2 Oct 2024 |
| Neptune | 0.290 | 3 Oct 2024 |
| Moon | 0.11 | 11 Jan 2024 |
| Pluto | 0.72 | 11 Jan 2024 (the 0.25 lower on that page is Charon's) |

**Note:** the task's acceptance text assumed Earth A = 0.306, an older fact-sheet value. The current Earth sheet gives 0.294 (with a black-body temperature of 254.0 K). We use the cited 0.294. At 1 au with L☉ it gives 255.1 K (0.306 would give 254.0 K).

### Archetypes 10–17 ("generated archetype")
Each archetype's default mass and radius are those of one measured **representative body**. The radius at any other mass follows R = R₀ (m/m₀)^S, anchored at the representative, with S the Chen & Kipping (2017) power-law index for the class that contains m₀. Mass limits are [0.5, 2] × m₀, clipped to that class, so the index is used only inside the class it was fitted to. Below the Chen & Kipping sample (M < 2 × 10²¹ kg, "the most massive body which is known to not be in hydrostatic equilibrium") we use constant bulk density (S = 1/3) instead.

Exoplanet values: NASA Exoplanet Archive, Planetary Systems table, default parameter set (`default_flag = 1`), columns `pl_bmasse` and `pl_rade`, queried through the TAP service: `https://exoplanetarchive.ipac.caltech.edu/TAP/sync?query=select pl_name,pl_bmasse,pl_bmasseerr1,pl_bmasseerr2,pl_rade,pl_radeerr1,pl_radeerr2,pl_refname from ps where default_flag=1 and pl_name in ('Kepler-10 b','GJ 1214 b','HD 209458 b','GJ 436 b','LHS 1140 b')&format=csv`. Earth units are converted with the catalog M⊕ (GM⊕/G) and R⊕ = 6371.0084 km. The Archive documentation pages read did not state its own R⊕ convention; an equatorial 6378.1 km would change the radii by 0.11%, far below the measurement errors.

| Template | Representative | m₀ | R₀ | Reference (Archive) | S, class | Mass limits | Kind |
|---|---|---|---|---|---|---|---|
| 10 Super-Earth | Kepler-10 b | 3.24 ± 0.32 M⊕ | 1.47 +0.03/−0.02 R⊕ | Bonomo et al. 2025 | 0.589, Neptunian | 2.04–6.48 M⊕ | planet |
| 11 Mini-Neptune | GJ 1214 b | 8.41 +0.36/−0.35 M⊕ | 2.733 +0.033/−0.031 R⊕ | Mahajan et al. 2024 | 0.589, Neptunian | 4.205–16.82 M⊕ | planet |
| 12 Hot Jupiter | HD 209458 b | 232.0159 ± 12.7132 M⊕ | 15.58051 ± 0.22418 R⊕ | Stassun et al. 2017 | −0.044, Jovian | 0.414 M_J–464.03 M⊕ | planet |
| 13 Ice giant | GJ 436 b (warm Neptune) | 22.1 ± 2.3 M⊕ | 4.17 ± 0.168 R⊕ | Maciejewski et al. 2014 | 0.589, Neptunian | 11.05–44.2 M⊕ | planet |
| 14 Ocean world | LHS 1140 b (water-world **candidate**) | 5.6 ± 0.19 M⊕ | 1.73 ± 0.025 R⊕ | Cadieux et al. 2024 | 0.589, Neptunian | 2.8–11.2 M⊕ | planet |
| 15 Rocky world | Mars (catalog GM/G, 3389.5 km) | 0.1074 M⊕ | 0.532 R⊕ | JPL, above | 0.2790, Terran | 0.0537–0.2149 M⊕ | planet |
| 16 Asteroid | 1 Ceres | 938.416 ± 0.013 × 10¹⁸ kg | 469.7 km (mean) | JPL SSD dwarf-planet table, https://ssd.jpl.nasa.gov/planets/phys_par.html (Park et al. 2016) | 1/3, constant density | 0.5–2 × m₀ | small body |
| 17 Comet | 1P/Halley nucleus | 3.2 ± 1.2 × 10¹⁴ kg | 5.2 ± 1.0 km (effective) | Sosa & Fernández 2009, MNRAS 393, 192, arXiv:0811.0745, §6.2.1 (radius from Keller et al. 1987) | 1/3, constant density | 0.5–2 × m₀ | small body |

- **Halley mass is a model estimate** (from non-gravitational forces), not a direct measurement; the paper lists other estimates of 1.3–3.1 × 10¹⁴ kg (Rickman 1989) and 3 × 10¹⁴ kg (Sagdeev et al. 1987). NASA pages give no mass (the NASA Science page gives "15 kilometers by 8 kilometers" and, inconsistently, an 11 km diameter). The comet is placed on a circular orbit for now (contract).
- Archetype albedo: the contract default 0.3 for all of 10–17 (no cited per-archetype value). Ceres and Halley are much darker (the NASA Science page gives Halley "an albedo of 0.03", a geometric value), so their T_eq is a lower bound.
- The ocean-world representative's water content is a published interpretation, not a measurement. The "super-Earth" representative lies in Chen & Kipping's Neptunian class by mass (they place the Terran–Neptunian transition at 2.04 M⊕); its measured radius is kept and only the slope comes from that class.

**Chen & Kipping 2017** (ApJ 834, 17; arXiv:1603.08614v2), Table 1 medians with 68.3% credible intervals, read from the arXiv HTML version (https://arxiv.org/html/1603.08614v2) on 2026-12-22:

| Quantity | Value |
|---|---|
| S Terran | 0.2790 −0.0094 +0.0092 (radius scatter 4.03 −0.64 +0.94 %) |
| S Neptunian | 0.589 −0.031 +0.044 (14.6 −1.3 +1.7 %) |
| S Jovian | −0.044 −0.019 +0.017 (7.37 −0.45 +0.46 %) |
| Terran → Neptunian | 2.04 −0.59 +0.66 M⊕ |
| Neptunian → Jovian | 0.414 −0.065 +0.057 M_J (we use M_J = catalog Jupiter-system GM / G) |
| Jovian → Stellar | 0.0800 −0.0072 +0.0081 M☉ (above every limit used here) |
| Sample domain | 2 × 10²¹ kg < M < 0.87 M☉ |

The relation is a population mean with the intrinsic scatter above; the anchored radius is "generated", not a prediction for a specific planet. Class: Approximation.

### Placement and edits (model choices)
- `lab_add_star` places the star as given (z = 0). While fewer than two bodies exist, the staged state is reported unchanged. Once a System exists, every rebuild shifts to the barycentric frame (v1), and in preset 2 the stored states are replaced by the shifted ones, so `lab_set_state` writes the same coordinates `lab_body` reads. In presets 0 and 1, builder coordinates are heliocentric config coordinates (before the barycenter shift).
- `lab_add_companion` accepts only builder stars as hosts. The pair is placed at separation s along the golden-angle direction of the next insertion, with relative speed √(G(m₁+m₂)/s) prograde, and the pair's barycenter keeps the host's prior position and velocity.
- `lab_add_body` places the body at host + a r̂, with velocity host + √(G(M+m)/a) (ẑ × r̂). The host gets no recoil (the global barycenter shift absorbs the momentum), so the relative orbit is exactly circular at t = 0. Phase: insertion k (1-based, counting `lab_add_body` and `lab_add_companion`, never decremented) at k × 2.399963 rad. Orbits must exceed the sum of the radii.
- Field 8 (v1.3 clarification): the starting distance from the body's host star. For a body placed directly around a star this is a. For a moon placed around a planet it is the distance from that planet's star (recorded at insertion). `lab_add_star` stars report 0, companions report s.
- Mass edits on builder bodies keep the stored initial states (as under the epoch preset) and apply the template or star-kind radius rule. Under preset 0, a catalog body still gets a recomputed circular velocity, and builder bodies placed around it do not follow.
- Names are "<template> n" or "Star n" with the smallest unused n.

### Derived observables (`lab_derived`, display only)
| Field | Computation | Class |
|---|---|---|
| 0 host | wasm-v1.5 Hill rule: bodies in decreasing mass (lower index first on ties); the first is dominant (NaN, unbounded Hill sphere). Each other body's host is the least massive more-massive body whose Hill sphere r_H = d (m/3M)^(1/3) contains it, with d its current distance from its own host of mass M; otherwise the dominant body. NaN for a lone body | Approximation (Hill radius to leading order in m/M, current distance instead of a) |
| 1–3 a, e, P | Osculating two-body elements relative to the host with μ = G(m + M): a = −μ/2ε, e = \|(v × h)/μ − r̂\|, P = 2π√(a³/μ); NaN if ε ≥ 0 | Established theory; other bodies ignored |
| 4 T_eq | F = Σ_j L_j/(4πd_j²) over stars at current distances d_j, using field 6. T_eq⁴ = f(1−A)F/σ with f = 1/4 and Bond albedo A from field 9 (default 0.3). NaN for stars and black holes, with no stars, with any unknown stellar luminosity, or at or inside a star’s contact radius | Approximation |
| 5 HZ status | Kopparapu et al. (2014) conservative 1 M⊕ zone of the most luminous star at the current distance. −1 inside, 0 within, 1 outside. NaN for stars and black holes, with no stars, with any unknown stellar luminosity, or when the brightest star’s T_eff is outside 2600–7200 K | Empirical fit |
| 6, 7 L, T_eff | Per star kind (above); NaN for non-stars and black holes | As per star kind |
| 8 class of 6, 7 | 0 observed (IAU nominal, present-day Sun at its observed mass), 1 empirical fit (zero-age relation); NaN when 6 and 7 are NaN | (adapter addition for the v1.5 "its derived classification says so") |

If any star (body kind 0) has a non-finite luminosity, fields 4 and 5 return NaN for every body. For example, after two 80 M☉ stars merge, the 160 M☉ remnant exceeds the model’s 100 M☉ limit. Neither the total flux nor the brightest star can be determined. A black hole (body kind 4) has NaN luminosity by design and emits no starlight in this model. It contributes no term and leaves estimates from other stars available.

The adapter's `Lab::equilibrium_temperature` sums bolometric flux F in W/m² with luminosities in W and distances in m. σ is the Stefan–Boltzmann constant. For a luminous star, L = 4πR_ph²σT_eff⁴ defines the photospheric (radiating) radius R_ph. The displayed contact radius (`lab_body` field 1) can differ from R_ph after a merger or a mass edit to the catalog Sun. See [the model checks](models/ASTRO_MODELS.md) for both cases.

Earth in preset 1 at the epoch (measured by `earth_and_venus_in_the_horizons_preset`): a = 0.99919 au, e = 0.01591, P = 364.82 d, T_eq = 257.28 K at 0.9833 au (A = 0.294), HZ status 0. Earth here is the planet alone, so its heliocentric osculating elements carry the lunar reflex (≈ 12.4 m/s on 29.8 km/s, so Δa/a up to ≈ 8e-4), which accounts for the offsets from the EMB values 1.000003 au and 0.0167. Venus reads −1 and Jupiter +1. Under the v1.5 Hill rule the Moon's host is Earth, with a = 384 469 km, e = 0.0629 and P = 27.29 d at the epoch, against the NSSDCA Moon fact sheet means of 384 400 km, 0.0549 and 27.3217 d (read 2026-12-22). The osculating e differs from the mean by solar perturbation (evection, ≈ ±0.02 in e). Under the v1.3 rule (largest acceleration) it was the Sun.

## Encounters (wasm-v1.4, TASK-0021 follow-up)
Numerical method, not data. `lab_step` advances each 3600 s interval with core `System::step_substepped` on a system built with `System::with_substeps` (docs/SCIENCE.md, core v2.1).
- **Bit identity.** When no guard trips, an interval is one velocity Verlet step of 3600 s with the same arithmetic as v1 `step`. `presets_are_bit_identical_to_plain_steps` checks presets 0 (3000 steps) and 1 (1500 steps) bit for bit against `System::new` + `step`, with 1 substep per interval.
- **Merges** are perfectly inelastic and conserve mass and linear momentum. Without a black hole, volumes add and the heavier body survives (lower index on ties). A surviving star keeps that contact radius while its L and T_eff follow its new mass and age within the model's domain. The adapter drops the absorbed entry and rebuilds later edits from the merged configuration. Energy drift includes the kinetic energy lost on contact.
- **Black-hole exception.** The [TASK-0068 merge rule](tasks/TASK-0068-compact-merges.md) keeps the black hole even if it is lighter. For two black holes the heavier survives (lower index on ties). Core sets the contact radius to 2GM/c² at the combined mass on each merge, even if rounding leaves the mass unchanged, before testing further contacts in the same interval. This is a modelling choice. The remnant contributes no starlight.
- `lab_merge(i, 1)` is the simulated time at the **end** of the interval in which the merge happened (one-step resolution; core does not report the substep time). `lab_merge(i, 2)` is the absorbed body's catalog slot (CATALOG index: Sun 0, Mercury 1 … Pluto 10) for catalog bodies, and otherwise its index just before the merge. `lab_merge(i, 0)` follows later merges in the same call, so a survivor that was itself absorbed resolves to its absorber's index.
- **Work budget.** Each interval is charged n(n−1)/2 × (4s − 2 + 2k) pair evaluations, with s the accepted substeps and k the merges: 2 force evaluations per accepted substep, plus an upper bound of 2 for each of the s − 1 rejected bisection trials and each merge retry. Before each interval the call stops, returning OK, once the total reaches 2 000 000. One interval can overshoot by at most its own cost. Unsubdivided, this allows 20 000 steps for up to 10 bodies, 18 182 for 11 (preset 1) and 8 334 for 16. The worker must loop on `lab_steps_taken`.
- A merge down to one body stops the call (OK); `lab_runnable` is then 0 and `lab_step` returns NOT_READY.

## Overlays and builder metadata (wasm-v1.6, TASK-0032)
No new data. Relations and checks: docs/models/ASTRO_MODELS.md, "Adapter overlays (wasm-v1.6)".
- `lab_template_default(t)` and `lab_star_kind_default(k)` return the default masses already listed under "Builder" above: catalog GM/G for templates 0–9, the archetype masses for 10–17, the astro-models presets for star kinds 0–3, the DE440 GM/G for kind 4 and 10 M☉ for kind 5. A test checks that each one equals the mass `lab_add_body` or `lab_add_star` actually places. Unknown ids give NaN.
- `lab_body` field 12 is 1 for any body added through `lab_add_star`, `lab_add_companion` or `lab_add_body`, and for Nova. It is 0 for catalog and Horizons bodies.
- Overlay inputs are the current simulated masses, radii, L and T_eff, not catalog values, so they follow edits and merges.

## Relativity (TASK-0036, crates/relativity)
Equations, tolerances and the full validation table: docs/models/RELATIVITY.md. Constants and reference values, read 2026-12-22:
- c = 299 792 458 m/s exact: NIST CODATA, https://physics.nist.gov/cgi-bin/cuu/Value?c
- Muon mean lifetime 2.1969811(22) µs: https://en.wikipedia.org/wiki/Muon
- Light deflection at the solar limb 1.75″: https://en.wikipedia.org/wiki/Tests_of_general_relativity (inputs: DE440 GM☉ and IAU nominal R☉, as above)
- Schwarzschild radius of the Sun 2.95e3 m: https://en.wikipedia.org/wiki/Schwarzschild_radius
- Photon sphere 3GM/c² = 1.5 r_s: https://en.wikipedia.org/wiki/Photon_sphere ; ISCO 6GM/c² = 3 r_s: https://en.wikipedia.org/wiki/Innermost_stable_circular_orbit
- Photon orbit equation (first-order form): https://en.wikipedia.org/wiki/Schwarzschild_geodesics
- Circular-orbit clock rate √(1 − 1.5 r_s/r) and Earth surface clock loss ≈ 0.0219 s/yr: https://en.wikipedia.org/wiki/Gravitational_time_dilation
- GM⊕ = 3.986004418e14 m³ s⁻²: https://en.wikipedia.org/wiki/Standard_gravitational_parameter ; equatorial radius 6378.137 km: https://nssdc.gsfc.nasa.gov/planetary/factsheet/earthfact.html
- I_ν/ν³ invariant: https://en.wikipedia.org/wiki/Relativistic_beaming ; aberration sign convention: https://en.wikipedia.org/wiki/Relativistic_aberration ; Doppler: https://en.wikipedia.org/wiki/Relativistic_Doppler_effect

Derived, not quoted: b_c = (3√3/2) r_s, the second-order photon equation, bolometric D⁴. Not used (unverified): Bailey et al. (1977) muon storage ring γ and lifetime.

## Nearby stars (TASK-0046)

Data: `apps/web/public/data/nearby-stars.json` (53 rows, one per object with its own parallax; companions are nested in their primary's row). Code: `apps/web/src/stars/catalog.ts`. Tests: `tests/e2e/stars-unit.mjs`. Geometry and display rules: docs/models/CATALOGS.md. Everything was retrieved on **2026-12-22** through an automated fetch agent. Facts only; no prose was copied.

### Sources and licences
| Key | Source | Licence | Used for |
|---|---|---|---|
| `gaia-dr3` | Gaia Collaboration, Vallenari et al. 2023, A&A 674, A1 (Gaia DR3). DR3 astrometry is the EDR3 solution (Gaia Collaboration, Brown et al. 2021, A&A 649, A1): all 42 index parallaxes cited as EDR3 equal the DR3 archive values to 4 decimals. Archive: https://gea.esac.esa.int/archive/ | CC BY-NC 3.0 IGO (corrected 2026-12-22 from "CC BY-SA 3.0 IGO" after TASK-0083 read https://www.cosmos.esa.int/web/gaia-users/license), credit "ESA, Gaia DPAC", attribution required, non-commercial. The page credits ESA/Gaia/DPAC in its provenance panel. The exact acknowledgement wording on the Gaia site was not re-read in this session | Parallax and its error for 42 rows |
| `wikipedia-index` | Wikipedia, "List of nearest stars", revision 1389954839, https://en.wikipedia.org/wiki/List_of_nearest_stars | CC BY-SA 4.0. Only facts (numbers, names, classes) were taken | Used as an index for every row: names, J2000 RA/Dec as printed (0.1 s, 1″), spectral type (the page cites RECONS, "The One Hundred Nearest Star Systems", 2007), V or J magnitude, mass estimate, companions |
| `akeson2021`, `bedin2024`, `kirkpatrick2021`, `abuter2024`, `torres2010`, `simbad-index`, `gaia-dr2-index`, `gatewood2003`, `leggett2012`, `kirkpatrick2019`, `fontanive2024` | Primary papers that the index cites for the 11 parallaxes not taken from Gaia DR3 (full citations in the JSON `sources`) | Citation only. None was read in this session | Parallax for 11 unverified rows |

Not reachable from this session, so not used as checks: SIMBAD (sim-id, sim-basic and TAP all returned HTTP 404 to the fetch agent), RECONS (www.recons.org and astro.gsu.edu: TLS certificate rejected), and Mamajek's dwarf colour/T_eff table (HTTP 404). A second, compact Gaia query returned HTTP 503; the first query's response was used.

### What "verified" means
One ADQL query on the ESA Gaia archive TAP service:
`SELECT source_id, ra, dec, parallax, parallax_error, phot_g_mean_mag, ruwe FROM gaiadr3.gaia_source WHERE parallax > 199 ORDER BY parallax DESC` (HTTP 200, 54 rows). The fetch agent compared each claimed parallax and error with the response and reported the matching `source_id`, parallax and error to 4 decimals, and RA/Dec to 0.01°. A row is `verified` when:
- its parallax and parallax error equal a returned source to 4 decimals, and
- its J2000 position lies within 0.06° of that source's epoch-2016.0 position. Barnard's Star, the fastest mover here, shifts 0.047° between the two epochs, and the Gaia positions were read rounded to 0.01°.

Only parallax, parallax error and position are verified. Spectral type, magnitude, mass and companions stay index values on every row, and the page says so. The 42 rows checked against the archive (source_id, parallax ± error in mas, Gaia RA, Dec in degrees at epoch 2016.0) are below. Since the erratum of 2026-12-22 (below), 39 of them are `verified` and 3 (marked †) have status `companion`: the source is the named object's companion. `tests/e2e/stars-unit.mjs` (`ARCHIVE`) holds the same transcription and fails if the JSON drifts from it.

| Row | Gaia DR3 source_id | Parallax (mas) | Gaia RA, Dec (°) |
|---|---|---|---|
| Proxima Centauri | 5853498713190525696 | 768.0665 ± 0.0499 | 217.39, -62.68 |
| Barnard's Star | 4472832130942575872 | 546.9759 ± 0.0401 | 269.45, 4.74 |
| Wolf 359 | 3864972938605115520 | 415.1794 ± 0.0684 | 164.10, 7.00 |
| Lalande 21185 | 762815470562110464 | 392.7529 ± 0.0321 | 165.83, 35.95 |
| Sirius A † | 2947050466531873024 (Sirius B) | 374.4896 ± 0.2313 | 101.29, -16.72 |
| Ross 154 | 4075141768785646848 | 336.0266 ± 0.0317 | 282.46, -23.84 |
| Ross 248 | 1926461164913660160 | 316.4812 ± 0.0444 | 355.48, 44.17 |
| Epsilon Eridani | 5164707970261890560 | 310.5773 ± 0.1355 | 53.23, -9.46 |
| Lacaille 9352 | 6553614253923452800 | 304.1354 ± 0.0200 | 346.50, -35.85 |
| Ross 128 | 3796072592206250624 | 296.3053 ± 0.0302 | 176.94, 0.80 |
| 61 Cygni A † | 1872046574983497216 (61 Cygni B) | 286.0054 ± 0.0289 | 316.75, 38.76 |
| Struve 2398 A | 2154880616774131840 | 283.8401 ± 0.0220 | 280.68, 59.64 |
| Groombridge 34 A | 385334230892516480 | 280.7068 ± 0.0203 | 4.61, 44.02 |
| DX Cancri | 703790044252850688 | 279.2496 ± 0.0637 | 127.45, 26.77 |
| Epsilon Indi A | 6412595290592307840 | 274.8431 ± 0.0956 | 330.87, -56.80 |
| Tau Ceti | 2452378776434477184 | 273.8097 ± 0.1701 | 26.01, -15.93 |
| GJ 1061 | 4848140361962951552 | 272.1615 ± 0.0316 | 54.00, -44.51 |
| YZ Ceti | 2358524597030794112 | 269.0573 ± 0.0337 | 18.13, -17.00 |
| Luyten's Star | 3139847906307949696 | 264.1269 ± 0.0413 | 111.85, 5.21 |
| Teegarden's Star | 35227046884571776 | 260.9884 ± 0.0934 | 43.27, 16.86 |
| Kapteyn's Star | 4810594479418041856 | 254.1986 ± 0.0168 | 77.96, -45.04 |
| Lacaille 8760 | 6583272171336048640 | 251.9124 ± 0.0352 | 319.30, -38.87 |
| SCR 1845−6357 A | 6439125097427143808 | 249.6651 ± 0.1330 | 281.30, -63.96 |
| DENIS J1048−3956 | 5393446658454453632 | 247.2156 ± 0.0512 | 162.05, -39.94 |
| Wolf 1061 | 4330690742322011520 | 232.1390 ± 0.0268 | 247.57, -12.67 |
| Van Maanen's Star | 2552928187080872832 | 231.7800 ± 0.0183 | 12.30, 5.38 |
| Gliese 1 | 2306965202564744064 | 230.0970 ± 0.0362 | 1.38, -37.37 |
| TZ Arietis | 76868614540049408 | 223.7321 ± 0.0699 | 30.06, 13.04 |
| Wolf 424 A | 3902874650601954816 | 223.4775 ± 0.4665 | 188.31, 9.02 |
| Gliese 687 | 1637645127018395776 | 219.7898 ± 0.0210 | 264.10, 68.33 |
| Gliese 674 | 5951824121022278144 | 219.6463 ± 0.0262 | 262.17, -46.90 |
| LHS 292 | 3757613049856225792 | 219.3302 ± 0.0602 | 162.06, -11.34 |
| Gliese 440 | 5332606522595645952 | 215.6753 ± 0.0181 | 176.46, -64.84 |
| GJ 1245 A † | 2079073928612821760 (GJ 1245 B) | 214.5745 ± 0.0476 | 298.48, 44.41 |
| Gliese 876 | 2603090003484152064 | 214.0380 ± 0.0356 | 343.32, -14.27 |
| LHS 288 | 5254061535106490112 | 206.9698 ± 0.0448 | 161.09, -61.20 |
| GJ 1002 | 2441630500517079808 | 206.3500 ± 0.0474 | 1.68, -7.55 |
| DENIS 0255−4700 | 4752399493622045696 | 205.4251 ± 0.1857 | 43.77, -47.02 |
| Groombridge 1618 | 823773494718931968 | 205.3148 ± 0.0224 | 152.83, 49.45 |
| Gliese 412 A | 778947814402602752 | 203.8876 ± 0.0332 | 166.34, 43.53 |
| AD Leonis | 625453654702751872 | 201.4064 ± 0.0296 | 154.90, 19.87 |
| Gliese 832 | 6562924609150908416 | 201.3252 ± 0.0237 | 323.39, -49.01 |

Epsilon Eridani uses Gaia DR3 (310.5773 ± 0.1355 mas). The index gives Benedict et al. 2006 (HST, 311.37 ± 0.11 mas); the two differ by 0.79 mas, about 4.5 combined σ. Gaia astrometry of stars this bright (G ≈ 3.5) is less reliable, so treat this distance with care.

### Unverified rows (11)
| Row | Parallax (mas) | Source key |
|---|---|---|
| Alpha Centauri A | 750.81 ± 0.38 | `akeson2021` |
| Luhman 16 A | 500.993 ± 0.05 | `bedin2024` |
| WISE 0855−0714 | 439.0 ± 2.4 | `kirkpatrick2021` |
| Gliese 65 A | 371.92 ± 0.42 | `abuter2024` |
| EZ Aquarii A | 293.6 ± 0.9 | `torres2010` |
| Procyon A | 284.56 ± 1.26 | `simbad-index` |
| Kruger 60 A | 249.5 ± 0.1 | `gaia-dr2-index` |
| Ross 614 A | 244.07 ± 0.73 | `gatewood2003` |
| UGPS J0722−0540 | 242.8 ± 2.4 | `leggett2012` |
| WISE 1741+2553 | 214.3 ± 2.8 | `kirkpatrick2019` |
| WISE 1639−6847 | 212.67 ± 0.91 | `fontanive2024` |

- **Alpha Centauri A**: the index prints its V magnitude as "0.01" with no sign. The fetch could not tell whether a minus sign was lost, so `vMag` is null.
  - Rechecked 2026-12-22 (TASK-0104, WALKTHROUGH-0100 L3): no source already in this project's provenance settles the sign, and the Gaia G check (0.5 mag tolerance) cannot tell −0.01 from +0.01. `vMag` stays null; adding it needs a primary photometry source recorded here first.
- **Gliese 65**: the archive has two sources at this position, 5140693571158946048 (373.8443 ± 0.5009) and 5140693571158739840 (367.7119 ± 0.7418). Which one is A and which is B was not established, and they disagree by about 6 mas, as single-star solutions of a close binary can. The index's GRAVITY value is kept and marked unverified.

### Gaia DR3 sources in the response that the catalogue does not use
Identified by position only (inferred, not checked against SIMBAD): 1872046609345556480 (285.9949 ± 0.0599; first written here as 61 Cyg B, which was wrong: it is 61 Cyg A, see the erratum below); 2154880616774131712 (283.8378 ± 0.0287, Struve 2398 B); 385334196532776576 (280.6947 ± 0.0278, Groombridge 34 B); 6412596012146801152 (270.6580 ± 0.6896, G = 18.03, Epsilon Indi B pair unresolved); 3902874650602495232 (231.1185 ± 0.5119, Wolf 424 B; it disagrees with A by about 8 mas, so the binary solutions are suspect); 778947608243864320 (203.8323 ± 0.0500, Gliese 412 B). Beyond the 5 pc cut: 5955305209191546112 (199.6944, Gliese 682, 5.008 pc) and three sources at 40 Eridani (199.69, 199.61 and 199.45 mas). The catalogue places companions at their primary's position.

### Erratum 2026-12-22 (TASK-0094, review CLAUDE-0092 M1)
Three verification records named the companion's Gaia DR3 source as the primary's. The parallax, parallax error and position checks were right, but both components of each system share one parallax, so those checks could not tell the components apart. A V-against-Gaia-photometry check (below) does:

| Index row | Source checked in 2026-12-22 (TASK-0046) | That source is | The row's own Gaia DR3 source |
|---|---|---|---|
| Sirius A (V −1.46) | 2947050466531873024: G 8.524, BP − RP −0.278, predicted V 8.572 | Sirius B (DA2, index V 8.44) | None. Within 0.07° the archive has only faint sources without parallax (G 13.3–17.0, BP/RP excess factors 12–36). They look like artefacts around a V −1.46 star. |
| 61 Cygni A (V 5.21) | 1872046574983497216: G 5.451, BP − RP 1.715, predicted V 6.016 | 61 Cygni B (K7.0V, index V 6.03) | 1872046609345556480: 285.9949 ± 0.0599 mas, G 4.767, BP − RP 1.463, predicted V 5.190 |
| GJ 1245 A (V 13.46) | 2079073928612821760: G 11.908, BP − RP 3.823, predicted V 14.235 | GJ 1245 B (M6.0V, index V 14.01) | Most likely 2079074130463898624, 5.9″ away: a two-parameter solution (no parallax), G 11.535, BP − RP 3.701, predicted V 13.740. It may include the close companion GJ 1245 C. |

Inference, not catalogue lookup: components were identified from photometry and relative brightness. SIMBAD was not consulted. For 61 Cygni the positions agree as well: the source matched first lies south-east of the other, and B is south-east of A.

What changed: only those three `verification` records in `nearby-stars.json`, plus an erratum line in its `notes`. No index value changed. The rows still carry the companion's parallax, which is the system's parallax. Each record now has `status: "companion"`, with:
- `parallaxSourceId` and `parallaxComponent`: the source the values were checked against, and which companion it is;
- `componentSourceId`: the object's own source, or null;
- `erratum`: the reason, with its date.

The page labels these rows "Gaia DR3, companion's parallax (checked)" and explains them in the details panel. The catalog-v2 tiles were rebuilt with `scripts/catalog/build-tiles.mjs`. The rows are unchanged, except that 2947050466531873024, 1872046574983497216 and 2079073928612821760 no longer carry the names Sirius A, 61 Cygni A and GJ 1245 A. 39 rows are named. The tile sha256s in `index.json` changed with them. The view now labels those sources, and 1872046609345556480, as members of their systems.

Not changed, but uncertain: Wolf 424 A (3902874650601954816) and Wolf 424 B (3902874650602495232) have the same photometry (G 11.240 and 11.235), as do the index V values (13.18 and 13.17). The check cannot say which source is A. Both have poor astrometry (RUWE 13.9 and 6.1), and their parallaxes differ by 7.6 mas.

### Photometric check (catalog-v2 amendment 5)
- Relation: G − V = −0.02704 + 0.01424 x − 0.2156 x² + 0.01426 x³, with x = BP − RP and σ = 0.03017 mag. Source: Gaia EDR3 documentation release 1.1, section 5.5.1, "Relationships with other photometric systems" (Carrasco & Bellazzini), Table 5.7, Johnson–Cousins. Validity −0.5 < BP − RP < 5.0 (Table 5.8). The fit used Stetson (2000) standards with G < 13. Read 2026-12-22 at https://gea.esac.esa.int/archive/documentation/GEDR3/Data_processing/chap_cu5pho/cu5pho_sec_photSystem/cu5pho_ssec_photRelations.html. DR3 photometry is EDR3's.
- Test: residual = V(index) − (G − (G − V)(BP − RP)). It must satisfy |residual| ≤ **0.5 mag**. A source with BP − RP outside (−0.5, 5.0), with G ≥ 13, or with no V or BP − RP is "not tested" and is accepted. Code: `scripts/catalog/photometry.mjs`. `build-tiles.mjs` refuses to build, naming no row, if any verified index row is inconsistent. `tests/e2e/stars-v2-data.mjs` re-checks every named tile row.
- Why 0.5 mag: the tolerance is empirical. The 36 tested rows that are not mix-ups lie within −0.353 to +0.060 mag. Red M dwarfs sit below the relation, and their V magnitudes vary. The mix-ups give −0.775, −0.806 and −10.03. Each companion's own V fits its source (Sirius B −0.13, 61 Cyg B +0.01, GJ 1245 B −0.23).
- Audit of all 42 checked rows, against the source each was checked against: 36 consistent, 3 inconsistent (the erratum), 3 not tested. Of the three, SCR 1845−6357 A and DENIS J1048−3956 have BP − RP > 5. DENIS 0255−4700 has G 18.57, with archive `phot_bp_mean_flux_over_error` 6.0. Each of the three is the only Gaia source with a matching parallax within 0.2° of its index position.

| Row | Gaia DR3 source_id | Index V | G | BP − RP | Predicted V | V − predicted | Result |
|---|---|---|---|---|---|---|---|
| Proxima Centauri | 5853498713190525696 | 11.09 | 8.985 | 3.805 | 11.293 | -0.203 | consistent |
| Barnard's Star | 4472832130942575872 | 9.53 | 8.194 | 2.834 | 9.587 | -0.057 | consistent |
| Wolf 359 | 3864972938605115520 | 13.44 | 11.038 | 4.185 | 13.737 | -0.297 | consistent |
| Lalande 21185 | 762815470562110464 | 7.47 | 6.551 | 2.216 | 7.450 | 0.020 | consistent |
| Sirius A | 2947050466531873024 | -1.46 | 8.524 | -0.278 | 8.572 | -10.032 | **inconsistent: source is Sirius B** |
| Ross 154 | 4075141768785646848 | 10.43 | 9.126 | 2.834 | 10.520 | -0.090 | consistent |
| Ross 248 | 1926461164913660160 | 12.29 | 10.379 | 3.529 | 12.415 | -0.125 | consistent |
| Epsilon Eridani | 5164707970261890560 | 3.73 | 3.466 | 1.140 | 3.736 | -0.006 | consistent |
| Lacaille 9352 | 6553614253923452800 | 7.34 | 6.522 | 2.098 | 7.337 | 0.003 | consistent |
| Ross 128 | 3796072592206250624 | 11.13 | 9.601 | 3.033 | 11.171 | -0.041 | consistent |
| 61 Cygni A | 1872046574983497216 | 5.21 | 5.451 | 1.715 | 6.016 | -0.806 | **inconsistent: source is 61 Cygni B** |
| Struve 2398 A | 2154880616774131840 | 8.9 | 7.854 | 2.461 | 8.940 | -0.040 | consistent |
| Groombridge 34 A | 385334230892516480 | 8.08 | 7.219 | 2.164 | 8.080 | -0.000 | consistent |
| DX Cancri | 703790044252850688 | 14.78 | 12.167 | 4.398 | 15.089 | -0.309 | consistent |
| Epsilon Indi A | 6412595290592307840 | 4.69 | 4.323 | 1.297 | 4.663 | 0.027 | consistent |
| Tau Ceti | 2452378776434477184 | 3.49 | 3.300 | 1.051 | 3.534 | -0.044 | consistent |
| GJ 1061 | 4848140361962951552 | 13.09 | 10.995 | 3.665 | 13.165 | -0.075 | consistent |
| YZ Ceti | 2358524597030794112 | 12.02 | 10.437 | 3.197 | 12.156 | -0.136 | consistent |
| Luyten's Star | 3139847906307949696 | 9.86 | 8.576 | 2.758 | 9.905 | -0.045 | consistent |
| Teegarden's Star | 35227046884571776 | 15.14 | 12.263 | 4.529 | 15.323 | -0.183 | consistent |
| Kapteyn's Star | 4810594479418041856 | 8.84 | 8.064 | 2.027 | 8.829 | 0.011 | consistent |
| Lacaille 8760 | 6583272171336048640 | 6.67 | 5.984 | 1.854 | 6.635 | 0.035 | consistent |
| SCR 1845−6357 A | 6439125097427143808 | 17.39 | 14.005 | 5.113 | 17.690 |  | not tested (BP − RP 5.11292 outside the relation's domain) |
| DENIS J1048−3956 | 5393446658454453632 | 17.39 | 14.006 | 5.154 | 17.734 |  | not tested (BP − RP 5.153656 outside the relation's domain) |
| Wolf 1061 | 4330690742322011520 | 10.07 | 8.802 | 2.732 | 10.108 | -0.038 | consistent |
| Van Maanen's Star | 2552928187080872832 | 12.38 | 12.299 | 0.598 | 12.392 | -0.012 | consistent |
| Gliese 1 | 2306965202564744064 | 8.55 | 7.682 | 2.186 | 8.560 | -0.010 | consistent |
| TZ Arietis | 76868614540049408 | 12.27 | 10.681 | 3.188 | 12.392 | -0.122 | consistent |
| Wolf 424 A | 3902874650601954816 | 13.18 | 11.240 | 3.498 | 13.245 | -0.065 | consistent |
| Gliese 687 | 1637645127018395776 | 9.17 | 8.029 | 2.518 | 9.159 | 0.011 | consistent |
| Gliese 674 | 5951824121022278144 | 9.38 | 8.336 | 2.465 | 9.425 | -0.045 | consistent |
| LHS 292 | 3757613049856225792 | 15.6 | 12.837 | 4.581 | 15.953 | -0.353 | consistent |
| Gliese 440 | 5332606522595645952 | 11.5 | 11.423 | 0.286 | 11.463 | 0.037 | consistent |
| GJ 1245 A | 2079073928612821760 | 13.46 | 11.908 | 3.823 | 14.235 | -0.775 | **inconsistent: source is GJ 1245 B (G 208-45)** |
| Gliese 876 | 2603090003484152064 | 10.17 | 8.875 | 2.809 | 10.247 | -0.077 | consistent |
| LHS 288 | 5254061535106490112 | 13.9 | 11.859 | 3.681 | 14.045 | -0.145 | consistent |
| GJ 1002 | 2441630500517079808 | 13.76 | 11.774 | 3.675 | 13.953 | -0.193 | consistent |
| DENIS 0255−4700 | 4752399493622045696 | 22.92 | 18.573 | 4.873 | 22.000 |  | not tested (G 18.57293 outside the relation's domain) |
| Groombridge 1618 | 823773494718931968 | 6.59 | 5.961 | 1.722 | 6.530 | 0.060 | consistent |
| Gliese 412 A | 778947814402602752 | 8.77 | 7.913 | 2.104 | 8.731 | 0.039 | consistent |
| AD Leonis | 625453654702751872 | 9.32 | 8.204 | 2.565 | 9.372 | -0.052 | consistent |
| Gliese 832 | 6562924609150908416 | 8.66 | 7.740 | 2.240 | 8.657 | 0.003 | consistent |

- Archive query for this audit: anonymous POST to `https://gea.esac.esa.int/tap-server/tap/sync` (`FORMAT=csv`, User-Agent `space-lab-catalog-fetch/1.0`, no credentials or personal data). Run at 2026-12-22T13:59:27Z: HTTP 200, 48 375 rows, sha256 `850d9f821310349ecfa4a9c284d472d5ab48ff85d754e403a042fc392dd1fbd4`. The response was kept in the session scratchpad, not committed. ADQL: `SELECT source_id, ra, dec, parallax, parallax_error, pmra, pmdec, phot_g_mean_mag, bp_rp, phot_bp_mean_flux_over_error, phot_rp_mean_flux_over_error, phot_bp_rp_excess_factor, ruwe, astrometric_params_solved FROM gaiadr3.gaia_source WHERE <one 1 = CONTAINS(POINT('ICRS', ra, dec), CIRCLE('ICRS', raDeg, decDeg, 0.07)) per index row, joined by OR> ORDER BY source_id`. The G, BP − RP and parallax values above are also in the TASK-0083 response that the tiles copy, and the two responses agree for all 43 sources named in this erratum. The exception is 2079074130463898624, which has no parallax and appears only in this audit query.

### Model choices (labelled in the UI)
- Distance d = 1000/ϖ pc, with σ_d = d·σ_ϖ/ϖ to first order. The largest σ_ϖ/ϖ is 1.3% (WISE 1741+2553). 1 pc = 648000/π au (IAU 2015 B2), 1 au = 149 597 870 700 m (IAU 2012 B2), 1 ly = 365.25 × 86400 s × c, so 1 pc = 3.26156377716743 ly. These are exact definitions, derived here rather than quoted.
- Approximate colour: the class letter's representative temperature, the midpoint of the OpenStax ranges already used by the Learn panel's "Spectral classes" entry (O 35 000 K, which is a model choice because the O range is open-ended; B 20 000; A 8750; F 6750; G 5600; K 4450; M 3050 K), drawn through `scene/blackbody.ts`. No colour is claimed for white dwarfs (D) or for L, T and Y dwarfs.
- Marker sizes are fixed per kind and do not represent radius. Positions are not exaggerated.
- Lab note: shown only for ordinary stars that are single or a system's primary, with a mass, or a whole mass range, inside the builder's 0.1–100 M☉ domain (see Builder above).

## Gaia DR3 25 pc catalogue (catalog-v2, TASK-0083)

Data: `apps/web/public/data/stars-v2/index.json` plus five distance-shell tiles, `shell-0-5.json` … `shell-20-25.json` (5312 rows; 1.32 MB raw, 427 KB gzip in total at level 9). Contract: docs/contracts/catalog-v2.md. Scripts (manual, run once by the agent, never by the app or the gate): `scripts/catalog/fetch-gaia.mjs` and `scripts/catalog/build-tiles.mjs`. Offline check: `tests/e2e/stars-v2-data.mjs` (gate `stars-v2-data`). The app never contacts the archive.

### Source and licence (read on the ESA site on 2026-12-22)
- Source: Gaia DR3, table `gaiadr3.gaia_source`, ESA Gaia archive TAP sync endpoint `https://gea.esac.esa.int/tap-server/tap/sync`, anonymous POST, `FORMAT=csv`, User-Agent `space-lab-catalog-fetch/1.0`, no credentials, cookies or personal data. Retrieved 2026-12-22T12:51:23Z, HTTP 200, 5312 data lines, response sha256 `c36c6814d698f919f025e8b8a811586df2e658c970cc41d8c7eae461d4a4f243` (804 342 bytes; the raw response is not committed, the tiles copy every value of it).
- Licence: https://www.cosmos.esa.int/web/gaia-users/license reads, verbatim: "Gaia data are distributed under the CC BY-NC 3.0 IGO license. For details and guidelines concerning commercial use of the Gaia data, please see the Terms and Conditions for the use of data in the ESA space science archives." Licence deed: https://creativecommons.org/licenses/by-nc/3.0/igo/deed.en.
- Terms: https://www.cosmos.esa.int/web/esdc/terms-and-conditions: data are "open and free to use by the User subject to proper acknowledgment"; commercial use needs prior written authorisation from ESA; Gaia credit line "Credit: ESA, Gaia DPAC".
- This is **CC BY-NC 3.0 IGO, not CC BY-SA 3.0 IGO** as catalog-v2 and the TASK-0046 section above say. Space Lab is free, local and non-commercial, so the use is permitted; any commercial use would need ESA's authorisation.
- Citation and acknowledgement, from https://gea.esac.esa.int/archive/documentation/GDR3/Miscellaneous/sec_credit_and_citation_instructions/: Gaia Collaboration, Prusti et al. 2016, A&A 595, A1 (the mission) and Gaia Collaboration, Vallenari et al. 2023, A&A 674, A1 (DR3 summary), with the standard DPAC acknowledgement, copied into `index.json` `citation`.

### Selection (exact ADQL)
`SELECT source_id, ra, dec, parallax, parallax_error, pmra, pmdec, phot_g_mean_mag, bp_rp, radial_velocity FROM gaiadr3.gaia_source WHERE ((parallax >= 40 AND parallax_over_error >= 10) OR source_id IN (<the 42 Gaia source_ids of the verified nearby-stars.json rows>)) AND phot_g_mean_mag IS NOT NULL ORDER BY source_id` (the full text, ids included, is `index.json` `adql`).
- Without the last condition the query returns 5323 rows (first run, 12:50:28Z, sha256 `94964f25…`). 11 of them have no G magnitude, which the contract's non-nullable `phot_g_mean_mag` column cannot hold, so they are excluded; none is an index star. Their source_ids: 558122277038055808, 2916399449592697088, 4114677389434590720, 4145132555890838784, 4155202364362108544, 4371611781971072768, 5080543413173527424, 5443030200460964480, 5753687109122994048, 5888257161906604800, 6558741070485093632. The other 5312 rows of the two responses are identical.
- All 42 index sources already pass the parallax cut, so the `IN` clause adds no rows. The 11 unverified index rows have no Gaia source_id in nearby-stars.json and get no name.
- `parallax_over_error >= 10` was kept: the tiles are 427 KB gzip, well inside the 1.5 MB budget.

### Files
- Rows are arrays in `index.columns` order: `source_id` (string, since 64-bit ids do not fit a JS number), `ra_deg`, `dec_deg` (ICRS, epoch 2016.0), `parallax_mas`, `parallax_error_mas`, `pmra_masyr`, `pmdec_masyr`, `phot_g_mean_mag`, `bp_rp` (null in 148 rows), `radial_velocity_kms` (null in 1657 rows), `name` (only on the 39 verified index matches that pass the photometric check; the row's `name` in nearby-stars.json; 42 before the 2026-12-22 erratum). Numbers are the archive's CSV literals parsed as doubles, not rounded.
- Tile file: `{ "schema": 2, "minPc", "maxPc", "rows": [...] }`, written with `JSON.stringify(…, null, 2)` (which is also the Biome format the lint gate expects), rows nearest first. A row is in the shell with minPc < 1000/parallax ≤ maxPc. Counts: 0–5 pc 50, 5–10 pc 263, 10–15 pc 754, 15–20 pc 1553, 20–25 pc 2692.
- Distance, absolute G and xyz are not stored; the view derives them from 1/ϖ with no bias correction.
- Companions resolved by Gaia appear as their own unnamed rows (for example 61 Cyg B 1872046574983497216, 61 Cyg A 1872046609345556480 and both Gliese 65 sources), unlike nearby-stars.json, which nests companions in their primary's row. The view labels them as members of their index system. The labels come from the companion records, or, for the rest, from the index row within 0.15° whose parallax agrees within 5% (`memberFinder` in `apps/web/src/stars/catalogV2.ts`). That gives 11 member rows in all.

### Cross-match with nearby-stars.json
All 42 sources checked in TASK-0046 are present by source_id: the 39 verified rows' sources, and the companion sources of the 3 erratum rows, which are now unnamed. For each, the tile's parallax and error equal nearby-stars.json to 4 decimals (largest difference 4.9 × 10⁻⁵ mas), Gaia RA/Dec are within 0.005° of the transcribed 0.01° values, and the J2000 index position is within 0.06° (largest: Barnard's Star, 0.046°). `tests/e2e/stars-v2-data.mjs` enforces these on every run.

## Galaxy encounters (galaxy-v1, TASK-0057)
Model and validation in docs/models/GALAXY.md. No catalogue data: every initial condition is generated from the user's parameters and labelled "Restricted N-body approximation (Toomre & Toomre 1972)".
- Method: Toomre, A. & Toomre, J. 1972, "Galactic Bridges and Tails", ApJ 178, 623, doi:10.1086/151823. Bibliographic fields checked against Crossref on 2026-12-22; the abstract was not retrievable (ADS redirects to scixplorer.org, which refused automated fetches).
- G = 4.49850215 × 10⁻¹² kpc³ M☉⁻¹ Myr⁻², derived from the IAU 2015 B3 nominal GM☉ = 1.3271244 × 10²⁰ m³ s⁻², the Julian year and 1 kpc = 10³ × 648 000/π au (IAU 2012 B2 au). These are exact definitions or nominal values, derived rather than quoted.
