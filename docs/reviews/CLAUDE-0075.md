# TASK-0075 review (Kerr observables and distant shadow)

**Verdict: approve.** No High or Medium findings. Every scalar observable and every shadow vertex I probed agrees with an independent evaluation of the published relations. Scalars agree to 1e-14 relative or better, and shadow vertices to 2.7e-15 m with m = 1 m. That holds for spins 0 through 1 − 2⁻⁵³ and inclinations 0 through π. Refusals, units and the Wasm/TS surface match the v1.14 contract text. There are three Lows, all documentation or coverage. None needs a code change.

Claude Code reviewed `93c1fd1` on `review/0077-kerr`. No product or test files changed. The probes live in the session scratchpad (`kerrrev/call.mjs`, `probe.py`, `extra.py`). They are described below so they can be rewritten and rerun.

## Method

- `call.mjs` instantiates the real `apps/web/public/lab.wasm` in Node 24.21 (built by `node scripts/build-wasm.mjs` from this commit, 210004 bytes). It evaluates a JSON list of `kerr_*` calls and returns NaN as `null`.
- `probe.py` computes the reference values with Python `decimal` at 50 digits. It is written from the papers, not from `kerr.rs`, and avoids the code's closed forms on purpose:
  - Light rings are the bisected roots of √x(x − 3) + 2sa = 0 (BPT 2.17), not the arccos/cos form.
  - ISCO radii are the bisected roots of x² − 6x + 8sa√x − 3a² = 0 (BPT 2.20), not Z₁/Z₂.
  - Efficiency is 1 − E from the full circular-orbit energy (BPT 2.12) at that root, not the 1 − √(1 − 2/3x) shortcut.
  - Ω = s/(x^{3/2} + sa) in units of c/m (BPT 2.16). The ZAMO rate is ω = 2ax/A with A = (x² + a²)² − a²Δ sin²θ. The static limit is 1 + √(1 − a² cos²θ).
  - Shadow: for each vertex angle φ = 2πk/n I take Bardeen's λ(x), η(x) (Perlick & Tsupko eqs. 54–55) and α = −λ/sin i, β = ±√(η + a² cos²i − λ² cot²i). I find the visible x interval by bisecting β² = 0 on either side of the polar orbit λ = 0. Then I bisect x until atan2(β, α + a sin i) = φ. This uses the contract's sampling definition (centre (−a sin i, 0), counterclockwise from φ = 0) but not the code's F(u)/R(u) reparametrization.
- I also ran the existing Rust and e2e tests, clippy and fmt (output at the end).

## Confirmed (independent numbers, m = GM/c² = 1 m unless stated)

| Item | Result |
|---|---|
| Horizons, a ∈ {0, 1e-14, 1e-8, 0.1, 0.5, 0.6, 0.9, 0.998, 1−2⁻³⁰, 1−2⁻⁵³} | r₊ within 1e-14. r₋ within 1e-15, e.g. a = 0.6 gives 1.8 and 0.2. |
| Ergosphere at θ ∈ {0, 0.3, π/2, 2.5, π}, same spins | Within 1e-14. Equals r₊ at the poles and 2 at the equator. |
| Light rings, ISCO, efficiency, both directions | Within 1e-13 for a < 0.999. a = 0.5: r_ph 2.3472963553338606 / 3.5320888862379562, r_ms 4.233002529530825 / 7.554584714512358, ε 0.0821179933392242 / 0.04514222695272374. a = 1−2⁻⁵³: r_ph 1.000000017206379 / 4, r_ms 1.000007629445463 / 9, ε 0.4226453259983918 (Decimal ...917) / 0.037749551350623745 (Decimal ...724). The prograde ε → 1 − 1/√3. |
| Ω, both directions, at x = r_ph(1 + 1e-12), 4.5, 6, 100 | Within 1e-15 c/m. The domain starts at that direction's light ring (retrograde x = 3 at a = 0.5 → NaN). |
| ZAMO ω at x = r₊(1 + 1e-9), 2 or r₊ + 0.1, 10 and θ ∈ {0, 1, π/2} | Within 1e-14 c/m. Zero at a = 0, NaN at r = r₊. |
| SI units, GM☉ = 1.32712440018e20 | r_ms(a = 0.5, prograde), Ω(x = 10, retrograde) and ω(x = 3, θ = 1) match m = GM/c², Ω ∝ c/m within 1e-14 relative. |
| Shadow, 48 vertices, a ∈ {0, 1e-8, 0.3, 0.5, 0.9, 0.998, 1−2⁻³⁰} × i ∈ {0, 0.1, π/3, π/2, 2.7, π} | Worst vertex error 2.7e-15 over all 42 cases. a = 1−2⁻⁵³ at i = 0.05, 1, π/2: 2.2e-15. |
| a* = 0 shadow | Circle of radius 5.196152422706632 = √27 at every inclination. |
| i = 0 circle radius √(η(x_q) + a²) at the polar orbit x_q (root of x³ − 3x² + a²x + a² = 0) | a = 0.5: 5.120531191625938 (x_q = 2.88321774192635). a = 0.9: 4.916063380228331. a = 0.998: 4.830421318511488. a = 1−2⁻⁵³: 4.82842712474619 = 2 + √8. Differences ≤ 8.9e-16. |
| Near-extreme flattening at i = 90°, a = 1−2⁻⁵³, n = 4096 | Vertex 0 has α = 6.999999999999999 (retrograde ring → 7). Vertex n/2 has α = −2.0000000258 (prograde → −2, within the documented 3e-8). Near x → 1 the curve satisfies α + 2 = (x − 1)², β² = x³(4 − x), so the edge meets α = −2 at β = ±√3. 1389 vertices lie within 1e-3 of α = −2, as expected. |
| Symmetry | β(k) = −β(n − k) and α(k) = α(n − k) within 4.7e-15. Inclinations i and π − i give the same polygon within 1.8e-15. |
| Sampling order and centre | Index 0 is the vertex with the largest α in every tested (a, i) case. β > 0 for 0 < k < n/2, so the order is counterclockwise. Vertices lie on rays from (−a sin i · GM/c², 0) at 2πk/n, as the v1.14 text says. The light-ring identity α = −c/Ω at i = π/2 also holds in the e2e test. |
| Small spin | ISCO splitting at a = 1e-8 has 6.5e-10 relative error, at a = 1e-5 1.0e-11. At a = 1e-14 the 6.2e-3 relative error is ≈ 4e-16 absolute, which is the ulp of 6, so representation sets the limit, not cancellation. The photon split at a = 1e-14 is good to 6e-5 relative. |
| Refusals (all NaN) | a = 1, a = −1e-300, a = NaN, GM = 0, −1 or ∞, GM = 1e-310 (m underflows), θ = −1e-300, θ = π + 4.5e-16, θ = NaN. Sign 1.0000000000000002 or −0 (photon, ISCO, efficiency, Ω). n = 2, 16385 or ∞; index 1.5, −1, n, NaN or 2³²; axis 0.5 or 2; inclination −0.1. a = 1 in efficiency and shadow. The boundary cases n = 3 and n = 16384 (index 16383) return finite values. |
| Wasm wrapper | `direction()` takes exactly ±1.0. `kerr_shadow` rejects fractional or saturated n/index before the `usize` cast (NaN → 0, −1 → 0 and ∞ → `usize::MAX` all fail the round trip). Axis 0/1 selects α/β. |
| TS typing | `KerrExports` lists all nine exports with the contract's argument order. `KerrDirection = 1 \| -1` and `axis: 0 \| 1` are narrower than the f64 wire, which is fine. `asKerrExports` checks that each export is present. |

