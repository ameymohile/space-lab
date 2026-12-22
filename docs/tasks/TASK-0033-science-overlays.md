# TASK-0033 Worker v1.4 + renderer science overlays
Assigned. Owner: Claude "overlays". Branch task/0033-science-overlays, worktree .tools/0033-science-overlays, base 70e5170.
**Allowed:** apps/web/src/sim/**, apps/web/src/model.ts (only the Overlays type, Snapshot.overlays, and optional ViewportProps overlay fields), apps/web/src/scene/**, tests/e2e/overlays.mjs (new) plus one import/call line in tests/e2e/smoke.mjs, test fixtures that construct Snapshot objects (add `overlays`), this file.
**Not allowed:** apps/web/src/ui/**, App.tsx, styles.css (TASK-0030/0031 are editing them; put overlay controls and legend inside the Viewport with scene/scene.css).
## Acceptance
- [ ] worker-v1.4 implemented: defaults and the generated flag from the new exports; Snapshot.overlays per the contract; worker unit tests cover overlay pairing, NaN dropping and the 8-pair cap.
- [ ] Renderer: HZ annulus (translucent green band in the orbital plane, at the active distance scale — use the same scale mapping as orbits, so it is honest in true-scale mode and labelled "schematic" otherwise), Roche ring(s), Lagrange markers; in-viewport toggles (a fieldset of three checkboxes, keyboard reachable, default HZ on, others off) and a legend with the labelling rule text; respects prefers-reduced-motion; no physics writes.
- [ ] e2e: toggles work, legend text present, axe has no new violations.
- [ ] `node scripts/check.mjs --require-browser` passes in the worktree.
