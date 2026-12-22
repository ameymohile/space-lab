# TASK-0040 HCI-M1b remediation, viewport part
Assigned. Owner: Claude "a11yscene". Branch task/0040-hci-scene, worktree .tools/0040-hci-scene, base fb53513.
**Allowed:** apps/web/src/scene/** (including scene.css), tests/e2e/ (a new hci-scene.mjs and one call line in smoke.mjs), docs/reviews/HCI-M1b.md (status column only, for the items you fix), this file. Not ui/, App.tsx or styles.css (TASK-0038 is editing them). If a fix needs those files, write the exact patch into this task file for the orchestrator.
## Items (see docs/reviews/HCI-M1b.md)
- N1 / F6: at 200% text the camera controls cover the legend and the canvas collapses. Inside the viewport, lay out legend, canvas (min-height ≈ 40vh) and controls in normal flow at narrow widths and large text. Canvas labels scale with the root font size.
- F8: tilt and camera buttons get visible text or an accessible name plus a visible description (not title-only).
- S1: placement announcements are throttled. Repeated arrow presses announce a short delta, e.g. "1.2 au", debounced, not a full sentence every time.
- F5 / N9 (viewport part): at 320 px the first screen shows the orbit view. Do what is possible within scene/ and put any needed App/styles patch in this file.
## Acceptance
- [ ] An e2e at 1280×800 with 200% text: canvas ≥ 40vh, legend not overlapped (no bounding-box overlap). At 320 px, the canvas is visible on the first screen as far as scene/ allows. Axe clean.
- [ ] `node scripts/check.mjs --require-browser` passes.
