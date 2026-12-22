# TASK-0043 wasm-v1.9 lab_replace_star
Assigned. Owner: Claude "replacer". Branch task/0043-replace-star, worktree .tools/0043-replace-star, base 10a422e.
**Allowed:** crates/simulation-wasm/**, docs/models/ASTRO_MODELS.md, this file.
## Acceptance
- [ ] Tests: replacing the preset-0 Sun with kind 5 keeps the mass, position and velocity bit for bit, gives L = 0 and radius ≈ 2953 m. After one simulated year Earth's orbit matches the unreplaced run to integrator tolerance (only the radius differs, and nothing collides), which is the brief's "orbits unchanged" claim. Earth's T_eq becomes NaN or "no luminous star". Refusal for a non-star. Horizons keeps its epoch. The name rule holds.
- [ ] Rust gates and build-wasm pass.
