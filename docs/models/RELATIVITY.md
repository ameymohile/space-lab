# Relativity (crates/relativity)
Special relativity and Schwarzschild (TASK-0036), Kerr (TASK-0075) and hypothetical Ellis wormhole (TASK-0059) geometries. SI f64 in and out, no dependencies, `#![forbid(unsafe_code)]`. Conventions follow astro-models: every function returns `Result<Output<T>, Error>`; non-finite or non-physical input, or input outside the relation's domain, gives `Error::InvalidInput`; a result that is not representable (or a ray the integrator cannot classify) gives `Error::NumericalFailure`. `Output::classification()` names the relation, not the provenance of the inputs. The original special relativity and Schwarzschild functions are exposed through the stateless wasm-v1.8 `rel_*` exports and `apps/web/src/relativity/` (TASK-0041, ADR-0003); see "Adapter (wasm-v1.8)".

c = 299 792 458 m/s, exact (`C_M_S`; NIST CODATA "Value?c", "exact"). Velocities are β = v/c. 4-vectors are `FourVector { t, x }` with the time component in spatial units (ct for events, E/c for momenta), signature (−, +, +, +).

## Classifications
| Class | Meaning |
|---|---|
| `EstablishedTheory` | Exact relation within special relativity or the vacuum Schwarzschild or Kerr metric. |
| `Approximation` | Leading-order weak-field expansion (`weak_field_deflection_rad`). |
| `NumericalApproximation` | Numerical solution of an exact equation, reported with an error estimate (`trace_light_ray`) or a measured tolerance (`kerr_ray::trace_ray`). |

## Special relativity
| Function | Relation | Domain |
|---|---|---|
| `lorentz_factor(β)` | γ = 1/√((1−β)(1+β)) | \|β\| < 1 |
| `boost(β⃗, v)` | Components in S′, which moves with β⃗ relative to S (pure boost): t′ = γ(t − β⃗·x), x′ = x + (γ²/(γ+1))(β⃗·x)β⃗ − γtβ⃗. Events and 4-vectors transform the same way; the inverse is `boost(−β⃗, ·)` | \|β⃗\| < 1 |
| `interval(v)` | −t² + \|x\|² | finite |
| `add_velocities(β⃗_f, β⃗_b)` | Body at β⃗_b in S′, S′ at β⃗_f in S: β⃗ = [β⃗_f(1 + (γ_f/(γ_f+1)) β⃗_f·β⃗_b) + β⃗_b/γ_f]/(1 + β⃗_f·β⃗_b). Not commutative off-axis (Thomas–Wigner rotation) | both \|β\| < 1 |
| `dilated_time_s(τ, β)`, `contracted_length_m(L₀, β)` | γτ, L₀/γ | \|β\| < 1 |
| `doppler_factor(β, cos θ)` | D = ν_rec/ν_em = 1/(γ(1 − β cos θ)), θ between the source velocity and the source→receiver direction, in the receiver frame. θ = 0: √((1+β)/(1−β)); θ = π/2: 1/γ (transverse redshift) | \|β\| < 1, \|cos θ\| ≤ 1 |
| `aberration_cos(β, cos θ)` | Observer moving at β through the sources' rest frame; θ between the velocity and the direction **towards** the source: cos θ′ = (cos θ + β)/(1 + β cos θ) | same |
| `beaming_ratio(D, Intensity)` | `Specific`: I′_ν′(Dν) = D³ I_ν(ν), since I_ν/ν³ is invariant. `Bolometric`: I′ = ∫I′_ν′ dν′ = D³·D ∫I_ν dν = D⁴ I | D > 0 |
| `sky_map(β⃗, n̂, ν)` → `SkyPoint` | Boost of the photon 4-momentum (ν/c)(1, −n̂): ν′/ν = D = γ(1 + β⃗·n̂); n̂′ = [n̂ + (γ²/(γ+1))(β⃗·n̂)β⃗ + γβ⃗]/(γ(1 + β⃗·n̂)) (renormalized); plus D³ and D⁴ | \|β⃗\| < 1, n̂ ≠ 0 (normalized internally), ν > 0 |

Sign convention for aberration. Wikipedia "Relativistic aberration" writes cos θ_o = (cos θ_s − β)/(1 − β cos θ_s) with the angle measured from the direction of light propagation. Replacing θ by π − θ in ours gives exactly that form; the physics is the same (checked algebraically, not quoted).

The intensity ratios are per unit solid angle. For a point source, observer-frame solid angles shrink by dΩ′ = dΩ/D², so a renderer that draws stars as points scales bolometric flux by D² (derived from the D⁴ law; not separately tested). Moving-source jet formulas (D^(3−α) etc.) answer a different question and are not implemented.

## Schwarzschild
Inputs are the Schwarzschild radius r_s (m) and radii or impact parameters (m).
| Function | Relation | Domain | Class |
|---|---|---|---|
| `schwarzschild_radius_m(GM)` | r_s = 2GM/c² | GM > 0 | EstablishedTheory |
| `photon_sphere_radius_m` | 1.5 r_s = 3GM/c² | r_s > 0 | EstablishedTheory |
| `isco_radius_m` | 3 r_s = 6GM/c² | r_s > 0 | EstablishedTheory |
| `critical_impact_parameter_m` | b_c = (3√3/2) r_s | r_s > 0 | EstablishedTheory |
| `static_time_rate(r_s, r)` | dτ/dt = √(1 − r_s/r) | r > r_s | EstablishedTheory |
| `gravitational_redshift(r_s, r)` | z = 1/√(1 − r_s/r) − 1, static emitter → static receiver at infinity, computed as expm1(−½ ln(1 − r_s/r)) | r > r_s | EstablishedTheory |
| `circular_orbit_time_rate(r_s, r)` | dτ/dt = √(1 − 1.5 r_s/r) for a circular geodesic (unstable for r < 3 r_s) | r > 1.5 r_s | EstablishedTheory |
| `weak_field_deflection_rad(r_s, b)` | 2r_s/b = 4GM/(bc²) | b > b_c (meaningful for b ≫ r_s) | Approximation |
| `trace_light_ray(r_s, b)` → `Ray::{Deflected(Deflection), Captured}` | see below | r_s, b > 0 | NumericalApproximation |
| `closest_approach_m(r_s, b)` | Largest root of r³ − b²r + b²r_s = 0 (the turning-point condition below), r_p = (2b/√3) cos(⅓ arccos(−b_c/b)); r_p → b as b → ∞, r_p = 1.5 r_s at b = b_c | b ≥ b_c | EstablishedTheory |
| `radial_tidal_acceleration(GM, r, L)` | Δa = 2GM·L/r³ (see "Tidal frame") | GM, r, L > 0 | EstablishedTheory |
| `spaghettification_radius_m(GM, L, a_max)` | r = (2GM·L/a_max)^(1/3), the inverse of the line above | GM, L, a_max > 0 | EstablishedTheory |

