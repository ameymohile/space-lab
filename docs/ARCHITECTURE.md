# Boundaries
A static Vite app talks to a dedicated module worker. Only that worker owns a Rust simulation instance via a narrow scalar WebAssembly API. The same core runs native tests. No backend. See contracts/v1.md. Changes to the contract require orchestrator approval and matching integration tests.
