# TASK-0040 HCI-M1b remediation, viewport part
Done, awaiting integration. Owner: Claude "a11yscene". Branch task/0040-hci-scene, worktree .tools/0040-hci-scene, base fb53513.
**Allowed:** apps/web/src/scene/** (including scene.css), tests/e2e/ (a new hci-scene.mjs and one call line in smoke.mjs), docs/reviews/HCI-M1b.md (status column only, for the items you fix), this file. Not ui/, App.tsx or styles.css (TASK-0038 is editing them). If a fix needs those files, write the exact patch into this task file for the orchestrator.
## Items (see docs/reviews/HCI-M1b.md)
- N1 / F6: at 200% text the camera controls cover the legend and the canvas collapses. Inside the viewport, lay out legend, canvas (min-height ≈ 40vh) and controls in normal flow at narrow widths and large text. Canvas labels scale with the root font size.
- F8: tilt and camera buttons get visible text or an accessible name plus a visible description (not title-only).
- S1: placement announcements are throttled. Repeated arrow presses announce a short delta, e.g. "1.2 au", debounced, not a full sentence every time.
- F5 / N9 (viewport part): at 320 px the first screen shows the orbit view. Do what is possible within scene/ and put any needed App/styles patch in this file.
## Acceptance
- [x] An e2e at 1280×800 with 200% text: canvas ≥ 40vh, legend not overlapped (no bounding-box overlap). At 320 px, the canvas is visible on the first screen as far as scene/ allows. Axe clean.
- [x] `node scripts/check.mjs --require-browser` passes.

## Result
Measured with vite preview and Chrome headless (playwright-core). Before = base fb53513; after = this branch.

| Check | Before | After |
|---|---|---|
| 1280×800, 200% text: canvas height | 0 px (frame clipped at 320 px) | 320 px (= 40vh) |
| 1280×800, 200% text: dock over legend | 252 px | 0 (dock, canvas and legend stacked in flow) |
| 1440×900, 200% text: canvas, dock over legend | 0 px, 252 px | 360 px, 0 |
| 1280×800, 100% text (overlay layout kept) | dock 100 px tall, legend clear | unchanged: dock 100 px, legend clear |
| 320×640: canvas top / height / dock over canvas | 707 px / 158 px / 142 px | 481 px / 256 px / 0 (canvas first in the plate) |
| Canvas labels, "Tilt" text at 200% | 14 px, 12 px | 28 px, 26 px |
| Held arrow, 12 presses at 30 Hz | 12 full sentences queued | 2: the full sentence, then "1.68 au from Sun, circle" 400 ms after the keys rest |

- **N1 / F6.** scene.css: below a 48em frame width (container em, so 200% text triggers it) the plate is in flow: canvas first with `min-height: max(240px, 40vh)`, then the dock, then the legend. Nothing overlays the view. At wider frames the overlay layout is unchanged. The frame grows with the plate (two `.viewport-frame:has(> .orbit-plate)` rules, see the patch below). Canvas labels scale by root font size / 16 (`labels.ts textScale`, read each frame in plate.ts). Dock text sizes moved from px to rem. The placement panel stays inside the view in both layouts, and its compact threshold grows with the text size.
- **F8.** Camera group: visible "Zoom − +" (names "Zoom out", "Zoom in"); "Top-down" and "Edge-on" (names "Tilt toward top-down" and "Tilt toward edge-on"), both described by the visible state "Tilt 50° from top-down"; "Reset" (name "Reset camera"). No camera control relies on `title` now. Zoom and tilt each stay on one line; dock text no longer breaks inside words at 320 px (`.stage` sets `overflow-wrap: anywhere`).
- **S1.** The first arrow of a burst announces the full sentence as before. Later arrows stay silent until 400 ms without a press, then a short delta is announced: distance and orbit kind, or speed for Shift+arrows. The visible readout updates on every press. Place, cancel and errors are announced at once and cancel a pending delta.
- **F5 / N9, viewport part.** At 320 px the canvas is the first thing in the plate and starts at y = 481. The 481 px above it belong to App (mode bar, presets, body size), so the rest is the App patch below.
- **Tests.** tests/e2e/hci-scene.mjs, called from smoke.mjs: label scale (unit), 200% layout plus axe, 320 px layout plus axe and no word breaks, F8 names and descriptions, S1 announcement count. Axe reports 0 violations of any impact at 200% and at 320 px.

## Costs and limits
- In the flow layout the transport moves further down, because dock and legend now take space instead of covering the view. Play: 1079 → 1863 px at 1280×800 with 200% text, 941 → 1494 px at 320×640. This is the honest cost of N1's fix. Two ways to cut it, both in scene/ and not done here: a collapsed "Legend" disclosure, and an "Overlays" disclosure at narrow widths.
- Not run: a screen reader (S1 was checked through live-region mutations), forced colours, Firefox and Safari, OS-level text scaling. Canvas label contrast is still not measured.

## Patch for the orchestrator (styles.css, owned by TASK-0038)
1. Move the frame rules from scene.css into styles.css: delete the two `.viewport-frame:has(> .orbit-plate)` rules from the top of the TASK-0040 block in scene.css, then apply:
```diff
@@ .viewport-frame (line ~171)
 .viewport-frame {
   position: relative;
   flex: 1 1 auto;
+  flex-shrink: 0;
+  display: flex;
+  flex-direction: column;
   min-height: 320px;
   background: var(--ink);
 }
@@ @media (max-width: 900px) (line ~725)
   .viewport-frame {
     flex: none;
-    height: 60vh;
-    min-height: 320px;
+    min-height: max(320px, 60vh);
   }
```
2. Remove the old F6 block (TASK-0024, styles.css ~1251-1279) except the container declaration. scene.css now owns the plate's flow layout and wins on specificity anyway:
```diff
 .viewport-frame {
   container: plate-frame / inline-size;
 }
-
-@container plate-frame (max-width: 48em) {
-  .orbit-plate { display: flex; flex-direction: column; }
-  .orbit-plate > div[aria-hidden="true"] { position: relative; flex: 1 1 auto; min-height: 0; order: 2; }
-  .orbit-plate > .plate-legend { position: static; order: 1; flex: none; max-width: none; border-width: 0 0 1px; border-radius: 0; }
-}
```
3. N9, App part (so the canvas starts higher than 481 px at 320): follow HCI-M1b N9. At narrow widths show only "Sandbox" plus the size mode and put the other model labels in a "Model labels" disclosure. Render the presets as the N2 buttons in one wrapping row. Draw separators with `gap` and a border instead of text "·".