Derivations used. For light the Schwarzschild orbit equation is (du/dφ)² = 1/b² − (1 − r_s u)u², u = 1/r (Wikipedia "Schwarzschild geodesics", the a → ∞ limit of the quoted form). Differentiating gives d²u/dφ² = −u + (3/2) r_s u². The right side of the first form, as a function of u, has its maximum (1 − r_s u)u² = 4/(27 r_s²) at u = 2/(3 r_s), i.e. the photon sphere; light from infinity reaches a turning point only if 1/b² < 4/(27 r_s²), which gives b_c = (3√3/2) r_s. The turning point satisfies b² = r_p³/(r_p − r_s).

Ray tracing. In x = b u and ε = r_s/b the equation is x″ = −x + 1.5 ε x², x(0) = 0, x′(0) = 1. Classical RK4 at fixed step h = 1/256 rad and again at h/2, until x′ = 0 (periapsis, located by Newton iteration on the length of the last step) or x ≥ 1/ε (horizon crossing, `Captured`). The orbit is symmetric about periapsis, so α = 2φ_p − π. Error estimate: Richardson 2|φ_p(h/2) − φ_p(h)|/15 plus a roundoff bound N·ε_mach·2 max(φ_p, 1). If the two runs disagree on capture, or the ray is unresolved after 64 rad of orbital angle (b within about 1e-12 of b_c in relative terms), the function returns `NumericalFailure`. For b ≳ 1e8 r_s the roundoff bound (≈ 1e-12 rad) dominates the deflection; use the weak-field form there.

Tidal frame. `radial_tidal_acceleration` is the radial stretching between two points a proper distance L apart along the radial direction, measured in the orthonormal frame of an observer who is static or moving radially (for example falling freely from rest at infinity). In that frame the geodesic-deviation equation gives d²ξ/dτ² = (2GM/r³)ξ radially, because the radial–time Riemann component in that frame has magnitude 2GM/r³ (s⁻², with proper time in seconds) and is unchanged by radial boosts (MTW §31.2; not re-read on a fetched page for this task). It is therefore exact at any r > 0 in those frames, including inside the horizon for an infalling observer, to first order in L/r. It is not the tidal field for an observer moving tangentially (orbiting), and the transverse squeeze (−GM·L/r³ per axis) is not exported. A body's own rigidity, rotation and finite size beyond first order are not modelled; "spaghettification radius" means only the radius where this Δa equals the chosen limit.

## Kerr

The view is the "Spinning black hole" section of `#/relativity` (`apps/web/src/relativity/Kerr.tsx`, TASK-0076; interface in docs/contracts/relativity-ui-v1.md, "Kerr note"). `relativity::kerr` and the stateless `kerr_*` adapter model an isolated, uncharged, stationary vacuum black hole. The relations are `EstablishedTheory`. Radii are Boyer–Lindquist coordinates in metres, not proper distances. Write m = GM/c² with GM > 0 in m³/s², x = r/m, a = a* = Jc/(GM²) in [0, 1), d = (1 − a)(1 + a), and s = +1 for prograde or −1 for retrograde. Angles θ and i are colatitudes from the spin axis in [0, π] rad. All inputs must be finite.

