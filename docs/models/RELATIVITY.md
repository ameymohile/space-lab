# Relativity (crates/relativity)
Special relativity and the exterior Schwarzschild geometry, TASK-0036 (ROADMAP M4a). SI f64 in and out, no dependencies, `#![forbid(unsafe_code)]`. Conventions follow astro-models: every function returns `Result<Output<T>, Error>`; non-finite or non-physical input, or input outside the relation's domain, gives `Error::InvalidInput`; a result that is not representable (or a ray the integrator cannot classify) gives `Error::NumericalFailure`. `Output::classification()` names the relation, not the provenance of the inputs. Not yet wired into the adapter or the UI.

c = 299 792 458 m/s, exact (`C_M_S`; NIST CODATA "Value?c", "exact"). Velocities are β = v/c. 4-vectors are `FourVector { t, x }` with the time component in spatial units (ct for events, E/c for momenta), signature (−, +, +, +).

## Classifications
| Class | Meaning |
|---|---|
| `EstablishedTheory` | Exact within special relativity or the vacuum Schwarzschild metric (point mass, no rotation, no charge). |
| `Approximation` | Leading-order weak-field expansion (`weak_field_deflection_rad`). |
| `NumericalApproximation` | Numerical solution of an exact equation, reported with an error estimate (`trace_light_ray`). |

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

Derivations used. For light the Schwarzschild orbit equation is (du/dφ)² = 1/b² − (1 − r_s u)u², u = 1/r (Wikipedia "Schwarzschild geodesics", the a → ∞ limit of the quoted form). Differentiating gives d²u/dφ² = −u + (3/2) r_s u². The right side of the first form, as a function of u, has its maximum (1 − r_s u)u² = 4/(27 r_s²) at u = 2/(3 r_s), i.e. the photon sphere; light from infinity reaches a turning point only if 1/b² < 4/(27 r_s²), which gives b_c = (3√3/2) r_s. The turning point satisfies b² = r_p³/(r_p − r_s).

Ray tracing. In x = b u and ε = r_s/b the equation is x″ = −x + 1.5 ε x², x(0) = 0, x′(0) = 1. Classical RK4 at fixed step h = 1/256 rad and again at h/2, until x′ = 0 (periapsis, located by Newton iteration on the length of the last step) or x ≥ 1/ε (horizon crossing, `Captured`). The orbit is symmetric about periapsis, so α = 2φ_p − π. Error estimate: Richardson 2|φ_p(h/2) − φ_p(h)|/15 plus a roundoff bound N·ε_mach·2 max(φ_p, 1). If the two runs disagree on capture, or the ray is unresolved after 64 rad of orbital angle (b within about 1e-12 of b_c in relative terms), the function returns `NumericalFailure`. For b ≳ 1e8 r_s the roundoff bound (≈ 1e-12 rad) dominates the deflection; use the weak-field form there.

## Validation (crates/relativity/tests)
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

Not verified on a fetched page (used only as derived or not used): b_c = (3√3/2) r_s and the second-order photon equation (derived above from the verified first-order form; Wikipedia gives the second-order form only past the part the agent could read verbatim); the D⁴ bolometric law (derived from the verified invariance of I_ν/ν³, Wikipedia "Relativistic beaming"); the "≈ 6.95e-10" figure itself (Wikipedia "Gravitational redshift" was seen only as "z ≈ 7×10⁻¹⁰" in a summary); the CERN muon storage ring numbers (Bailey et al. 1977, Nature 268, 301; γ ≈ 29.3, 64.4 µs from memory) are not used by any test because the paper was behind a login and no other page stated them.

## Not modelled
Kerr (rotation) and Reissner–Nordström (charge); extended or non-spherical bodies, matter inside r, and the interior solution; the motion of the lens (light is traced in the static frame); finite source and observer distances in `trace_light_ray` (both at infinity); massive-particle geodesics other than the circular-orbit clock rate; radiation reaction, gravitational waves and self-force; accelerated observers; wave optics; wormholes and other hypothetical spacetimes (separate, labelled hypothetical, out of scope here).
