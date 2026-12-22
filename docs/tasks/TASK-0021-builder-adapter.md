# TASK-0021 Builder and derived observables in the adapter (wasm-v1.3)
Assigned. Owner: Claude "builder". Branch task/0021-builder, worktree .tools/0021-builder, base 3c4c993.
**Contract:** docs/contracts/wasm-v1.md v1.3 (binding; propose clarifications in your report). **Allowed:** crates/simulation-wasm/**, docs/DATA_SOURCES.md (template data), the root Cargo.toml only if needed, this file. Don't edit crates/simulation-core or crates/astro-models (consume them; request changes).
## Acceptance
- [ ] Every v1.3 export, with native tests: an empty preset isn't runnable; two stars make it runnable; a binary is bound with a correct period (Kepler); a planet around each star of a binary; template defaults and limits; derived values for Earth in preset 1 (a ≈ 1 au, e ≈ 0.017, period ≈ 365.25 d, T_eq ≈ 255 K with A = 0.306, HZ status 0); Venus too hot; a black-hole kind; atomic failures; the 16-body cap; previous presets and tests unchanged.
- [ ] Archetype template data is cited (with the source URL and access date). Don't invent radii or masses; if you use a relation, cite it and state its validity domain.
- [ ] fmt, clippy -D warnings, cargo test --workspace, and node scripts/build-wasm.mjs all pass. Report the export list.
