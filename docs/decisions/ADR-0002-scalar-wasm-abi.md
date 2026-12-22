# 0002 Hand-written scalar Wasm ABI (accepted, 2026-12-22)
**Context.** ADR-0001 puts dynamics in Rust behind a worker. The core is dependency-free, and the snapshot for M1a is at most 16 bodies × 10 scalars.
**Options.** (a) wasm-bindgen with generated JS glue. (b) Raw `extern "C"` exports of scalars, read by a small typed TS wrapper. (c) A shared-memory struct buffer read through a typed-array view.
**Decision.** Option (b), specified in contracts/wasm-v1.md.
**Rationale.** It needs no extra toolchain binary (wasm-bindgen-cli would have to version-match the crate) and no third-party crates. The JS surface is small and auditable, and the core's "no raw memory export" rule holds. Per-snapshot cost is about 160 calls, which is negligible at 30 Hz.
**Tradeoffs.** Strings need a pointer and length, read from adapter memory. Adding fields means a contract revision. Errors are integers that the worker maps to text.
**Revisit when** a profile shows snapshot reads above about 1 ms, or the body count grows past about 1k (then move to option c with a versioned layout).
**Validation.** Native `Lab` tests, a node ABI check of lab.wasm, and the browser smoke test.
