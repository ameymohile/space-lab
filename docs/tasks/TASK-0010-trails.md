# TASK-0010 Sampled history trails and follow camera
Assigned. Owner: Claude contributor "render2". Supervisor: Claude orchestrator. Branch task/0010-trails, worktree .tools/0010-trails, base dbf5b10.
**Value.** Learners see actual simulated trajectories, not only the initial reference circles, and can keep a small body centered.
**Allowed paths.** apps/web/src/scene/**, this file. ViewportProps are frozen.
## Acceptance
- [ ] A render-only ring buffer of past positions per body (keyed by index + name), sampled from incoming snapshots at no more than one sample per simulated ~0.5 day and no more than N=720 points per body. Positions are stored relative to the Sun as Float64 and converted on upload. Clear on reset (elapsedS decreases, or the body set or names change).
- [ ] Draw as a fading line labelled in the legend "Sampled simulated history (this run)", visually distinct from the reference circles (solid fade vs thin circle) and not color-only. Add a toggle button in plate-tools ("Trails on/off", with aria-pressed).
- [ ] Follow camera: a "Center: Sun / Selected" toggle (aria-pressed) that recenters the view on the selected body each frame without changing scale. Positions are recentered in f64. Instant under reduced motion; no easing anyway.
- [ ] Zero per-frame allocation in the steady state (preallocated BufferAttribute with setDrawRange). Dispose everything.
- [ ] Pass npx tsc -p tsconfig.json and npx biome check apps/web/src/scene. Optionally visually verify with a throwaway harness outside the repo; report honestly.
