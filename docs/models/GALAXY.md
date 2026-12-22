# Galaxy encounters (galaxy-v1, TASK-0057)
A separate model from the solar-system Lab: `crates/simulation-wasm/src/galaxy.rs`, the `gal_*` exports, `apps/web/src/galaxy/worker.ts` and `engine.ts`. Its state lives in its own `thread_local` and never touches the Lab.

**Label (must be shown with every view):** "Restricted N-body approximation (Toomre & Toomre 1972): no dark-matter halo dynamics, no self-gravity of the disks, no gas" (`GALAXY_MODEL_LABEL` in engine.ts).

## Model (classification: numerical approximation of a simplified model)
- Two galaxies are point masses m1, m2 moving under their mutual gravity, softened by Plummer softening ε: a = G m d / (|d|² + ε²)^{3/2}. ε = 0 is plain Newtonian gravity.
- Each carries a disk of massless test particles. A particle feels both centres (with the same softening) and nothing else. The particles don't feel each other and don't act on the centres. This is the restricted three-body method of Toomre & Toomre (1972).
- What it leaves out: extended dark-matter haloes and dynamical friction (real encounters often merge; here two point masses on a parabola just separate again), disk self-gravity (no spiral arms or bars of their own), gas and star formation. Tails and bridges here are kinematic: they show where stars go, not how bright the result looks.

## Units and G
kpc, Myr and M☉. G = GM☉ · Myr² / kpc³ with GM☉ = 1.3271244 × 10²⁰ m³ s⁻² (IAU 2015 Resolution B3 nominal value), 1 Myr = 10⁶ × 365.25 × 86 400 s = 3.15576 × 10¹³ s (Julian year), and 1 kpc = 10³ × (648 000/π) au with 1 au = 149 597 870 700 m (IAU 2012 B2), so 1 kpc = 3.0856775814913673 × 10¹⁹ m. This gives 4.49850215147 × 10⁻¹² kpc³ M☉⁻¹ Myr⁻². The code uses the contract value 4.49850215 × 10⁻¹² (relative difference 3 × 10⁻¹⁰), and the Rust test `g_follows_from_si_constants` recomputes the derivation. For scale, 1 kpc/Myr = 977.8 km/s.

## Initial conditions (generated, deterministic)
- **Orbit.** The relative orbit (x2 − x1) is the analytic two-body conic of μ = G(m1 + m2), pericentre q = `r_peri_kpc` and eccentricity e (parabolic at e = 1, hyperbolic above, bound below; e = 0 is a circle and has no real pericentre). It lies in the xy plane with angular momentum along +z and pericentre on +x. The centres are placed at x1 = −(m2/M) r, x2 = (m1/M) r with matching velocities, so the barycentre is at rest at the origin.
- **When pericentre happens.** It happens t_peri = 2 P_out after t = 0, where P_out = 2π √(disk_r³ / (G max(m1, m2))) is the outer-ring period of the heavier galaxy. The start anomaly is found by bisection on the time-from-pericentre relation (Barker's equation for |e − 1| < 10⁻¹², Kepler's equation below that band, the hyperbolic Kepler equation above it; the anomaly limit f_max is π up to e < 1 + 10⁻¹², so e = 1 − 5 × 10⁻¹³ builds, TASK-0064). A bound orbit whose half-period is shorter than that starts at apocentre instead. With ε > 0 the actual orbit is softened, so the actual pericentre is a little wider and later than this unsoftened prediction. Example: m1 = m2 = 10¹¹ M☉, disk_r = 15 kpc gives P_out = 544.2 Myr and t_peri = 1088.46 Myr, and q = 25 kpc, e = 1 then start at a separation of 147.7 kpc.
- **Disks.** Each disk has n = `n_per_disk` particles on K = max(1, ⌊√(n/3)⌋) rings spaced evenly from 0.2 to 1.0 disk_r (one ring at 0.6 disk_r when K = 1). Ring populations are proportional to radius, so spacing along every ring is about the same, rounded by largest remainder so they sum to n. Particles are evenly spaced around a ring, and each ring gets a random phase from `seed` (splitmix64). Velocities are circular about the particle's own centre in the softened potential: v² = G m r² / (r² + ε²)^{3/2}, plus the centre's velocity. The other galaxy is ignored when the disks are built; at the start separation its tidal field is small, (disk_r / separation)³ ≈ 1.0 × 10⁻³ in the example.
- **Tilt.** A disk's spin axis is +z rotated by `incl` about +x (the pericentre direction). 0° is prograde in the orbital plane (spinning the same way as the orbit), 180° is retrograde in the plane, and 90° is polar. This is one particular line of nodes. A general orientation (TT72's separate i and ω) would need another argument and a contract change.

