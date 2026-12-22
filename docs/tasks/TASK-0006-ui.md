# TASK-0006 Accessible application shell
Assigned. Owner: Claude Code contributor "ui" (application platform lead role, frontend). Supervisor: Claude orchestrator. Branch task/0006-ui, worktree .tools/0006-ui, base 7076e90.

**Value.** A learner can pick a body without the canvas, play, pause and change rate, read its values as text, edit a mass, add or remove Nova, recover from errors, and reset.
**Read.** docs/DESIGN_SYSTEM.md (the binding spec for layout, tokens, states, keyboard, copy), docs/contracts/worker-v1.md, apps/web/src/sim/protocol.ts, apps/web/src/model.ts, apps/web/src/scene/Viewport.tsx (use as-is, do not edit).
**Allowed paths.** apps/web/index.html, apps/web/src/main.tsx, apps/web/src/App.tsx, apps/web/src/ui/**, apps/web/src/styles.css, this file.
**Excluded.** apps/web/src/sim/* (TASK-0007 writes worker.ts and client.ts), scene/, Rust, package.json, vite config.

## Interface you consume (TASK-0007 implements it in sim/client.ts)
```ts
export function createSimClient(onEvent: (e: WorkerEvent) => void): { send(cmd: Command): void; dispose(): void };
```
Write your own `ui/useSim.ts` hook on top of it: state machine loading → paused ↔ running, halted, load-failed. Edits get a pending state keyed by id. Until client.ts lands, typecheck against a local `declare` or a tiny stub inside ui/ that you delete before you finish. Do not create sim/client.ts.

## Acceptance
- [ ] Layout per DESIGN_SYSTEM: a large viewport with mode labels (Sandbox · Idealized circular orbits · synthetic starting phases · size mode), the transport directly below (Play/Pause names the next action, elapsed simulated days, rate radio group from RATES_DAYS_PER_S, reset kept apart), and a right inspector (named body picker as native radio/list, heading with the selected name, every value with unit and frame, position and velocity as text, an "Advanced diagnostics" disclosure with the three drifts and their definitions). Toggles for true scale vs enhanced markers and for reference circles. Single-column flow under ~900px.
- [ ] Mass editor: draft held separately from live values, limits read from `ready.limits` × catalog mass and shown in the label, inline associated error, "Apply and restart" that discloses the loss of elapsed time, Cancel. Add Nova (orbit in AU and mass in Earth masses, with limits) and explain the one-planet limit. Remove with a confirmation. Selection stays valid after removal. Edits are disabled with an explanation while running.
- [ ] Error and empty states: loading announces progress; load failure has Retry; halted shows the message and a Reset action; missing values show "—", never 0.
- [ ] Classification labels: catalog values are "Measured (JPL/NASA)", Nova is "Generated", positions and velocities are "Simulated", and scale mode is "Visual exaggeration".
- [ ] Accessibility: native controls, visible 3px focus, 24px minimum targets (44 for primary), reduced motion respected, one polite live region for discrete changes only, tokens exactly from DESIGN_SYSTEM. No new dependencies.
- [ ] Pass `npx tsc -p tsconfig.json` and `npx biome check apps/web/src` for your files. Report what you could not verify in a browser.
