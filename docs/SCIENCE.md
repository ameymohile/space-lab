# Model 1. Newtonian point masses

**Classification.** Newtonian gravity is an established weak-field, low-speed model. The numerical solution is an approximation. The sandbox has synthetic phases and no calendar epoch. See DATA_SOURCES.md for seed values. No claim of matching ephemerides or of Myr stability.

## State and evolution

Use a right-handed inertial Cartesian frame with a fixed origin, SI binary64 scalars and no external fields or periodic boundaries. Supply 2–16 positive masses (kg), positive exclusion radii (m), positions (m), velocities (m/s) at elapsed time zero and a fixed positive step h (s). Body order fixes summation order. The browser uses h = 3600 s. Repeat with identical inputs, build, target and step count for reproducibility.

For each unordered pair let d = xⱼ − xᵢ and r = |d|. Accumulate aᵢ += G mⱼ d/r³ and aⱼ −= G mᵢ d/r³. G = 6.67430 × 10⁻¹¹ m³ kg⁻¹ s⁻² ([JPL, CODATA 2018](https://ssd.jpl.nasa.gov/astro_par.html), uncertainty ±0.00015 in the mantissa). Compute velocity Verlet by two half kicks around a drift.

1. u = v + h a(x)/2
2. x′ = x + h u
3. v′ = u + h a(x′)/2

The method is time reversible and symplectic in exact arithmetic for this separable Hamiltonian. Local error O(h³), global O(h²) over fixed smooth intervals. Two force sweeps cost O(N²) time per step, with O(N) scratch. See Swope et al., J. Chem. Phys. 76 (1982), 637–649, appendix, and [LAMMPS NVE](https://docs.lammps.org/fix_nve.html).

Monitor E = Σ m|v|²/2 − Σᵢ<ⱼ G mᵢ mⱼ/r in J, P = Σ mv in kg m/s and L = Σ x × mv in kg m²/s about the frame origin. Roundoff and phase drift accumulate. Compare energy to its initial value only within a run. Normalize by kinetic energy for nearly parabolic cases.

## Rejection policy

No softening, merging, substeps or force clamps. Reject contact and require h√(G(mᵢ+mⱼ)/r³) ≤ 0.1 at both force evaluations. That caps local circular phase advance at about 1/63 of a turn. Before drifting, require h|uⱼ−uᵢ| ≤ 0.1r and strictly less than the surface gap. The triangle inequality then rules out contact along the numerical drift. This conservative tripwire can stop a receding pair. It neither solves the continuous collision time nor certifies an accuracy bound. Invalid values and nonfinite diagnostics abort the candidate step and leave the last accepted state intact. Restart from a better separated configuration or rerun offline with a smaller fixed h.

Use well-scaled planetary systems near the origin. Extreme mass ratios, underflow and cancellation at large offsets can lose precision despite finite diagnostics. Omit tides, material deformation, spin, mass loss, relativity and radiation. Do not extrapolate across close passages. Long-run error bounds and independent REBOUND comparison are pending.

## Regression contract

These are deterministic implementation error budgets, separate from measurement uncertainty. Use two equal masses with G(m₁+m₂)=10¹⁴ m³/s², a = 10⁸ m. Compare to [Kepler's period](https://orbital-mechanics.space/the-orbit-equation/elliptical-orbits) T = 2π√(a³/μ), periapsis speed √(μ(1+e)/(a(1−e))) and [escape speed](https://orbital-mechanics.space/the-orbit-equation/parabolic-trajectories) √(2μ/r), μ = G(m₁+m₂).

- At 4096 steps per T, q = 2π/4096. Allow one-period position residual 4q² a for circular motion and 32q² a at e = 0.3. The circular phase lag is about 2πq²/3. The ellipse allowance reflects the higher angular rate at periapsis (about twice mean motion). Check apocenter too. Require residual ratio 3.8–4.2 on halving h, within 5% of second-order scaling.
- Relative energy error ≤ 4q² across a full ellipse, the scale of the squared periapsis phase increment. Relative angular momentum, scaled total momentum and scaled barycenter error ≤ 10⁻¹¹ allow several operations per step over thousands of steps at binary64 roundoff. Check asymmetric noncoplanar motion to avoid relying on exact cancellation.
- One short acceleration step tolerates relative error 10⁻⁸ for a fractional displacement below 10⁻⁹. At 99%, 100%, 101% escape speed check the sign of binding energy, tolerating 10⁻¹⁴ of kinetic energy at the threshold for rounding.
- Reject invalid bodies, contact, unresolved drift, excessive step and arithmetic overflow. A rejected advance must preserve all bodies exactly.
