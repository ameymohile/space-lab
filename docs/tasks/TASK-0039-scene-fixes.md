# TASK-0039 Scene fixes: placement keys, overlay plane, overlay state props
Assigned. Owner: Claude "scenefix". Branch task/0039-scene-fixes, worktree .tools/0039-scene-fixes, base 2082b9f.
**Allowed:** apps/web/src/scene/**, tests/e2e/overlays.mjs, tests/e2e/builder.mjs (only to remove the readout wait workaround), this file. model.ts: only optional ViewportProps `overlays?: {hz:boolean;roche:boolean;lagrange:boolean}` and `onOverlaysChange?` (TASK-0038 may add the same lines; use exactly these names and types).
## Acceptance
- [ ] Escape and arrow keys work from the first frame of a placement (TASK-0030 issue 2: `keys` returns while `cursor` is null; initialise the cursor at the host or the default distance).
- [ ] Overlays (the HZ band, Roche rings, Lagrange markers) are drawn in the pair's instantaneous orbital plane: the plane normal is the relative angular momentum r × v of the secondary about the host. For HZ around a star with no orbiting body, use the system's invariable plane, i.e. the total angular momentum. Fall back to z = 0 when degenerate, and document it.
- [ ] Roche rings hidden inside an enhanced marker: the legend notes "inside the enlarged marker; switch to true scale to see it" when that happens.
- [ ] Controlled overlay state: when the `overlays` prop is given, Viewport uses it and calls onOverlaysChange; when it is absent, it keeps the internal default (HZ on).
- [ ] e2e for each; `node scripts/check.mjs --require-browser` passes.
