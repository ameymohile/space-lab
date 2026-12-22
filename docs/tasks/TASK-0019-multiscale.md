# TASK-0019 Multi-scale plate for the full Solar System preset
Done, awaiting review. Owner: Claude "render3". Branch task/0019-multiscale, worktree .tools/0019-multiscale, base a8921fa.
**Value.** Preset 1 (wasm-v1.2: Sun, Mercury–Neptune, the Moon, Pluto, real vectors) spans 0.0026 au to about 40 au. Inner planets, Neptune and the Earth–Moon pair must all be legible, honestly.
**Allowed:** apps/web/src/scene/**, this file. ViewportProps are frozen. Bodies may be eccentric and inclined: the guides are reference circles of radius orbitM in the reference plane, and Pluto's real inclination will show.
## Acceptance
- [x] Zoom covers about 0.003 au to 50 au: a wider zoom range on a logarithmic ladder with button steps, plus "Fit all", "Fit inner" and "Fit selected" buttons. Linear distance scale stays the default and must be what is shown. If you add a compressed (log-radial) view, it must be an explicit labelled mode ("Distances compressed, not to scale") and must preserve angular position. A scale bar (au / km) that is always correct for the current zoom.
- [x] Decluttering: when bodies are within a few px (the Earth–Moon pair at system zoom), collapse their labels into one "Earth + Moon" label. Picking a collapsed label selects the primary, and the inspector picker still reaches everything. Optional: a small magnified inset around the selected body when its satellites are unresolved, labelled with its magnification.
- [x] Precision: positions are relative to the view center in f64 before Float32 upload (already the pattern). Verify there's no jitter at 40 au with the Moon followed.
- [x] Works for preset 0 unchanged. tsc and biome pass. Check visually with a throwaway harness feeding an 11-body fake snapshot (rough real distances) and report honestly.

## Changes
- apps/web/src/scene/scale.ts (new): the zoom ladder, a 1-2-5 sequence of view radii from 0.001 au to 100 au (16 steps). Also fitAll (the widest initial orbit or current Sun distance), fitInner (bodies that started within 2.5 au), fitSelected and the scale bar (a nice length in au for wide views and in km for close ones, with the other unit alongside). fitSelected uses a Hill-sphere heuristic, r_H = d (m/3M_sun)^(1/3), on current masses. It frames the satellites, or a satellite's primary, at 1.25x the distance. With neither, it frames half the Hill radius. With the Sun selected it falls back to Fit all. The heuristic is view-only and says nothing about the dynamics.
- plate.ts: `Camera` is now `{ tilt, span: number | null, follow }`, where span is the view radius in metres and null means the widest initial orbit, which is the old default exactly. The plate frame stays (position - centre) / extent in f64, then float32. Zoom only changes pixels per plate unit (the camera frustum), so the depth range is unchanged. Reference circles are rebuilt every draw: only the arc that can reach the plate is sampled (256 segments, f64 sums before the float32 store), so chords stay sub-pixel at any zoom and Earth sits on its circle at 0.001 au. Generated-body dashes are now in CSS px, with the phase anchored to the absolute angle. An enhanced marker is never smaller than the true-scale disc and never below 3 px. Beyond a 5 au view radius, enhanced sizes shrink with sqrt(5 au / span), down to 0.3x, so the Sun no longer hides Jupiter at system zoom. They don't change at preset 0's default view.
- labels.ts: `group()` merges markers whose centres are within 6 px, or inside the heaviest member's marker. The heaviest is the primary. A merged label reads "Earth + Moon" for up to 3 names, otherwise "Sun + 5 more". Picking a merged label, or tapping any member's marker, selects the primary. In enhanced mode the globes of merged non-primary members are hidden (the selection is never hidden). True scale draws everything as it is.
- Viewport.tsx: the zoom buttons step the ladder and disable at its ends. New "Fit view" group: Fit all, Fit inner, Fit selected. A scale bar (figure + figcaption, text, not colour only) sits at the right of the dock. New legend line while any on-screen labels are merged. The follow legend no longer says "scale unchanged". Plate size is tracked from the existing ResizeObserver.
- art.ts: surface tints (art) for Jupiter–Neptune, the Moon and Pluto. scene.css: `.plate-scale`.
- No compressed (log-radial) mode and no magnified inset: both were optional and not built.

## Commands (real results, in the worktree)
- `npx tsc -p tsconfig.json`: exit 0, no output.
- `npx biome check apps/web/src/scene`: 7 files checked, no errors.
- Throwaway harness (scratchpad harness-multiscale, not committed): Vite + playwright-core, Chrome headless with SwiftShader, Viewport under StrictMode. It feeds an 11-body fake snapshot (Sun, Mercury–Neptune, Moon, Pluto) on rough real Kepler ellipses (a, e, i; Pluto i = 17 deg, e = 0.25), with the Moon on a 27.3 d, 384 400 km orbit about Earth. Checked by eye in screenshots:
  - preset 0 (4-planet mode) at the default view looks as before;
  - system default: "Sun + 5 more" plus Jupiter–Pluto, scale bar 10 au;
  - Fit inner: "Earth + Moon";
  - Fit selected on Earth (Moon framed, Earth on its reference arc, scale bar 100 000 km);
  - zoom-out steps (200 000 and 500 000 km), with the labels still separate;
  - Fit selected on Neptune and on the Moon;
  - zoom limits: buttons disabled at 0.001 au and 100 au;
  - true scale at 0.001 au;
  - Pluto visibly off its reference circle, from its inclination;
  - a 340 x 560 plate (the dock wraps).
- Picking, read from the DOM: with Mars selected at Fit inner, clicking the "Earth + Moon" label selected Earth (index 3), and clicking on the merged marker also selected Earth.
- Precision: the Earth–Moon pair was moved to 40 au and the Moon followed, with Fit selected (view radius 467 000 km). Over 25 frames 1 h apart, Earth moved 69 px. Its measured screen centroid minus the f64-expected position stayed within 0.54 px of a constant offset. The offset (4.7, -4.0) px is the lit-side bias of the brightness mask. The scatter fits pixel and threshold quantization, and there was no drift or stepping. By construction every uploaded coordinate is relative to the view centre and computed in f64. Object positions go into three's f64 matrices, and only NDC-sized values reach float32.

## Limits
- Visual checks used SwiftShader only. Not checked: a live worker stream with the real preset 1, a real GPU, 200% text, a screen reader, real touch.
- Fit inner can put the outermost inner body (Mars near aphelion) and its label behind the dock. The label placement ignores the dock, as it did before this task.
- Trails stay heliocentric and sampled every 0.5 day. Close to Earth they show up as long straight segments, and the Moon's trail mostly overlaps Earth's.
- Merging is by screen distance, so it changes with zoom and tilt. The "N more" form doesn't list the members; the body list in the inspector reaches every body.
- The reference circle of a satellite (radius = initial heliocentric distance) is drawn like any other, which can be confusing next to its primary's circle.
- A preset switch keeps any explicit zoom (span). Fit all or Reset camera restores it.
