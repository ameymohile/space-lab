# TASK-0039 Scene fixes: placement keys, overlay plane, overlay state props
Done (awaiting review and integration). Owner: Claude "scenefix". Branch task/0039-scene-fixes, worktree .tools/0039-scene-fixes, base 2082b9f.
**Allowed:** apps/web/src/scene/**, tests/e2e/overlays.mjs, tests/e2e/builder.mjs (only to remove the readout wait workaround), this file. model.ts: only optional ViewportProps `overlays?: {hz:boolean;roche:boolean;lagrange:boolean}` and `onOverlaysChange?` (TASK-0038 may add the same lines; use exactly these names and types).
## Acceptance
- [x] Escape and arrow keys work from the first frame of a placement (TASK-0030 issue 2: `keys` returns while `cursor` is null; initialise the cursor at the host or the default distance).
- [x] Overlays (the HZ band, Roche rings, Lagrange markers) are drawn in the pair's instantaneous orbital plane: the plane normal is the relative angular momentum r × v of the secondary about the host. For HZ around a star with no orbiting body, use the system's invariable plane, i.e. the total angular momentum. Fall back to z = 0 when degenerate, and document it.
- [x] Roche rings hidden inside an enhanced marker: the legend notes "inside the enlarged marker; switch to true scale to see it" when that happens.
- [x] Controlled overlay state: when the `overlays` prop is given, Viewport uses it and calls onOverlaysChange; when it is absent, it keeps the internal default (HZ on).
- [x] e2e for each; `node scripts/check.mjs --require-browser` passes.

## Outcome (scenefix, 2026-12-22)
- Placement keys: entering placement sets the starting cursor (half a view radius from the host, or the view centre) and focuses the panel in a layout effect, before the first paint; `keys` also falls back to that starting cursor, so it never returns for want of one. The builder e2e readout wait is removed.
- Overlay planes (overlays.ts `pairNormal`, `hzNormal`, `invariableNormal`, `rocheNormal`): Roche rings use r x v of the satellite about its primary. HZ uses the summed m r x v of the bodies whose `derived.host` is the star; a star with none uses the invariable plane (total angular momentum about the barycentre). Degenerate (|h| <= 1e-12 sum |m r||v|, or no usable bodies): z = 0. Ring meshes are rotated from local z onto the normal. Lagrange markers needed no change: the worker already places L1–L5 in the pair's plane (lab.rs `lagrange`).
- Roche hidden: plate.ts reports, via a new optional `createPlate` callback, when a shown fluid ring's radius in px is within the primary's enhanced marker; the legend then appends "inside the enlarged marker; switch to true scale to see it". Never in true scale.
- Controlled overlays: model.ts gains the two optional props exactly as specified. `overlayControl` uses `overlays` when given (toggles only call `onOverlaysChange`), else internal state (HZ on); `onOverlaysChange` is called on every toggle in both modes.
- Tests (tests/e2e/overlays.mjs): plane normals and controlled state as Node checks of the pure helpers; Roche note in enhanced view, cleared by True scale, back with Enhanced; ArrowRight and Escape straight after the placement region appears; no console errors.
- Gate: `node scripts/check.mjs --require-browser`: 14 passed, 0 failed, 0 skipped.
- Open: App.tsx (TASK-0038) does not yet pass `overlays`, so the controlled path is covered by the pure-helper test only, not in the browser. The plane fallback uses the pair's plane only for Roche; the HZ plane is the star's whole planetary system, not the selected pair.
