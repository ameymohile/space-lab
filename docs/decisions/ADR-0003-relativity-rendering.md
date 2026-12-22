# ADR-0003: Relativity formulas in Rust; shaders mirror them and are checked against Rust
Status: accepted 2026-12-22 (orchestrator).

## Context
The "Black hole up close" and "Flying near light speed" views need per-pixel lensing, aberration and Doppler shifts at frame rate. A worker round trip per pixel is impossible. But AGENTS.md makes Rust the source of truth for science.

## Decision
- The physics lives in `crates/relativity`, exposed as stateless `rel_*` Wasm exports (wasm-v1.8).
- A dedicated relativity worker answers batched evaluations and builds lookup tables. The main example is the deflection α(b) table, which the renderer uploads as a texture.
- Closed-form per-pixel formulas (Doppler, aberration, beaming) may be written again in GLSL or TS, only as mirrors. Each mirror has a TS twin that a unit gate checks against golden vectors evaluated through lab.wasm at build time, tolerance 1e-6 relative. A failing gate blocks the merge.
- Background starfields are procedural art and are labelled as art. The distortion applied to them is physics and is labelled with its model and assumptions.

## Consequences
A mirror can never drift silently. The lensing view has the accuracy of the table (sampling density is documented).
