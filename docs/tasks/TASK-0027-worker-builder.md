# TASK-0027 Worker and protocol for builder, derived values and merges (worker-v1.3)
Assigned. Owner: Claude "runtime2". Branch task/0027-worker-builder, worktree .tools/0027-worker-builder, base 6c19339.
**Contract:** worker-v1.md v1.3; wasm-v1.md v1.3–v1.5. **Allowed:** apps/web/src/sim/**, apps/web/src/model.ts (add the Body.derived type and Snapshot.runnable; keep the existing fields), tests/e2e/worker-unit.mjs, tests/e2e/abi-wasm.mjs, this file. Not the UI.
## Acceptance
- [ ] Types, abi wrappers for every v1.3/v1.4 export (wrap lab_star_kind_limit only if present, since the v1.5 adapter work is landing in parallel; otherwise fall back to NaN → null limits), worker command handling, the merged event, derived fields, and the steps-taken loop.
- [ ] Tests: worker-unit (mock) for every command and the merged event; abi-wasm against the real lab.wasm (build with node scripts/build-wasm.mjs): an empty preset isn't runnable; add Sun-like plus a super-Earth makes it runnable; derived values for Earth in preset 1 are plausible; a head-on builder pair merges and produces the merged event; budget-limited calls loop.
- [ ] npm run check -- --require-browser passes (the existing UI must still typecheck and work; fill every new field).