[Bardeen, Press & Teukolsky (1972), ApJ 178, 347, §II](https://articles.adsabs.harvard.edu/pdf/1972ApJ...178..347B) (BPT) give the metric, orbit equations and limiting values. The following rates use Boyer–Lindquist time t in seconds.

| Observable | Relation and domain | BPT equations |
|---|---|---|
| Outer and inner horizons | x± = 1 ± √d, roots of Δ = x² − 2x + a². Evaluate x− as a²/x+. At a = 0, zero denotes the limiting root only. Schwarzschild has no inner horizon. | 2.3, 2.6 |
| Outer boundary of the ergosphere | x = 1 + √(d + a² sin²θ), equal to x+ at the poles and 2 at the equator | 2.7 |
| Equatorial light ring | x_ph = 2[1 + cos((2/3) arccos(−sa))] | 2.17–18 |
| Equatorial ISCO | x_ms = 3 + Z₂ − s√[(3 − Z₁)(3 + Z₁ + 2Z₂)], with Z₁ = 1 + ∛d [∛(1+a) + ∛(1−a)], Z₂ = √(3a² + Z₁²). Use (3 − Z₁)Z₁² = a²(3Z₁ − 1) to preserve the splitting near zero spin. | 2.20–21 |
| Radiative efficiency | 1 − E_ISCO = 1 − √[1 − 2/(3x_ms)] by marginal stability. Ideal rest-mass fraction for a radiatively efficient disk with zero torque at the ISCO, neglecting capture of emitted photons. | 2.12, 2.20 |
| Equatorial circular angular velocity | Ω = (c/m)s/(x^(3/2) + sa) rad/s at x ≥ x_ph for that direction. Equality is null, larger radii timelike, unstable below x_ms. | 2.16–18, 2.20 |
| Frame dragging | Zero-angular-momentum observer (ZAMO) ω = (c/m)2ax/[(x²+a²)² − a²Δ sin²θ] rad/s for x > x+. On the axis use the continuous limit. | 2.3–5 |

### Distant shadow

Bardeen (1973), *Timelike and null geodesics in the Kerr metric*, eqs. 42, 48–49, via [Perlick & Tsupko (2022), Phys. Rep. 947, §IV.B, eqs. 54–58](https://arxiv.org/pdf/2105.07101#page=19). The review corrects a misprint in the original eq. 42b. In units of m, the spherical photon orbit at x gives

- λ = [−x²(x−3) − a²(x+1)]/[a(x−1)], η = x³[4a² − x(x−3)²]/[a²(x−1)²].
- α = −λ/sin i, β = ±√(η + a² cos²i − λ² cot²i). Only the interval with real β is visible. The equatorial endpoints are the two light rings.

To sample both halves without dividing by a or sin i, set p = a sin i and u = x−1. Substitution gives R² = (α+p)² + β² = 4x²Δ/u². For φ = 2πj/N, solve

    F(u) = u² − 2 − d − 2d/u + p² = p R cos φ
    R = 2(1 + u) √(1 − d/u²)

on √d < u ≤ 3. This covers the exterior spherical photon range up to the maximum retrograde radius. F/R is strictly increasing since its derivative is R′(x² + a² cos²i)/R². Bisection stops at adjacent floats or 80 halvings. Return m(R cos φ − p, R sin φ). At zero spin or on the axis the radius is independent of φ. This is a reparametrization of the same critical curve, with numerical inversion and finite polygon sampling.

`shadow_outline_m` returns 3–16 384 vertices counterclockwise from the right, omitting the repeated endpoint. Join last to first. The cap bounds vertex storage to 256 KiB. `shadow_point_m` supplies the same indexed vertex for scalar Wasm reads. These are impact parameters in metres for an observer at infinity. Dividing by a large observer distance gives leading-order angles in radians. No finite-distance Kerr ray tracing, plasma or emission model is included; the ray-traced image for a distant observer is under "Kerr image".

### Kerr validation

Absolute test tolerances in `crates/relativity/tests/kerr.rs` (lengths normalized by m unless specified). These bounds apply at tested points, excluding interpolation between vertices.

- At a = 0 and 1e−14, the outer horizon agrees with the Schwarzschild radius within 1e−14 r_s, light rings and ISCO within 1e−13 r_s, and all 101 shadow radii within 1e−13 b_c of the Schwarzschild critical impact parameter.
- At a = 0.5, prograde/retrograde ISCO radii 4.233002529530825 and 7.554584714512358 solve BPT 2.20 independently by Newton iteration. BPT 2.12 gives efficiencies 0.0821179933392242 and 0.04514222695272374. Tolerance 1e−14 including the light rings. Ω at x = 4 and ω at x = 2 agree within 1e−15 in units of c/m.
- At a = 1 − 2⁻⁵³, x_ms approaches 1 and 9 within 8e−6 and 1e−14 respectively. The prograde offset agrees with ∛[4(1−a)] within 1e−10 (BPT 2.22). Equatorial shadow endpoints approach −2 and 7 within 3e−8, the curved part agrees in β² within 1e−8 (Perlick & Tsupko Table II and eq. 63), and the polar radius approaches 2 + √8 within 1e−13.
- For a = 0.5, 0.9, 0.998 and i = 0.1, π/3, π/2, 2.7, invert λ independently for each of 128 vertices. The direct η expression gives β² within 1e−11. Reflection symmetry holds within 2e−14.
- `tests/e2e/abi-wasm.mjs` exercises all nine exports before reset, including equatorial α = −c/Ω at the light rings, and checks invalid selectors and inputs return NaN.

### Kerr image

TASK-0081, `relativity::kerr_ray::trace_ray` and the stateless wasm-v1.15 export `kerr_ray` (contract: docs/contracts/kerr-image-v1.md). Class `NumericalApproximation`. Units of m = GM/c² internally; the screen is Bardeen's (α, β) in metres at infinity, the same convention and centre as `kerr_shadow`: L_z = −α sin i (E = 1), Q = β² + (α² − a²) cos² i, α positive towards +φ̂ at the observer (the receding side of a prograde disk), β positive towards the projected spin axis. The observer sits at azimuth φ = 0 and colatitude i.

Formulation. The ray is traced backwards from the observer in Mino time λ (dλ = dτ/Σ), with E, L_z and Q fixed exactly by (α, β). Three pieces, all smooth everywhere outside the horizon:
- Radial: u = 1/r. (du/dλ)² = U(u) = u⁴R(1/u) = 1 + c₂u² + c₃u³ + c₄u⁴ with R = P² − Δ[Q + (L−a)²], P = r² + a² − aL, so c₂ = 2(a² − aL) − C, c₃ = 2C, c₄ = (a² − aL)² − a²C, C = Q + (L−a)². Integrated in second-order form ü = U′(u)/2 from exactly u = 0, u̇ = 1, so the start is at infinity (no finite starting radius) and turning points need no root-finding or sign flips.
- Polar: the BL angles (θ, φ) are a point m on the unit sphere with velocity w, moving under the potential −½a²m_z²: ṁ = w, ẇ = −|w|²m + a²m_z(ẑ − m_z m). This reproduces (dθ/dλ)² = Θ(θ) = Q + a² cos²θ − L² cot²θ and dφ/dλ = L/sin²θ (checked by substitution), but has no pole singularity: face-on observers (i = 0, π, where every ray has L = 0 and passes over the axis) are ordinary. Initial m = (sin i, 0, cos i), w = −βθ̂ + αφ̂. m and w are re-projected onto the sphere and its tangent plane after each step.
- Frame dragging: the remaining azimuth dφ/dλ = a(2r − aL)/Δ is a rotation about the spin axis that depends on r only and commutes with the axisymmetric sphere motion, so it is integrated as a separate angle Φ and added at the end: φ∞ = atan2(m_y, m_x) + Φ.

Integrator: Dormand–Prince 5(4) with adaptive step, mixed absolute/relative tolerance 1e-11 per component (w scaled by max(1, √(α²+β²))). Events are located by Illinois iteration on the step length, re-stepping from the start of the step: equatorial crossings (sign change of m_z, then r = 1/u), escape (u back to 0 with u̇ < 0) and capture (r at or below the outer horizon r₊). Inside the prograde light ring with u̇ > 0, Φ (which diverges at r₊) is left out of step control, on the assumption (standard, not proved here) that a ray from infinity has no radial turning point inside the prograde light ring. If it did, only that ray's φ∞ would lose step control; its outcome, θ∞, crossings and disk fields do not depend on Φ. A ray still unresolved after 20 000 attempted steps returns `NumericalFailure` (NaN); none occurred in the 163 840 benchmark pixels below.

Outputs. Escaped: the source direction at infinity (θ∞, φ∞), θ∞ in [0, π], φ∞ in [0, 2π). Disk: the first equatorial crossing with r in [disk_in, disk_out] (an opaque disk, so later crossings are not followed), its radius in m and g = ν_obs/ν_emit = 1/[u^t(1 − Ωλ)] for a prograde circular geodesic, u^t = (x^{3/2} + a)/(x^{3/4}√(x^{3/2} − 3x^{1/2} + 2a)), Ω = 1/(x^{3/2} + a), λ = L (BPT eqs. 2.15–16; `disk_redshift`). g is NaN at or inside the prograde light ring, where no circular orbit exists, even though the hit itself is reported (a disk inner edge between r₊ and the light ring is accepted by the contract). Crossing count: equatorial crossings before termination, not counting the disk hit, so 0 is the direct image and 1 the first ring. Crossings inside the hole (r < disk_in) and outside the disk count. A ray lying exactly in the equatorial plane (i = π/2 exactly and β = 0) never changes sign in m_z, so it has no crossings and never hits the disk; this case has zero measure on a pixel grid. At i = π/2 exactly the observer is placed exactly in the plane (cos i = 0, not the f64 value 6e-17).

Validation (crates/relativity/tests/kerr_ray.rs and the module test; measured 2026-12-22, `cargo test -p relativity --release -- --nocapture`):

| Clause | Check | Tolerance | Measured |
|---|---|---|---|
| Spin 0 vs `trace_light_ray` | 10 equatorial rays b/m = 5.25–999 (φ∞ = π + δ mod 2π, including loops) and 360 rays at i = 0, 0.3, π/3, π/2, 2.5, π × 12 screen angles × b/m = 6–1000 (angle between observer and source = π − δ) | 1e-6 rad | 1.67e-11 rad |
| Capture boundary vs `kerr_shadow` | a = 0, 0.5, 0.9, 0.998 × i = 0, 0.1, π/3, π/2, 2.7, 64 vertex directions each about the centre (−a sin i, 0): bisect the captured/escaped boundary to 1e-7 R | 1e-3 of the mean shadow radius R | 4.77e-8 R |
| Face-on disk g | a = 0, 0.5, 0.9, 0.998, i = 0, disk from the prograde ISCO to 100 m: g against 1/u^t evaluated independently from g_tt, g_tφ, g_φφ at the equator with Keplerian Ω (λ = 0 face-on); at a = 0 also against √(1 − 3/r) | 1e-13 (1e-14 at a = 0) | 2.2e-16 |
| Self-convergence | 1152 rays (a = 0.5, 0.9, 0.998 × 4 inclinations × 24 angles × 4 radii, disk ISCO–30 m) at tolerance 1e-11 against 1e-13: same outcome and crossing count for all | sky 1e-7 rad, r 1e-8, g 1e-8 | sky 1.3e-11 rad, r 7.3e-10 relative, g 1.1e-10 |
| Crossing count | face-on spin 0: count = ⌊(π + δ − π/2)/π⌋ + 1 from `trace_light_ray` at 7 impact parameters; non-decreasing towards b_c (2, 2, 4, 5 at b/b_c − 1 = 1e-1, 1e-2, 1e-4, 1e-6) | exact | exact |
| Reflection symmetry | (i, β) → (π − i, −β) at a = 0.5: same outcome and count, θ∞ → π − θ∞, same φ∞, r and g | 1e-8 | passes |

`tests/e2e/abi-wasm.mjs` checks the export through abi.ts before reset: captured at the shadow centre with NaN sky and disk fields, φ∞ = π + `rel_deflection` at spin 0 to 1e-6, the boundary straddling `kerr_shadow` at ±1e-3 (a = 0.9, edge-on, prograde edge), face-on g = √(1 − 3/r), the approaching (α < 0) side having higher g than the receding side, and NaN for invalid input and fields.

Cost, release `lab.wasm` in Node 22 on the dev Mac (Apple M4, about 9 agents sharing it, load average 5.3), 128 × 128 grids over ±15 m and ±50 m for five configurations (a = 0 face-on; 0.9 at i = 1.3 with disk 6–30 m; 0.998 at i = 1.4 with disk from the ISCO; 0.5 edge-on with disk from the ISCO; 0.9 at i = 0.3 without disk): median 20.6–28.7 µs per pixel including all six fields, p90 28–46 µs, p99 50–89 µs, maximum 1.3 ms for rays winding near the critical curve. Contract budget: 50 µs median. The adapter keeps a one-entry memo of the last inputs, so reading fields 0–5 of one pixel in a row traces once; interleaving pixels traces again for every field.

Not modelled: disk thickness, emission profile and limb darkening, light from the disk's far face or below an opaque disk, returning radiation, finite observer distance, plasma, time delays, and anything inside the horizon.

## Special relativity and Schwarzschild validation (crates/relativity/tests)
Actual values are from the committed code. "Verified" means the value was read on the page named, on 2026-12-22, via the web-fetch agent.
| Check | Reference | Result |
|---|---|---|
| γ at β = 3/5, 4/5, 12/13 | exact 5/4, 5/3, 13/5 (arithmetic) | within 1e-15 |
| Muon lifetime dilation | τ = 2.1969811(22) µs (Wikipedia "Muon", verified); γ = 5/3 at β = 0.8 | γτ = 3.6616 µs, decay length 878.2 m vs cτ = 658.6 m; contraction 0.6 |
| Doppler at θ = 0, π | √((1±β)/(1∓β)) (Wikipedia "Relativistic Doppler effect", eq. 1; the page was read but the radicals were lost in extraction, so the square root is from its derivation) | 1e-14, β = 1e-6 … 0.999 |
| Transverse Doppler | 1/γ (same page) | 1e-15 |
| Aberration, small β | classical θ − θ′ = β sin θ | residual < β² at β = 1e-4 |
| Aberration, β → 1 | θ = 90° maps to θ′ = arccos β ≈ 1/γ | 1e-6 at 1 − β = 1e-8; −β inverts the map |
| Boost composition = velocity addition | 1000 seeded random pairs, \|β\| ≤ 0.999 | components agree to 1e-12 |
| Interval invariance | 1000 seeded random boosts (\|β\| ≤ 0.99) and events (xorshift64*, no crate) | within 1e-13 of the largest squared component; round trip 1e-9 m; null stays null |
| `sky_map` | consistency with `aberration_cos`, `doppler_factor`, `beaming_ratio` (500 random cases); head-on β = 0.6 gives D = 2, D³ = 8, D⁴ = 16 | 1e-10 to 1e-12 |
| r_s of the Sun | 2.95e3 m (Wikipedia "Schwarzschild radius", verified) | 2953.25 m (GM☉ from DE440) |
| Photon sphere, ISCO | 1.5 r_s (Wikipedia "Photon sphere", verified), 3 r_s (Wikipedia "Innermost stable circular orbit", verified) | exact |
| Sun-limb deflection | 1.75″ (Wikipedia "Tests of general relativity", verified), b = R☉ = 6.957e8 m | 1.751201″ numerical, 1.751190″ weak-field; estimate 9.4e-13 rad; tolerance 0.5% |
| Integrator vs independent quadrature | φ_p = ∫₀^{x_p} dx/√(1 − x² + εx³) by substitution x = x_p(1 − t²) and Simpson (in the test) | agrees within 2× the estimate for b/r_s from 1e6 down to b_c(1 + 1e-6) |
| Weak-field limit | 2r_s/b | ratio error < 2r_s/b for b = 1e3…1e5 r_s |
| Divergence at b_c | α ≈ −ln(b/b_c − 1) + const (slope from the unit instability exponent of the linearized equation at the photon sphere; derived) | slope 1 within 1e-3 over b/b_c − 1 = 1e-6…1e-10; α = 6.51, 13.42, 22.63 rad at 1e-3, 1e-6, 1e-10 |
| Capture | b < b_c | captured for b = 1e-3 … (1 − 1e-6) b_c; deflected at (1 + 1e-6) b_c |
| Turning point | b² = r_p³/(r_p − r_s) (derived above) | r_p = 1.8 r_s at b = 2.7 r_s to 1e-12 |
| Earth surface redshift | GM/(Rc²) with GM⊕ = 3.986004418e14 m³ s⁻² (Wikipedia "Standard gravitational parameter", verified) and R = 6378.137 km equatorial (NASA NSSDCA Earth fact sheet, verified) | z = 6.9535e-10 = GM/(Rc²)(1 + 1.5 GM/(Rc²)) to 1e-14; ≈ 6.95e-10 within 0.1% |
| Earth clock loss per year | "around 0.0219 fewer seconds over a period of one year" (Wikipedia "Gravitational time dilation", verified) | 0.021944 s, tolerance 1% (the page value is rounded and its radius is not stated) |
| Circular orbit, static clock | √(1 − 1.5 r_s/r) (Wikipedia "Gravitational time dilation", circular orbits section, verified) | √½ at r = 3 r_s to 1e-15; orbiter slower than a static clock at the same r |
| Closed-form periapsis | turning-point condition b² = r³/(r − r_s) and the tracer's own periapsis | 1.8 r_s at b = 2.7 r_s to 1e-14; 1.5 r_s at b_c to 1e-12; condition to 1e-10 and tracer to 1e-9 for b/b_c − 1 = 1e-6…1e6 |
| Tidal acceleration | 2GM·L/r³ (arithmetic), Earth surface, L = 2 m | 1e-15; the inverse returns R⊕ to 1e-14 |

Not verified on a fetched page (used only as derived or not used): b_c = (3√3/2) r_s and the second-order photon equation (derived above from the verified first-order form; Wikipedia gives the second-order form only past the part the agent could read verbatim); the D⁴ bolometric law (derived from the verified invariance of I_ν/ν³, Wikipedia "Relativistic beaming"); the "≈ 6.95e-10" figure itself (Wikipedia "Gravitational redshift" was seen only as "z ≈ 7×10⁻¹⁰" in a summary); the CERN muon storage ring numbers (Bailey et al. 1977, Nature 268, 301; γ ≈ 29.3, 64.4 µs from memory) are not used by any test because the paper was behind a login and no other page stated them.

## Adapter (wasm-v1.8)
`crates/simulation-wasm/src/rel.rs` forwards each `rel_*` export to one function here; any `Err` is returned as NaN. They read no Lab state and work before `lab_reset`. ABI encodings: a captured ray gives `rel_deflection` = +∞, `rel_deflection_error` = 0 and `rel_closest_approach` = +∞ (for 0 < b < b_c). `rel_deflection` at exactly b_c is NaN (the tracer cannot classify it), while `rel_closest_approach` there is 1.5 r_s. `rel_orbit_rate` is NaN at or inside 1.5 r_s, `rel_static_rate` and `rel_redshift` at or inside r_s. Tests: `crates/simulation-wasm/tests/relativity.rs`, through the extern functions.

Angles. `rel_aberration_cos(β, cos θ)` takes θ between the observer's velocity and the direction **towards** the source in the sources' rest frame and returns cos θ′ in the observer's frame. `rel_doppler(β, cos θ)` is `doppler_factor`: its θ is the angle between the relative velocity and the direction towards the source as measured in the receiver's (observer's) rest frame, i.e. θ′. For an observer at β among sources at rest this is the same angle: the source moves at −β in the observer frame and the source→receiver direction is −n̂′, so the angle between them equals the angle between β and n̂′. A starfield renderer that starts from rest-frame directions therefore uses D = doppler(β, aberrationCos(β, cos θ)) = γ(1 + β cos θ); one that starts from screen (observer-frame) directions uses doppler(β, cos θ′) directly and inverts the aberration with aberrationCos(−β, cos θ′).

Mirrors. `apps/web/src/relativity/mirror.ts` has TS twins `lorentz`, `doppler`, `aberrationCos` (same expressions as the Rust, NaN where the export is NaN) and `GLSL_SR` (float32; no validation; the relative error in γ is dominated by rounding β to float32, δγ/γ ≈ δβ/(2(1 − β)): measured 4.5e-7 at β = 0.99, 6.5e-6 at 0.998 and 6.4e-6 at 0.999, CODEX-EXPERIENCES-M1c L2). The relativity-unit gate checks the TS twins against the exports on 4000 seeded points (a third with 1 − |β| down to 1e-12, a tenth with cos θ exactly −1, 0 or 1) at 1e-6 relative, plus NaN agreement on invalid input. Measured worst difference: 0 (bit-identical). The GLSL string is not executed by the gate.

### Deflection table
`deflectionTable(r_s, samples)` (engine.ts; built by worker.ts `buildDeflectionTable`) traces every sample with `rel_deflection` and `rel_deflection_error`. Default `DEFLECTION_TABLE.defaultSamples` = 512, allowed 2–16 384. Sample i of n has b/b_c = 1 + exp(u_i), u uniform from ln(1e-6) to ln(1e4 − 1), so the first sample is exactly 1 + 1e-6 and the last exactly 1e4 (`tableBOverBc(i, n)` reproduces it). The spacing is logarithmic in b/b_c − 1 because α ≈ −ln(b/b_c − 1) + const near b_c; log spacing in b itself would put no samples there. α depends only on b/r_s, so the table is identical for every r_s (checked to 1e-9). α runs from 13.42 rad at the first sample to 7.7e-5 rad at the last; α = +∞ is never inside, and b/b_c < 1 means captured.

Errors, measured by the gate on the default table (2026-12-22):
| Quantity | Value |
|---|---|
| Tracer estimate at the nodes (`errorRad`) | ≤ 3.05e-8 rad (largest at b/b_c = 1 + 1e-6); gate bound 1e-6 |
| α linear in u, at every interval midpoint vs a fresh trace | max abs 5.94e-5 rad, max rel 2.54e-4; gate bounds 1e-4 rad, 3e-4 |
| ln α linear in u, same points | max rel 4.08e-5; gate bound 1e-4 |
Linear interpolation of α in u is what a GPU texture with linear filtering does when its coordinate is u = ln(b/b_c − 1); interpolating ln α instead is about 6× more accurate. Both errors scale as (step)², so doubling the sample count divides them by about 4. Outside the table: for b/b_c > 1e4 use the weak-field 2r_s/b (relative error < 2r_s/b ≤ 7.7e-5 there); for 1 < b/b_c < 1 + 1e-6 the ray loops more than twice and the table does not apply.

Gate checks (tests/e2e/relativity-unit.mjs, `relativity-unit` in scripts/check.mjs, after build-wasm): endpoints; b strictly increasing and α strictly decreasing over all 512 samples for r_s = 1 m, r_s☉ and 1.2e10 m; α(1 + 1e-6) = 13.42 ± 0.01 rad; weak field α/(2r_s/b) − 1 positive, below 2r_s/b and falling over the last 40 samples; the interpolation bounds above; and the worker request handler, including readable rejections.

### Lensing view and readouts (TASK-0065)
The shader takes the pixel's angle from the view axis as θ = atan(|d.xy|, −d.z), not acos(−d.z). In float32, −d.z rounds to 1 near the axis, so acos returns only 0, 4.9e-4 and 6.9e-4 rad there. That is coarser than the whole shadow at 1e4 r_s (2.6e-4 rad) and than the wormhole's whole field at 1e4 b₀ (CODEX-EXPERIENCES-M1c H1, L1). The image applies the thin-lens mapping b = D sin θ, so it draws the shadow at sin θ = b_c/D. The "Shadow angular diameter" readout instead uses the exact relation for an observer hovering at D, sin θ = (b_c/D)√(1 − r_s/D) (Synge 1966, MNRAS 131, 463; Perlick & Tsupko 2022, Phys. Rep. 947, 1, eq. 6, read 2026-12-22). Its factor √(1 − r_s/D) is the engine's `rel_static_rate`. The two differ by 5.4% in radius at 10 r_s (14.27° against 15.06°) and by 5e-5 at 1e4 r_s.

Gate checks (tests/e2e/relativity-units.mjs, `relativity-units` in scripts/check.mjs, after build-wasm), all measured 2026-12-22:
- `units.ts` `shadowRadiusRad` and `shadowRadiusStaticRad` against closed forms at 1.5 to 1e4 r_s, to 1e-12.
- `alphaAt` at the table nodes: 4.6e-7 relative, from storing ln α as float32.
- `alphaAt` between nodes against fresh traces: 4.1e-5.
- `alphaAt` capture below 1 + 1e-6, and its weak-field tail.
- `einsteinRadiusRad`: θ = α(D sin θ / b_c) holds to 1e-9. Against the second-order weak-field ring, 2r_s/b + (15π/16)(r_s/b)², it agrees to 6.4e-4 at 1e3 r_s and 6.6e-5 at 1e4 r_s.
- `halfFov`.

The e2e test (tests/e2e/relativity.mjs) measures the drawn shadow at 1e4 r_s, at device pixel ratio 2, from the area of exactly black pixels. It must be within 10% of 2 asin(b_c/D).

## Wormholes (hypothetical)
**Hypothetical: requires exotic matter (negative energy density) that has never been observed; no evidence that traversable wormholes exist.** TASK-0059. `crates/relativity/src/wormhole.rs` (module `relativity::wormhole`, not glob-exported) models the Ellis (Ellis–Bronnikov) wormhole as a thought experiment. Every output has the new class `Hypothetical`: exact, or numerically solved with an error estimate, within a metric that describes no known object. The page (#/wormhole) tags every number "Hypothetical" and repeats the sentence above in every section.

Metric: ds² = −c²dt² + dl² + (b₀² + l²) dΩ². b₀ > 0 is the throat radius, l the proper radial distance from the throat (l < 0 is the other side), and r(l) = √(b₀² + l²) the areal radius. In Morris–Thorne form it has redshift function Φ = 0 and shape function b(r) = b₀²/r. It is their zero-tidal-force example.

| Function | Relation | Domain |
|---|---|---|
| `throat_circumference_m(b₀)` | 2πb₀ | b₀ > 0 |
| `areal_radius_m(b₀, l)` | hypot(b₀, l) | l finite |
| `embedding_height_m(b₀, l)` | z = b₀ asinh(l/b₀), so r = b₀ cosh(z/b₀) (catenoid). Only a drawing aid | l finite |
| `crosses_throat(b₀, b)` | \|b\| < b₀ (false at \|b\| = b₀: the ray winds onto the unstable light ring at the throat) | b finite, either sign |
| `turning_point_m(b₀, b)` | \|l_t\| = √((\|b\| − b₀)(\|b\| + b₀)), from b₀² + l² = b² | \|b\| ≥ b₀ |
| `trace_ray(b₀, b)` → `Ray { side, sweep_rad, deflection_rad, error_estimate_rad }` | numerical, below | \|b\| ≠ b₀ |
| `closed_form_deflection_rad(b₀, b)` | this side 2K(b₀/\|b\|) − π; other side 2(\|b\|/b₀)K(\|b\|/b₀) − π, K by AGM | \|b\| ≠ b₀ |
| `weak_field_deflection_rad(b₀, b)` | (π/4)(b₀/b)² | \|b\| > b₀ |
| `trip_time_static_s(L, v)`, `trip_time_traveller_s(L, v)` | 2L/v and 2L/(γv), from l = −L to +L | L > 0, 0 < v < c |
| `radial_tidal_acceleration(b₀, l, v, L)` | 0 | 0 ≤ v < c, L > 0 |
| `lateral_tidal_acceleration(b₀, l, v, L)` | γ²v²b₀²L/r⁴ | same |

Light. The impact parameter b = L/E is conserved. For equatorial null geodesics (dl/dλ)² = E²(1 − b²/r²) and dφ/dl = b/(r√(r² − b²)). The ray reaches l = 0 only if \|b\| < b₀, and then continues to l → −∞. Otherwise it turns back at r = \|b\|. With l = l_t cosh s (returning) or l = √(b₀² − b²) sinh s (crossing), and the complementary modulus k′ (k′² = 1 − b₀²/b² or 1 − b²/b₀²), the swept azimuth is 2β∫₀^∞ ds/√(1 + k′² sinh²s), with β = 1 or \|b\|/b₀. For returning rays `trace_ray` integrates α = sweep − π directly, as 2∫₀^∞ k² sinh²s / (cosh s · D · (cosh s + D)) ds with D = √(1 + k′² sinh²s), using π = 2∫₀^∞ ds/cosh s. This avoids the cancellation in sweep − π as α → 0. Both integrands are analytic in \|Im s\| < π/2 and decay as e^(−s). The trapezoid rule on [0, S], S = ln(4/k′) + 40, runs at steps 1/4 and 1/8. The error estimate is the difference between the two runs, plus a bound on the truncated tail and a bound on roundoff, N·ε_mach·\|value\|. The roundoff term dominates, so the estimate is pessimistic. A straight line sweeps π. On the other side, `deflection_rad` = sweep − π runs from −π at b = 0 (straight through, no azimuth swept) upwards. It diverges logarithmically at \|b\| → b₀ on both sides.

Closed form. The returning-ray result α = 2K(k) − π with k = b₀/b is Nakajima & Asada (2012, Phys. Rev. D 85, 107501; arXiv:1204.3710, eq. 9, read on the arXiv v1 HTML, which writes k = a/b with throat parameter a). Their eq. 14 gives the weak-field series α = (π/4)(a/b)² + (9π/64)(a/b)⁴ + O((a/b)⁶). The crossing-ray form 2(\|b\|/b₀)K(\|b\|/b₀) − π follows from the same reduction: with r as the variable, sweep = 2b∫_{b₀}^∞ dr/√((r² − b₀²)(r² − b²)) = 2(b/b₀)K(b/b₀). It was derived here, not taken from a paper. Optics in this geometry goes back to Chetouani & Clément (1984).

Trip. dt/dτ = γ is conserved on a radial geodesic and g_tt = −c² everywhere, so v (measured by static observers) stays constant. All static clocks tick at the same rate. Tides come from geodesic deviation. The spacetime is ultrastatic (R_{t̂ît̂ĵ} = 0), so a static observer feels no tide at all. For an observer moving radially at v, the radial component stays zero, because the only non-zero terms would involve R_{t̂l̂t̂l̂} = 0. The transverse component is γ²v² times the sectional curvature K_{lθ} = −r″/r = −b₀²/r⁴ of space. That gives a side-to-side stretching of γ²v²b₀²L/r⁴ in SI units. This agrees with Morris & Thorne's lateral expression (γ²v²/2r²)(b′ − b/r) for b(r) = b₀²/r (derived here from the metric; the equation in the paper was not re-read).

### Wormhole adapter (`wh_*`, stateless)
`crates/simulation-wasm/src/wormhole.rs` holds the exports. Like `rel_*`, they read no Lab state, and any `Err` becomes NaN. `wh_crosses(b0, b)` returns 1 or 0. `wh_turning_point(b0, b)` returns +∞ for a crossing ray (it has no turning point). `wh_deflection(b0, b, side_out)` and `wh_deflection_error(b0, b, side_out)` take side_out = 0 (this side) or 1 (the other side). The value must match the ray's actual fate and be exactly 0 or 1, otherwise the result is NaN. Both are NaN at \|b\| = b₀. The other exports are `wh_throat_circumference(b0)`, `wh_radius(b0, l)`, `wh_embedding_z(b0, l)`, `wh_trip_time(L, v)`, `wh_trip_proper_time(L, v)`, `wh_radial_tidal(b0, l, v, len)` and `wh_lateral_tidal(b0, l, v, len)`. They are listed in docs/contracts/wasm-v1.md (v1.12).

### Wormhole lensing table
`apps/web/src/wormhole/worker.ts` `buildWormholeTable(samples)` (default 512) evaluates `wh_deflection` with b₀ = 1, since α depends only on q = b/b₀. On this side, q = 1 + e^u with u uniform from ln 1e-6 to ln(1e4 − 1), storing α. On the other side, q = 1 − e^u with u uniform from ln 1e-6 to 0, storing sweep = α + π. The shader (`lensRenderer.ts`) stores ln α and the sweep as float32. Interpolation is linear in u. Beyond q = 1e4 the shader uses (π/4)q⁻², and within 1e-6 of the light ring it draws black. A pixel at angle θ from the throat (θ = atan(|d.xy|, −d.z), stable in float32 out to 1e4 b₀; see "Lensing view and readouts") has b = r sin θ, which is exact for a static observer at areal radius r. The throat therefore has angular radius asin(b₀/r). The bend is applied at once, as for a distant observer: sky direction θ − α on this side, and ψ = sweep − θ from the straight-through direction on the other side. Close to the throat (the page allows l ≥ 3 b₀) this is qualitative. Both skies are procedural art.

### Wormhole validation
Rust (`crates/relativity/tests/wormhole.rs`) and the `wormhole-unit` gate (`tests/e2e/wormhole-unit.mjs`, against lab.wasm). Measured 2026-12-22:
| Check | Result |
|---|---|
| Crossing iff \|b\| < b₀ | b/b₀ = 0 … 1 − 1e-12 cross and 1 + 1e-12 … 1e6 return, both signs, b₀ = 1e-3 … 1.5e11 m |
| Turning point | b₀ = 3, b = 5 gives exactly 4. b₀² + l_t² = b² to 1e-15 |
| K(1/2) = 1.68575035481259604… | α(2b₀) = 2K(½) − π and sweep(b₀/2) = K(½), each to 1e-14 |
| Integral vs closed form | agrees within the estimate (+4e-15·max(1, \|α\|) for the closed form's own roundoff). Rust: 30 rays at b/b₀ = 1e-6 … 1e6. Gate: 2000 seeded rays, offsets down to 1e-10 from the light ring, worst difference 6.0e-14 rad. Worst estimate 2.4e-12 rad (gate bound 1e-11) |
| Weak field | α/((π/4)q⁻²) − 1 = (9/16)q⁻² within 2q⁻² relative, for q = 10 … 1e4. Two-term series to q⁻⁶. α decreases strictly from b/b₀ = 1 + 1e-8 to 3e6 |
| Edge winding | sweep grows by ln 1e4 (±1e-5) as \|1 − b/b₀\| goes from 1e-6 to 1e-10, on both sides |
| Table (512) | α from 12.753 rad at q = 1 + 1e-6 to 7.854e-9 rad at 1e4. Sweep from 15.895 rad at q = 1 − 1e-6 to 0 at q = 0. Both strictly monotonic. Node estimates ≤ 1.4e-12 rad |
| Shader interpolation at every midpoint | this side, ln α: max rel 9.2e-5 (bound 1.2e-4). Other side, sweep: max abs 2.8e-4 rad (bound 4e-4) |
| Trip and tides | 0.6c over 2 km: 2L/v, ratio 0.8 to 1e-15. Radial tide exactly 0. Lateral tide γ²v²L/b₀² at the throat (1 m throat, 1 km/s, 2 m: 2e6 m/s²), with r⁻⁴ falloff |
| Invalid input | b₀ ≤ 0, NaN or ∞, b non-finite, \|b\| = b₀, v ≥ c, L ≤ 0: InvalidInput (NaN at the ABI) |

Sources (bibliographic data checked on Crossref and arXiv via the web-fetch agent, 2026-12-22): Morris & Thorne, Am. J. Phys. 56(5), 395–412 (1988), doi:10.1119/1.15620. Nakajima & Asada, Phys. Rev. D 85, 107501 (2012), arXiv:1204.3710 (eqs. 9 and 14 read on the arXiv v1 HTML). Chetouani & Clément, Gen. Relativ. Gravit. 16(2), 111–119 (1984), doi:10.1007/BF00762440. Tsukamoto, Harada & Yajima, Phys. Rev. D 86, 104062 (2012), arXiv:1207.0047. Ellis, J. Math. Phys. 14, 104 (1973), doi:10.1063/1.1666161: the DOI and volume are corroborated by two citing records, but the primary Crossref record was rate-limited and the title was not confirmed. Bronnikov, Acta Phys. Pol. B4, 251 (1973): seen only in a citing reference list, so it is named but not linked.

Not modelled: stability and formation of the wormhole, the exotic matter itself, rotation or charge, the traveller's own gravity, acceleration phases of the trip, finite observer distance in the lensing (thin-lens geometry), and wave optics.

## Not modelled
Reissner–Nordström (charge); extended or non-spherical bodies, matter inside r, and the interior solution; the motion of the lens (light is traced in the static frame); finite source and observer distances in `trace_light_ray` (both at infinity); massive-particle trajectories beyond the circular-orbit relations above; radiation reaction, gravitational waves and self-force; accelerated observers; wave optics; hypothetical spacetimes other than the Ellis wormhole (see "Wormholes (hypothetical)").
