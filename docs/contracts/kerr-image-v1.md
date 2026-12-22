# Kerr image v1 (accepted 2026-12-22, orchestrator; TASK-0081 Rust + TASK-0082 view)

Ray-traced image of a spinning black hole for a distant observer. Physics in Rust (ADR-0003); the browser only colours a lookup grid.

## Wasm export (wasm-v1.15, stateless, f64 in/out, NaN on invalid input or numerical failure)
`kerr_ray(gm, spin, inclination_rad, alpha_m, beta_m, disk_in_m, disk_out_m, field) -> f64`
- Traces the null geodesic arriving at a distant observer at inclination i (from the spin axis) with Bardeen screen coordinates (α, β) in metres (same convention and centre as `kerr_shadow`, v1.14), backwards from the observer.
- Thin, opaque, equatorial disk between `disk_in_m` and `disk_out_m` (0 < in < out; in ≥ prograde ISCO is the physical default but any in > outer horizon is accepted). `disk_out_m = 0` means no disk.
- `field`:
  - 0 outcome: 0 escaped to infinity, 1 captured by the horizon, 2 hit the disk (first crossing of θ = π/2 inside [in, out]).
  - 1, 2: escaped ray's sky direction at infinity, polar angle θ∞ in [0, π] and azimuth φ∞ in [0, 2π) about the spin axis (NaN unless outcome 0).
  - 3: disk hit radius r in m (NaN unless outcome 2).
  - 4: redshift factor g = ν_obs/ν_emit for a disk element on a prograde Keplerian circular orbit at r (NaN unless outcome 2).
  - 5: number of equatorial crossings before termination (images order: 0 direct, 1 first ring…).
- Accuracy: for spin 0, escaped-ray deflection matches `rel_*` Schwarzschild tracing to 1e-6 rad; the capture boundary matches `kerr_shadow` to 1e-3 of the shadow radius on 64 directions; documented in docs/models/RELATIVITY.md with tolerances. Cost: ≤ 50 µs per ray median in release Wasm on the dev Mac (report measurement).
- Spin in [0, 1), inclination in [0, π], |α|, |β| ≤ 1e3 GM/c² equivalent; otherwise NaN.

## Worker message (relativity worker; additive to relativity-ui-v1 RelEngine)
`kerrImage(gm, spin, inclinationRad, diskInM, diskOutM, size, fovM) -> { size, fields: Float32Array(size*size*4) }`
- Square grid of `size` × `size` (32 ≤ size ≤ 512) screen points spanning [−fovM, fovM] in α and β, row-major from top-left (β positive up).
- Per pixel 4 floats: outcome, then (θ∞, φ∞) for escaped, or (r, g) for disk hits, then crossing count. Unused = NaN.
- May be computed progressively (coarse first); each reply is complete for its size. Cancellation: a newer request supersedes.

## View (TASK-0082)
- Colours the grid: escaped → a labelled art sky (procedural grid/stars, labelled "Art: background sky"), disk → temperature/brightness scaled by g (labelled "Illustrative colour; g from established theory"), captured → black.
- Shows the `kerr_shadow` outline overlay toggle for comparison. Text alternative describes shadow asymmetry and the brighter approaching side.
- Until TASK-0081 merges, the view develops against a TS mock in tests only (never shipped), marked `// MOCK: replace with wasm` and removed at integration.

## Clarifications (accepted after TASK-0081)
- With `disk_out_m = 0` (no disk), `disk_in_m` is ignored but must be finite; otherwise NaN.
- A disk inner edge between the outer horizon and the prograde photon orbit is accepted: hits there report outcome 2 and r, but g (field 4) is NaN because no circular orbit exists there. The view labels such pixels "no circular orbit here".
- A ray exactly in the equatorial plane (i = π/2 and β = 0 exactly) never crosses θ = π/2 and so never reports a disk hit.
- The export caches the last input set: read fields 0–5 of one pixel consecutively (one trace per pixel); interleaving pixels across fields re-traces.
- Measured (TASK-0081): spin-0 deflection error 1.7e-11 rad; capture boundary 4.8e-8 of the shadow radius; median 21–29 µs per pixel in release Wasm on an M4 under load.
- Pixel (col, row) samples the cell centre: α = −fovM + (col + 0.5)·2fovM/size, β = fovM − (row + 0.5)·2fovM/size (TASK-0082).
- When `kerr_ray` returns NaN for the outcome, all four per-pixel floats are NaN; the view shows such pixels in a distinct colour and counts them (TASK-0082).
- (CLAUDE-0093 L6) The relativity page's worker additionally limits spin to [0, 0.998] and inclination to [0, π/2] for `kerrImage`; a request outside them rejects with a readable reason. Validation happens before the request supersedes an older one.
