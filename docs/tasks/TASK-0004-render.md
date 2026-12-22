# TASK-0004 Inner system plate
Ready for review. Draft by the Codex rendering lead (commit 928395b, preserved verbatim at handoff). Continued by Claude Code contributor "render". Supervisor: Claude orchestrator. Branch task/0004-render, worktree .tools/0004-render, base bbb13e2. Depends on apps/web/src/model.ts and DESIGN_SYSTEM. Only apps/web/src/scene/ and this file. Excludes UI outside the viewport, state and physics. Export named Viewport from scene/Viewport.tsx accepting ViewportProps (signature frozen). Fill a sized relative parent. Make positions legible at multiple scales.
- [x] Draft: original Three.js WebGL2 orthographic plate, named picking, selection reticle, tilt/zoom/reset buttons, WebGL-unavailable fallback, art isolated in art.ts. (Codex)
- [x] Verify and fix against the original criteria: resize, teardown (StrictMode double mount), context loss and restore, guides centered on the current Sun position (not the origin, since the Sun moves about the barycenter), true scale vs enhanced markers with an on-canvas scale-mode label, Nova supported (generic look, labelled "Generated"), no scientific state writes, no NaN positions reaching the GPU (skip and report instead).
- [x] Respect prefers-reduced-motion (no camera easing). Keep 44px controls and focus styles from DESIGN_SYSTEM. Add optional wheel/drag zoom and tilt only if each has a button equivalent (already present).
- [x] Remove the per-frame allocations that matter (Vector3 in the body loop), and dispose models for bodies that disappear (Nova removed).
- [x] Pass strict tsc and Biome. Give smoke steps and limits.

## Files
- apps/web/src/scene/Viewport.tsx: legend, status states (ok, lost, failed), tap-safe picking, context restore, remount via generation key.
- apps/web/src/scene/plate.ts: Sun-centred frame, non-finite skip with warn-once, model disposal, scratch vectors and pooled markers.
- apps/web/src/scene/labels.ts: diamond marker and "(generated)" label for generated bodies.
- apps/web/src/scene/art.ts: "art, not data" header, `Look` (star by index 0, planet, generated), banded generic surface, dashed-guide style.
- apps/web/src/scene/scene.css: legend, notices, action buttons, control surface token #111824, 3px focus outline with 3px dark gap.

## Decisions
- Frame: positions are translated so `bodies[0]` (the Sun by contract) is the origin, then divided by the widest `orbitM`, in f64 before float32 upload. Reference circles have radius `orbitM` and sit at that origin, so they follow the current Sun position. Positions are never exaggerated in either mode; only marker radii change.
- Legend is DOM text (readable by screen readers, scales with text zoom), always visible: "Enhanced marker sizes, not to scale (positions are to scale)" or "True scale: ... locator dots mark sub-pixel bodies"; "Initial reference circles (not measured orbits)" while guides are on; "Generated body, dashed circle (not catalog data)" when a generated body exists; "Not drawn, invalid position or radius: <names>" in the error color when any body is skipped.
- Generated bodies: identified by `body.generated`, not by name. Not color-only: banded surface, dashed guide, diamond outline, "(generated)" in the label.
- Star look follows index 0, not the name "Sun".
- Non-finite body position or radius: the body is hidden, listed in the legend and warned once per name in the console. A non-finite Sun position skips all bodies for that frame (warned once).
- Context loss: `preventDefault` on `webglcontextlost`, show a notice with "Restart 3D view"; on `webglcontextrestored` Three reinitialises and the plate redraws. Init failure keeps the WebGL 2 fallback with Retry.
- `dispose()` does not force context loss, so StrictMode's second mount reuses the same canvas.
- No wheel or drag camera controls. Every camera operation is a button; page scroll and pinch zoom stay with the browser. Camera changes are instant, so reduced motion needs no special path (nothing animates).
- Picking: pointerdown/pointerup on the overlay with passive listeners and default touch-action. A pick needs the same primary pointer, under 10 px travel; a second finger or pointercancel cancels it. Works for mouse, pen and touch.
- Empty snapshot: models are disposed, the star field still renders, and "No bodies to display." shows as a status.

## Commands (real results, in the worktree)
- `npx tsc -p tsconfig.json`: exit 0, no output.
- `npx biome check apps/web/src/scene`: "Checked 5 files ... No fixes applied.", no errors or warnings (the only notice is the pre-existing biome.json `recommended` deprecation).
- Throwaway harness (scratchpad, not committed): Vite 8 + playwright-core with channel "chrome" (headless, SwiftShader), the Viewport inside `<StrictMode>` with a fake snapshot whose Sun is offset from the origin. Screenshots checked by eye: enhanced, true scale, Nova added (dashed circle, banded globe, diamond, legend line), Nova removed, NaN Venus (hidden, legend error, one console warning), empty, guides off, context lost (notice), context restored (redraw OK), unmount/remount, keyboard focus ring under reduced motion. Mouse click picked Venus (index 2); a 56 px mouse drag did not pick; a synthetic touch pointerdown/pointerup picked. No page errors.

## Smoke steps
1. Mount `<Viewport>` inside a sized `position: relative` parent under StrictMode with a real snapshot. Expect Sun centred, labelled bodies, legend top-left, camera buttons bottom-left.
2. Toggle `trueScale`: legend text changes, planets become locator dots, positions don't move.
3. Toggle `guides`: circles and the guide legend line appear or disappear.
4. Add a generated body (Nova): dashed circle, diamond, "(generated)" label, extra legend line. Remove it: all of it disappears.
5. Click or tap a body or label: `onSelect` fires with its index; a drag or pinch does not.
6. In DevTools run `document.querySelector('.orbit-plate canvas').getContext('webgl2').getExtension('WEBGL_lose_context').loseContext()`: notice appears; `restoreContext()` on the same extension redraws.
7. Tab through the camera buttons: focus ring visible; zoom and tilt limits disable buttons.

## Limits
- After a context restore, a later unmount logs about 30 browser "object does not belong to this context" warnings: Three's dispose listeners still point at buffers from the lost context. They have no visible effect.
- Startup logs two "texImage3D: FLIP_Y or PREMULTIPLY_ALPHA" WebGL warnings from Three's internals in Chrome/SwiftShader (not from this code).
- Not checked: 320 CSS px width, 200% text, a screen reader, a real touch device or a real GPU (only SwiftShader), and a live worker snapshot (fake data only).
- The tilt glyphs (⌃ ⌄) have accessible names and tooltips but no visible text label.
- `annotate` still allocates small arrays per draw (label boxes, sort copy). The body loop itself does not allocate apart from first-time model creation.
- The legend line for generated bodies uses a lavender diamond; that color is only decoration next to the text.