## Findings

No High or Medium findings.

### L1. NaN on underflow for valid inputs is only implicit in the v1.14 text

Some valid inputs give NaN, not 0 or a subnormal, because the result underflows. With m = 1 m:

- `kerr_inner_horizon(c², 1e-200)` → NaN (true value 5e-401 m)
- `kerr_orbital_omega(c², 0.5, 1e300, 1)` → NaN
- `kerr_frame_dragging(c², 0.6, 1e200, 1)` → NaN

This is deliberate (`Err(NumericalFailure)`, tested in `refuses_invalid_or_unrepresentable_inputs`). The contract covers it under "numerical failure gives NaN". But the inner-horizon bullet says only "the inner value at spin zero is the limit 0", so a reader could expect a tiny nonzero spin to give ≈ 0. Suggest one sentence: "a nonzero result that underflows f64 is NaN, e.g. the inner horizon at a* ≲ 1e-162 for one solar mass." Physical inputs are not affected.

Reproduce: `node call.mjs <<< '[["kerr_inner_horizon",89875517873681764,1e-200]]'` prints `[null]`.

### L2. `asKerrExports` has no consumer yet, and the e2e test bypasses the TS types

`KerrExports` is imported only by `tests/e2e/abi-wasm.mjs`. That file is plain JS, so its calls with invalid selectors (sign 0.5, axis 2) never meet the `1 | -1` and `0 | 1` types. Nothing type-checks a real call site. This fits the task's Rust+Wasm scope. When a UI consumer lands, it should keep the narrow types and not widen them to `number`.

### L3. The validation text does not list the i = π and a* ≲ 1e-8 shadow cases

The Rust shadow test covers i = 0.1, π/3, π/2 and 2.7 at a = 0.5, 0.9 and 0.998, plus the a = 0 and 1e-14 circles. Neither the Rust nor the e2e tests sample i = π (where float sin i = 1.2e-16 ≠ 0) or small nonzero spins at an inclination. Both are correct in my probe (i = π: 1.8e-15; a = 1e-8 at four inclinations: 2.7e-15). Adding them to the existing loop would pin the "no division by a or sin i" claim. Coverage only.

## Test output (this worktree)

```
$ cargo test -p relativity --test kerr
running 6 tests
test horizons_static_limit_and_zamo ... ok
test equatorial_orbits_and_binding_energy ... ok
test refuses_invalid_or_unrepresentable_inputs ... ok
test schwarzschild_limit ... ok
test near_extremal_limits ... ok
test shadow_matches_bardeen_at_inclination ... ok
test result: ok. 6 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.01s

$ cargo test -p relativity        # kerr 6, schwarzschild 12, special 9, wormhole 9: all ok
$ cargo clippy -p relativity -p simulation-wasm --all-targets -- -D warnings   # clean
$ cargo fmt --check               # clean

$ node scripts/build-wasm.mjs && node tests/e2e/abi-wasm.mjs
build-wasm: wrote .../apps/web/public/lab.wasm (210004 bytes)
✔ Kerr observables work before reset and reject invalid scalar selectors (1.631458ms)
ℹ tests 28
ℹ pass 28
ℹ fail 0

$ python3 probe.py
scalar/shadow checks: 294 rows, 0 failures, worst scalar err 0.111 of tolerance
```

I did not run `tsc` in this worktree because it has no `node_modules`. The TS review above was done by reading the code.

**Status:** L1 fixed in wasm-v1.14 text by the orchestrator; L2 closes when TASK-0076 consumes asKerrExports; L3 logged.
