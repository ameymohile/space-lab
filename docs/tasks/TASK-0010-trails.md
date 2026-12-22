# TASK-0010 Sampled history trails and follow camera
Ready for review. Owner: Claude contributor "render2". Supervisor: Claude orchestrator. Branch task/0010-trails, worktree .tools/0010-trails, base dbf5b10.
**Value.** Learners see actual simulated trajectories, not only the initial reference circles, and can keep a small body centered.
**Allowed paths.** apps/web/src/scene/**, this file. ViewportProps are frozen.
## Acceptance
- [x] A render-only ring buffer of past positions per body (keyed by index + name), sampled from incoming snapshots at no more than one sample per simulated ~0.5 day and no more than N=720 points per body. Positions are stored relative to the Sun as Float64 and converted on upload. Clear on reset (elapsedS decreases, or the body set or names change).
- [x] Draw as a fading line labelled in the legend "Sampled simulated history (this run)", visually distinct from the reference circles (solid fade vs thin circle) and not color-only. Add a toggle button in plate-tools ("Trails on/off", with aria-pressed).
- [x] Follow camera: a "Center: Sun / Selected" toggle (aria-pressed) that recenters the view on the selected body each frame without changing scale. Positions are recentered in f64. Instant under reduced motion; no easing anyway.
- [x] Zero per-frame allocation in the steady state (preallocated BufferAttribute with setDrawRange). Dispose everything.
- [x] Pass npx tsc -p tsconfig.json and npx biome check apps/web/src/scene. Optionally visually verify with a throwaway harness outside the repo; report honestly.

## Files
- apps/web/src/scene/trails.ts (new): `History`, a render-only per-index ring buffer (Float64Array, 720 points x 3, Sun-relative metres) sampled from snapshots, and `Ribbon`, a preallocated screen-space ribbon mesh (2.5 CSS px wide, alpha fading from oldest to newest) uploaded with update ranges and `setDrawRange`.
- apps/web/src/scene/plate.ts: samples history every draw (time-gated), follow centre in f64, Sun-relative reference circles and lighting under follow, ribbon per body model (created and disposed with the model), `Camera.follow` and `Layers.trails`. Removed the `[0, 0, 0]` literal and per-frame `Color.set(string)` calls.
- apps/web/src/scene/Viewport.tsx: "Trails" toggle and "Center: Sun / Selected" segmented toggle (all `aria-pressed`) in a second `plate-tools` fieldset ("View"); legend lines "Sampled simulated history (this run)" and "Centered on <name>; scale unchanged" or the Sun fallback. Reset camera also returns the centre to the Sun.
- apps/web/src/scene/art.ts: `trailTint` (art, pigment mixed toward white).
- apps/web/src/scene/scene.css: `.plate-dock` (wraps the two groups on narrow plates), `.plate-camera`, `.plate-options`, pressed state (amber fill, dark ink, check mark), `.legend-trail` gradient swatch.

## Decisions
- Sampling: one global "last sample" time. A snapshot is sampled when `elapsedS - lastSampleS >= 43 200 s` (0.5 day), so redraws for camera, resize or repeated snapshots add nothing. Each sample stores `position - Sun position` in f64. A body with a non-finite position is skipped for that sample (not stored, the plate already reports it); a non-finite Sun skips the whole sample.
- Reset: the whole history clears when `elapsedS` decreases, or when the body count, any name or the order changes (keyed by index + name). Adding or removing Nova therefore clears every trail.
- Drawing: the ring is uploaded in time order followed by the live position, so the line meets the body. Upload converts `(stored - centre) / extent` in f64, then float32. The Sun has no trail (its Sun-relative history is zero). Trails keep sampling while hidden, so turning them back on shows the run so far.
- Distinct from reference circles by form, not only color: a 2.5 px ribbon that fades to transparent at the oldest end, versus the 1 px uniform circle (dashed for generated bodies). Ribbon width is in screen space because WebGL ignores `linewidth`. Selected body trail is amber, others a light tint of the body pigment (art).
- Follow: centre = selected body minus Sun, in f64; every position, the reference circles and the lighting direction are translated by it. Scale (extent, zoom, marker sizes) is unchanged. Instant (no easing exists). Falls back to the Sun when the selection is the Sun, out of range or non-finite; the legend says which. Trails stay in the Sun-relative frame translated by the centre, so the followed body's trail is its path around the Sun (not around itself).
- Controls: "Center" is a segmented pair "Sun" / "Selected" (each `aria-pressed`), and "Trails" is one button with `aria-pressed` and an `aria-hidden` "on"/"off" word, so the accessible name stays "Trails" while the visible state is text plus a check mark plus fill.
- Allocation: the trail and follow path allocates nothing per draw (indexed loops, no subarray views, preallocated typed arrays, uniform objects reused, colors copied). `annotate` in labels.ts and the React render still allocate small objects per draw (pre-existing, see Limits).

## Commands (real results, in the worktree)
- `npx tsc -p tsconfig.json`: exit 0, no output.
- `npx biome check apps/web/src/scene`: "Checked 6 files ... No fixes applied.", no errors or warnings (only the pre-existing biome.json `recommended` deprecation notice).
- Throwaway harness (scratchpad, not committed): Vite 8 + playwright-core, channel "chrome" headless (SwiftShader), Viewport under `<StrictMode>`, a sequence of snapshots of circular Kepler-period orbits with the Sun wobbling about the origin, pushed with `flushSync` one snapshot per render. Checked by eye: no trails at t = 0; trails after 200 days at 0.1 day steps (2000 snapshots in about 7.5 s including SwiftShader renders); 800 days with guides off (fading ribbons, Mercury wraps); follow Earth and Mercury (body at plate centre, scale unchanged, circles stay on the Sun); follow with the Sun selected (legend fallback); true scale; trails off and on; reset to t = 0 (trails cleared); Nova added (all trails cleared) and 100 days later (Nova has a trail); NaN Venus (no Venus trail, legend error, one warning); 340 x 560 plate (groups wrap, legend wraps); keyboard Tab to "Selected" + Space under reduced motion (focus ring visible, `aria-pressed` true). Legend text and `aria-pressed` values were read from the DOM and match. No page errors. The only console error is a 404 for the harness favicon.

## Smoke steps
1. Run the app, press Play. Within a few simulated days, fading trails appear behind each planet and the legend shows "Sampled simulated history (this run)".
2. Press "Trails": the trails and legend line disappear, the button shows "Trails off" without the check. Press again: the full history is back.
3. Select Earth, press "Selected": Earth stays at the centre while playing, scale does not change, the legend says "Centered on Earth; scale unchanged". Press "Sun" or the reset camera button to return.
4. Restart the run or add/remove Nova: all trails clear.

## Limits
- Zero allocation is claimed for the trail and follow code by inspection, not measured with a heap profiler. `annotate` (label boxes, sort copy, `measureText`) and the React render still allocate small objects per draw.
- Sampling is time-gated on the snapshots that arrive: if the worker sends snapshots further apart than 0.5 day, trails get that coarser spacing (straight segments), and 720 points then cover more time.
- At very sharp turns the ribbon uses the tangent between neighbours, so it narrows slightly; invisible on the tested orbits.
- With circular test orbits the trails lie on top of the reference circles; distinction there relies on width and fade. Eccentric or perturbed orbits were not tested visually.
- Not checked: a live worker snapshot stream, a real GPU (SwiftShader only), 200% text, a screen reader, real touch.
