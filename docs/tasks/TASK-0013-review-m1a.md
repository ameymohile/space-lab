# TASK-0013 Independent review of the integrated M1a slice
Assigned. Owner: **Codex** reviewer (independent; it implemented none of 0004–0007). Reports to the Claude orchestrator. Branch review/0013-m1a, worktree .tools/0013-review, base cf37ab0.
**Scope.** Everything merged into task/0001-lab: crates/simulation-wasm, apps/web/src/{App.tsx,main.tsx,ui/,sim/,scene/}, scripts/, tests/e2e/, vite.config.ts and the contracts in docs/contracts/.
**Allowed paths.** docs/reviews/M1a.md and this file ONLY. Do not edit implementation code (findings go back to the owners).
## Method
- Run `node scripts/check.mjs` and record the output.
- Review for correctness against the contracts (wasm-v1 incl. v1.1/v1.2, worker-v1 incl. v1.1), scientific labelling honesty, error handling, security (CSP, untrusted input, resource bounds), accessibility (DESIGN_SYSTEM), performance (per-frame allocation, worker message rate), and maintainability.
- Report every finding as: severity (Blocker/High/Medium/Low/Info), file:line, evidence, impact, recommended fix. Mark which ones you confirmed by running something.