## Integrator (numerical approximation)
Kick–drift–kick leapfrog with the caller's fixed dt. In each step, every particle gets a half kick from the centres' positions at t and drifts a full dt. The centres then advance dt in s KDK substeps, and every particle gets a second half kick from the centres at t + dt. The centres don't depend on the particles, so this is the standard second-order scheme for test particles in a known, time-dependent potential. s = ⌈dt / (η √(r³ / GM))⌉ with η = 0.002 and r² = |x2 − x1|² + ε², at least 1 and at most 100 000. Two-body work is negligible next to the particles, so η is deliberately small.

If any centre or particle value stops being finite (possible only with ε = 0 and a particle passing essentially through a centre), `gal_step` returns NUMERICAL (3) and rolls back to the state at the start of that call. Close passes with ε = 0 can fling individual particles with a large energy error, because a fixed dt cannot resolve a passage much closer than v·dt. They are massless, so the centres and the other particles are unaffected. Use ε of a few tenths of a kpc for visual runs.

## Diagnostics
`gal_energy_drift()` = (E − E₀) / (K₀ + |U₀|) for the two centres, with E = K + U and U = −G m1 m2 / √(r² + ε²). The denominator is K₀ + |U₀| rather than |E₀| because E₀ = 0 exactly for a parabolic orbit, so the usual relative drift would be meaningless. It measures only the centres. Particle energies aren't conserved quantities in a time-dependent potential.

## Limits (`gal_reset`, `gal_step`; INVALID otherwise, and the running encounter is kept)
| Argument | Range |
|---|---|
| m1, m2 | 10⁶ to 10¹⁴ M☉ |
| r_peri_kpc | 0.1 to 10⁵ kpc |
| e | 0 to 10 |
| incl1_deg, incl2_deg | −360 to 360 |
| n_per_disk | 1 to 5000 (contract) |
| disk_r_kpc | 0.1 to 200 kpc |
| softening_kpc | 0 to 100 kpc |
| gal_step n | 0 to 10 000 (contract); 0 is OK and does nothing |
| gal_step dt_myr | greater than 0, at most 10 Myr |
All values must be finite. `GALAXY_LIMITS` in worker.ts repeats these, and the galaxy-unit gate checks every edge against lab.wasm. Before the first successful `gal_reset`: `gal_step` returns NOT_READY (4), f64 getters return NaN, `gal_count` and `gal_positions_ptr` return 0. `gal_centre(i, axis)` is NaN for i > 1 or axis > 2.

## Validation (measured, `cargo test -p simulation-wasm --test galaxy -- --nocapture`, 2026-12-22)
All runs: m1 = m2 = 10¹¹ M☉, disk_r = 15 kpc, q = 25 kpc (rings to 0.6 q, TT72's ring extent), ε = 0, seed 7.
| Test | Measured | Threshold |
|---|---|---|
| Pericentre, dt = 0.25 Myr, e = 1 | r_min = 25.0000124 kpc (relative 4.95 × 10⁻⁷) at t = 1088.5 Myr (predicted 1088.46) | < 10⁻⁴, time within 0.5 Myr |
| Same, e = 0.5 | 25.0000156 kpc (6.22 × 10⁻⁷) | < 10⁻⁴ |
| Same, e = 2 | 25.0000116 kpc (4.64 × 10⁻⁷) | < 10⁻⁴ |
| Isolated disk (m2 = 10⁶ M☉ at q = 10⁵ kpc, 300 particles), dt = 0.5 Myr for 10 outer periods (10 885 steps, 5442 Myr) | worst radius drift about centre 1: 2.07 × 10⁻³ | < 1% |
| Centre energy drift through a parabolic encounter, dt = 1 Myr, to t_peri + 1000 Myr | worst \|drift\| 9.9 × 10⁻⁷ | < 5 × 10⁻⁶ |
| Tidal tail proxy: fraction of disk-1 particles (1000) beyond 2 disk_r from centre 1, 400 Myr after pericentre, dt = 1 Myr | prograde (incl1 = 0°) 0.342; retrograde (180°) 0.000 | prograde > 0.15, retrograde < 0.05, ratio > 4 |
The prograde/retrograde contrast is TT72's qualitative result: direct (prograde) passages raise bridges and tails, retrograde passages barely disturb the disk. The proxy counts particles captured by the companion as "beyond" too. It is a test statistic, not an observable. Speed (lab.wasm in Node 24, Apple silicon): 10 000 particles × 100 steps in about 11 ms.

## References
- Toomre, A. & Toomre, J. 1972, "Galactic Bridges and Tails", *The Astrophysical Journal* 178, 623, doi:10.1086/151823 (bibcode 1972ApJ...178..623T). Authors, title, journal, volume, first page, year (1972 December) and DOI checked against Crossref (api.crossref.org/works/10.1086/151823) on 2026-12-22. The abstract itself could not be fetched (ADS now redirects to scixplorer.org, which refused automated requests). The method description and the prograde/retrograde result above come from the standard account of the paper, not from a re-reading in this task.
- IAU 2015 Resolution B3 (nominal GM☉), IAU 2012 Resolution B2 (au); pc = 648 000/π au (IAU 2015 B2), as already used in DATA_SOURCES.md.
