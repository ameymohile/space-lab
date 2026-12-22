# Model 1. Newtonian point masses

**Classification.** Newtonian gravity is an established weak-field, low-speed model. The numerical solution is an approximation. The sandbox has synthetic phases and no calendar epoch. See DATA_SOURCES.md for seed values. No claim of matching ephemerides or of Myr stability.

## State and evolution

Use a right-handed inertial Cartesian frame with a fixed origin, SI binary64 scalars and no external fields or periodic boundaries. Supply 2–16 positive masses (kg), positive exclusion radii (m), positions (m), velocities (m/s) at elapsed time zero and a fixed positive step h (s). Body order fixes summation order. The browser uses h = 3600 s by default, and up to 30 days at fast rates (see Fast time below). Repeat with identical inputs, build, target, step sequence and step count for reproducibility.

For each unordered pair let d = xⱼ − xᵢ and r = |d|. Accumulate aᵢ += G mⱼ d/r³ and aⱼ −= G mᵢ d/r³. G = 6.67430 × 10⁻¹¹ m³ kg⁻¹ s⁻² ([JPL, CODATA 2018](https://ssd.jpl.nasa.gov/astro_par.html), uncertainty ±0.00015 in the mantissa). Compute velocity Verlet by two half kicks around a drift.

1. u = v + h a(x)/2
2. x′ = x + h u
3. v′ = u + h a(x′)/2

The method is time reversible and symplectic in exact arithmetic for this separable Hamiltonian. Local error O(h³), global O(h²) over fixed smooth intervals. Two force sweeps cost O(N²) time per step, with O(N) scratch. See Swope et al., J. Chem. Phys. 76 (1982), 637–649, appendix, and [LAMMPS NVE](https://docs.lammps.org/fix_nve.html).

Monitor E = Σ m|v|²/2 − Σᵢ<ⱼ G mᵢ mⱼ/r in J, P = Σ mv in kg m/s and L = Σ x × mv in kg m²/s about the frame origin. Roundoff and phase drift accumulate. Compare energy to its initial value only within a run. Normalize by kinetic energy for nearly parabolic cases.

## Rejection policy

`step()` and `step_merging()` use no softening, substeps or force clamps (see encounter substepping below). The constructor and `step()` reject contact and require h√(G(mᵢ+mⱼ)/r³) ≤ 0.1 at each force evaluation. That caps local circular phase advance at about 1/63 of a turn. Before drifting, require h|uⱼ−uᵢ| ≤ 0.1r and strictly less than the surface gap. The triangle inequality then rules out contact along the numerical drift. This conservative tripwire can stop a receding pair. It neither solves the continuous collision time nor certifies an accuracy bound. Invalid values and nonfinite diagnostics abort the candidate step and leave the last accepted state intact. Restart from a better separated configuration or rerun offline with a smaller fixed h.

Use well-scaled planetary systems near the origin. Extreme mass ratios, underflow and cancellation at large offsets can lose precision despite finite diagnostics. Omit tides, material deformation, spin, mass loss, relativity and radiation. Do not extrapolate across close passages. An external REBOUND comparison remains pending.

## Optional perfectly inelastic merging

`step_merging()` uses the same Verlet trial and guards. On the first offending pair in traversal order, it merges actual contact or an unresolved approach. Approach means (xⱼ − xᵢ) · (vⱼ − vᵢ) < 0 at the start of the trial, before any kick. A separated receding or tangential pair that trips a guard still returns `CloseEncounter`. This approximation can merge a near miss or a distant fast approach. Results depend on h and pair order.

Discard the failed trial's motion. At the start of the interval replace the pair with mass M = mᵢ + mⱼ, position (mᵢxᵢ + mⱼxⱼ)/M and velocity (mᵢvᵢ + mⱼvⱼ)/M. Radius (Rᵢ³ + Rⱼ³)^(1/3) adds spherical volumes, assuming equal bulk density and no compression. The more massive body survives, with ties going to the lower index. Exception (TASK-0068): a compact body (black hole) always survives a merge with a non-compact body, and a compact survivor's radius is 2GM/c² at the merged mass, set inside the merge. Replay each event against the order immediately before that removal. Other bodies keep their relative order.

Mass and linear momentum are conserved to roundoff. With reduced mass μ = mᵢmⱼ/M, the dissipated kinetic energy is μ|vⱼ − vᵢ|²/2. The change in `energy_j()` also includes removal of the pair potential and changes to other pair potentials, so total reported energy can rise. Orbital angular momentum loses μ(xⱼ − xᵢ) × (vⱼ − vᵢ) because spin and internal angular momentum are omitted. Compare numerical drift only across intervals without merges.

Retry the full step after each removal while at least two bodies remain (at most N − 2 retries). A final two-to-one merge succeeds immediately at the interval start, without advancing time. The remnant remains inspectable. Both step methods subsequently return `InvalidInput`. Any error rolls back the entire call, including earlier merges.

## Encounter substepping

`step_substepped()` advances the same fixed external interval h, but bisects it wherever a guard trips. Each node of the binary tree first tries one velocity Verlet step of its own length dt. If the local phase or fractional travel guard fails, or the drift path could touch, it runs two children of dt/2 in order, down to depth 12 (h/4096 = 0.879 s at h = 3600 s). Halving is exact in binary64, so the accepted substeps sum to h exactly and elapsed time stays fixed. The guards are the v1 thresholds applied at dt: dt√(G(mᵢ+mⱼ)/r³) ≤ 0.1 at both force evaluations and dt|uⱼ−uᵢ| ≤ 0.1r before the drift. The triangle-inequality gap guard is replaced by the exact contact test for the straight drift: with d = xⱼ − xᵢ and w = uⱼ − uᵢ after the first half kick, the closest relative distance |d + tw| over t ∈ [0, dt] must exceed Rᵢ + Rⱼ. This test is exact for the numerical drift and less conservative than the gap guard, so a near miss is not mistaken for contact. When the first trial at h passes, the arithmetic equals `step()` bit for bit.

Merging uses the inelastic model above. A pair merges only on contact at substep resolution: either its spheres overlap at the start of a substep (for example after an earlier merge enlarged a remnant), or at depth 12 the substep's drift path touches. The merge replaces the pair at the start of that substep, which is at most dt|w| + Rᵢ + Rⱼ apart, and then retries the same substep from the merged state. A pair still unresolved at h/4096 without contact returns `CloseEncounter`. If a merge leaves one body, it drifts exactly at constant velocity to the end of the interval, so the step still spans h. Later steps return `InvalidInput`. Any error rolls back the whole call. Merge indices follow the replay rule above.

`System::with_substeps(bodies, h)` validates like `new()` but applies the local phase guard at h/4096, so a system that `new()` rejects at h can start. `step()` and `step_merging()` keep their own guards on it and may return `CloseEncounter`.

**Symplecticity.** Each substep is a symplectic, time-reversible Verlet map and conserves total momentum and, for these central forces, angular momentum to roundoff. The choice of substep lengths depends on the state at the start of each node, so the composite map over an encounter is neither symplectic nor time reversible. Reversibility would need a symmetric subdivision criterion, which this method does not use. Energy error therefore does not return to its pre-encounter value after an encounter, as it would with fixed h. It jumps by an amount set by the guard thresholds. Intervals without subdivision are unaffected.

**Measured encounter error.** Native release builds with rustc 1.100.1 on aarch64-apple-darwin, h = 3600 s. The fixture is an Earth (DE440 GM, mean radius) and a Moon (GM 4902.800118 km³/s², radius 1737.4 km) with v∞ = 5 km/s, starting at 60 radii sums and stepping until they recede past it again.

| Periapsis / (R⊕ + R☾) | Result | Peak substeps per step | Shortest substep | Peak \|ΔE/E₀\| | Post-encounter \|ΔE/E₀\| | Peak relative ΔL |
|---|---|---:|---:|---:|---:|---:|
| 1.01 | no merge | 48 | 56.25 s | 4.58e-3 | 7.93e-4 | 4.0e-15 |
| 1.001 | no merge | 48 | 56.25 s | 4.60e-3 | 8.03e-4 | 1.2e-15 |
| 0.999 | merge | 35 | 0.879 s | 4.57e-3 before merge | n/a | 3.5e-16 |
| 0.9 | merge | 27 | 0.879 s | 5.14e-3 before merge | n/a | 5.6e-16 |

E₀ here is the small positive hyperbolic energy, about one sixth of the peak kinetic energy. For comparison, `step_merging()` merges all four cases at the start of step 16, about 22.8 radii sums apart. Scaling both guard thresholds by k (an experiment, not exposed) reduced the encounter energy error as k²: peak 3.9e-4 at k = 0.3 and 4.1e-5 at k = 0.1, at 3.3× and 9.4× the substeps. Tests budget 10⁻² for the peak, the squared phase limit, and 2 × 10⁻³ after the encounter.

A circular Earth–Moon pair at 38,440 km (ten times closer than the Moon) has local phase 0.30 at h and 0.076 at h/4. Every interval takes exactly four 900 s substeps, bit-identical to `step()` at h = 900 s, with peak |ΔE/E₀| = 8.2e-6 over ten revolutions. The five-body inner-system year takes one substep per interval and matches `step()` exactly, so the common case costs nothing extra.

**Cost.** One interval accepts at most 4096 substeps and runs at most 8191 trials, plus one retry per merge (≤ N − 1). Each trial is two O(N²) force sweeps. A two-body binary forced to full depth took 0.56 ms per interval (fixed-step Verlet at h/4096 took 0.35 ms for the same work). A 16-body system with that binary took 6.4 ms per interval. The worker must budget for this when encounters occur.

## Fast time (TASK-0047, wasm-v1.10, worker-v1.7)

**Classification.** Numerical approximation. Larger steps trade accuracy for speed; the diagnostics panel (energy, momentum and angular momentum drift, and the step size) stays authoritative for every run.

The browser offers rates from 1 simulated day per second to 1 million years per second. The worker picks the external step h from the ladder 1 h, 6 h, 1 d, 5 d, 30 d: the smallest h whose planned steps for one ~33 ms frame are predicted to cost at most 8 ms of measured wall time. The prediction uses the measured wall time per trial pair evaluation (`lab_last_work`) and the substeps core needed recently (`lab_last_substeps`, `lab_last_min_substep_s`). If no rung fits, the worker takes the rung that is cheapest per simulated day, the smaller h when two are within 10%. An orbit that forces substeps makes a larger h no cheaper, only less accurate. A tick still stops calling the engine after 25 ms; planned steps it cannot finish are dropped, so the run falls behind wall clock. It never takes longer steps than the chosen h. Changing h does not reset the run, and every edit restarts at h = 3600 s. h = 3600 s is bit-identical to the run before this change (`crates/simulation-wasm/tests/fasttime.rs`).

Every interval still goes through `step_substepped` (above), which bisects the interval to h/4096 wherever a guard trips. At 30 d the finest substep is 633 s, against 0.879 s at 1 h. A pass that needs more than 12 bisections at the chosen h returns ENCOUNTER. The worker then retries the frame at the next lower rung and keeps that h for 10 s of wall time. Only an ENCOUNTER at 3600 s halts the run. The UI says "a close pass needs smaller steps" while this happens.

### Measured energy drift at large h

Native release build, rustc 1.100.1, aarch64-apple-darwin. Peak |ΔE/E₀| sampled every 100 steps. Run `cargo test --release -p simulation-wasm --test fasttime -- --nocapture --include-ignored`.

| System | h | Span | Peak \|ΔE/E₀\| | Max substeps | Test bound |
|---|---|---|---:|---:|---:|
| Sun + 4 giants, observed DE441 vectors (preset 1 without the inner planets, Moon, Pluto) | 30 d | 100 yr | 4.809e-5 | 1 | 1e-4 |
| same | 1 d | 100 yr | 5.408e-8 | 1 | (900× smaller: second order) |
| same | 30 d | 100,000 yr | 5.517e-5 (final 2.523e-5) | 1 | 1e-4 (ignored test) |
| Builder Sun + 4 giant templates, circular orbits at J2000 a | 30 d | 100 yr | 1.307e-6 | 1 | 3e-6 |
| same | 1 d | 100 yr | 1.062e-9 | 1 | |
| Sun, Mercury–Mars and the Moon, observed vectors | 30 d | 10 yr | 5.304e-6 | 127 (shortest substep 20,250 s) | 1e-4 |
| same | 1 h | 10 yr | 1.490e-7 | 1 | |

The observed giants' larger drift comes from their real eccentricities (Jupiter's perihelion phase increment is larger than on a circle). The bound stays near 5e-5 over 100,000 years, as expected of a symplectic step with no encounters. That bounds the energy, not the orbital phase, and phase error still accumulates. With the Moon, core splits each 30 d interval into 128 substeps of 5.6 h. The Moon stays bound at about 384,000 km, so the result is a substepped solution, not silent garbage. A grazing two-star pass at 30 d raises ENCOUNTER and keeps the last state, and the same pass resolves at 1 h.

### Measured achieved rates in Chrome

Chrome 159.0.8154.113 (headless) on an Apple-silicon Mac, production build, 3 s per rate, achieved rate = 1 s moving average. Run with `node tests/e2e/fast-time.mjs` after `npm run build`. The numbers depend on the machine; the UI shows the live value.

| Requested | Preset 0 (Sun + 4 inner planets): achieved, h | JPL Horizons (11 bodies incl. Moon): achieved, h | Builder outer (Sun + 4 giants): achieved, h |
|---|---|---|---|
| 1 day/s | 1.02 d/s, 1 h | 1.02 d/s, 1 h | 1.02 d/s, 1 h |
| 60 days/s | 60.0 d/s, 1 h | 60.0 d/s, 1 h | 60.0 d/s, 1 h |
| 1 yr/s | 1.00 yr/s, 1 h | 1.00 yr/s, 1 h | 1.00 yr/s, 1 h |
| 10 yr/s | 10.0 yr/s, 1 h | 10.0 yr/s, 1 h | 10.0 yr/s, 1 h |
| 100 yr/s | 100 yr/s, 6 h | 100 yr/s, 6 h | 100 yr/s, 6 h |
| 1 kyr/s | 1.0 kyr/s, 1 d | 756 yr/s, 6 h (budget) | 1.0 kyr/s, 1 d |
| 10 kyr/s | 9.1 kyr/s, 1 d | 750 yr/s, 6 h (budget) | 10.0 kyr/s, 5 d |
| 100 kyr/s | 9.9 kyr/s, 1 d (budget) | 750 yr/s, 6 h (budget) | 100 kyr/s, 30 d |
| 1 Myr/s | 8.3 kyr/s, 1 d (budget) | 756 yr/s, 6 h (budget) | 273 kyr/s, 30 d (budget) |

5 and 20 days/s were reached exactly in all three systems. 1 Myr/s is not reached in any system on this machine. The outer planets reach 27%. With Mercury (88 d) a 30 d step needs 32 substeps, so 1 d steps are cheaper. With the Moon (27 d) 6 h steps are cheapest. The transport then shows, for example, "Requested 1 Myr/s, achieving 10 kyr/s, limited by the shortest orbit (Mercury, 88 d)". The shortest orbit is named when its period is under 2π/0.1 × 30 d ≈ 5.2 years, the period below which the phase guard splits a 30 d step. Otherwise the reason is "limited by computing speed". Energy drift at the end of each 3 s measurement stayed below 1e-6 in every case.

## Regression contract

These are deterministic implementation error budgets, separate from measurement uncertainty. Use two equal masses with G(m₁+m₂)=10¹⁴ m³/s², a = 10⁸ m. Compare to [Kepler's period](https://orbital-mechanics.space/the-orbit-equation/elliptical-orbits) T = 2π√(a³/μ), periapsis speed √(μ(1+e)/(a(1−e))) and [escape speed](https://orbital-mechanics.space/the-orbit-equation/parabolic-trajectories) √(2μ/r), μ = G(m₁+m₂).

- At 4096 steps per T, q = 2π/4096. Allow one-period position residual 4q² a for circular motion and 32q² a at e = 0.3. The circular phase lag is about 2πq²/3. The ellipse allowance reflects the higher angular rate at periapsis (about twice mean motion). Check apocenter too. Require residual ratio 3.8–4.2 on halving h, within 5% of second-order scaling.
- Relative energy error ≤ 4q² across a full ellipse, the scale of the squared periapsis phase increment. Relative angular momentum, scaled total momentum and scaled barycenter error ≤ 10⁻¹¹ allow several operations per step over thousands of steps at binary64 roundoff. Check asymmetric noncoplanar motion to avoid relying on exact cancellation.
- One short acceleration step tolerates relative error 10⁻⁸ for a fractional displacement below 10⁻⁹. At 99%, 100%, 101% escape speed check the sign of binding energy, tolerating 10⁻¹⁴ of kinetic energy at the threshold for rounding.
- Reject invalid bodies, contact, unresolved drift, excessive step and arithmetic overflow. A rejected advance must preserve all bodies exactly.
- Synthetic head-on merge of two 2 kg masses at +4 and −2 m/s gives 4 kg, 4 kg m/s and 18 J of kinetic energy loss. Check mass and momentum exactly for these representable inputs. Allow 10⁻¹⁴ relative error in kinetic loss and summed cubed radii for binary64 arithmetic including the cube root.

### Eccentric timing

At each sixteenth of a period for e = 0.3, solve [Kepler's equation](https://ssd.jpl.nasa.gov/planets/approx_pos.html) in radians by Newton iteration. Require |E − e sin E − 2πt/T| < 10⁻¹⁴. Here E is eccentric anomaly. The analytic relative position is a(cos E − e, √(1−e²) sin E, 0). Each equal mass should be within 32q² a/2 of its signed half of that vector, using the same ellipse budget throughout the orbit.

### Inner-system regression inputs

The test fixture in `crates/simulation-core/tests/inner_system.rs` uses [JPL DE440 GM, au and Julian year](https://ssd.jpl.nasa.gov/astro_par.html), [JPL Table 1 J2000 semi-major axes](https://ssd.jpl.nasa.gov/planets/approx_pos.html), [mean planetary radii](https://ssd.jpl.nasa.gov/planets/phys_par.html) and the [IAU 2015 B3 nominal solar radius](https://www.iau.org/common/Uploaded%20files/IAUGA2015-Resolution-B3-recommended-nominal-conversion.pdf#page=2), accessed 2026-12-22. Use Earth GM alone at the Earth–Moon barycenter's fitted distance and Mars system GM. The fitted distances only set initial radii. No elements are extrapolated.

Follow [wasm-v1](contracts/wasm-v1.md) with coplanar prograde circular speeds, synthetic phases k × 2.399963 rad, masses GM/G and a shift to the barycenter at rest. Both tests use h = 3600 s and 8766 steps per Julian year. Results below are native release measurements with rustc 1.100.1 on aarch64-apple-darwin.

### Ten-year position error

Compare every hourly barycentric position against classical RK4 at 1800 s. RK4 independently sums all other sources' GM at each target in the orbital plane. As a resolution check, require the maximum change between 3600 s and 1800 s RK4 to stay below 0.1% of each position budget. Both solvers share initial conditions, so this comparison cannot verify the catalog.

For each planet use n = √((GM☉ + GMᵢ)/a³) and q = nh. The circular Verlet phase lag above accumulates over nD/(2π) revolutions to about nDq²/3 radians in duration D. Multiplying by a gives the leading O(h²) position scale. Allow twice that estimate for within-orbit errors and mutual perturbations. For the Sun, sum the planetary limits weighted by GMᵢ/GM☉, from the zero barycentric mass moment and the triangle inequality. These are regression limits for this smooth trajectory.

| Body | Peak Verlet vs RK4 (m) | Limit (m) | Peak RK4 refinement change (m) |
|---|---:|---:|---:|
| Sun | 21.07607 | 49.19671 | 8.685671e-6 |
| Mercury | 4.463301e7 | 8.920067e7 | 43.78966 |
| Venus | 4.936292e6 | 1.000134e7 | 0.4387576 |
| Earth | 1.616929e6 | 3.219172e6 | 0.09074671 |
| Mars | 3.536031e5 | 7.372045e5 | 0.2851092 |

### Millennium energy drift

Sample δ = (E − E₀)/|E₀| after each of 8,766,000 steps. Require each century's peak |δ| < 10⁻¹⁰ and the absolute least-squares slope of the ten signed century means < 10⁻¹² per millennium. Averaging suppresses orbital oscillations. The trend budget limits sustained linear drift to 1% of the peak allowance over the run.

Century peaks ranged from 3.031705e-11 to 3.110063e-11. The first and last were 3.044204e-11 and 3.034476e-11. Signed century means ranged from 1.666399e-12 to 1.846727e-12. Final δ was +6.803170e-12 and the fitted slope was +8.672110e-14 per millennium. No secular growth exceeded the stated tolerance. Bounded energy error still permits accumulating phase error.

Run `cargo test --release -- --ignored --nocapture` for the millennium test. It took 1.50 s excluding compilation. The ten-year comparison runs in the default suite.
