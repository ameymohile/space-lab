# TASK-0028 Renderer follow-ups
Done (awaiting review). Owner: Claude "render6". Branch task/0028-render-polish, worktree .tools/0028-render-polish, base 72efd97.
**Allowed:** apps/web/src/scene/**, this file.
## Acceptance
- [x] HCI F8: tilt controls use unambiguous visible text ("Tilt −" / "Tilt +", or "Flatter" / "Steeper") and the label reads as the state ("View tilt 50°").
- [x] In a fully generated system (every body has generated = true), drop the per-body diamonds and "(generated)" suffixes, and show one legend line, "All bodies generated (builder)". Keep the per-body marking when generated and catalog bodies are mixed.
- [x] Circumbinary planets: when a body's Hill-host is a star that is itself in a bound pair of comparable mass (mass ratio > 0.1, the planet's orbit > 3× the binary separation), centre its reference circle on the pair's barycenter. Document the rule.
- [x] Black hole in true scale: disc radius = the shadow radius (≈ 2.6 R_s; cite it, e.g. Bardeen 1973 / the EHT papers) using radiusM as R_s, with the legend still stating that this is an illustration.
- [x] The placement panel shouldn't cover the selected body: auto-flip it to the opposite corner when the cursor or selection is under it, and collapse it to a compact bar on plates narrower than 560 px.
- [x] Prefer consuming Body.derived.host (worker-v1.3, landing in parallel; the field may be absent) over the view-side Hill rule when present.
- [x] tsc, biome and npm run check -- --require-browser pass. Do a visual harness check.

## Result
- **Tilt (HCI F8).** The camera group now reads "Tilt −", "View tilt 50°", "Tilt +" as visible text. The button names equal that text, and tooltips say "10° toward top-down" / "toward edge-on". The state tooltip reads "0° is top-down; 70° is nearly edge-on". The glyph buttons and the "Decrease/Increase tilt" names are gone.
- **Fully generated systems.** `allGenerated(bodies)` (plate.ts) is true when there is at least one body and every body is `generated`. In that case the plate drops the diamonds, the "(generated)" label suffixes and the dashed reference circles, and the legend shows one line, "All bodies generated (builder)". A mix of catalog and generated bodies keeps the per-body marking and the old legend line. The generated planet surface pattern (art) is unchanged.
- **Circumbinary rule** (scale.ts `guideCentresOf`, a view convention). Take a body's host star H (see derived host below). H's partner is the nearest other star or black hole with a mass ratio (lighter / heavier) above 0.1 (`BINARY_MASS_RATIO`) whose two-body energy with H is negative: |v_H − v_T|² / 2 < G (m_H + m_T) / d. If H has a partner and the body's orbit (orbitM, else its current distance from H) is more than 3 × the pair's separation (`CIRCUMBINARY_SEPARATIONS`), its reference circle is centred on the pair's barycentre. Otherwise it is centred on H. Fit all and Fit inner use the same centres.
- **Black hole in true scale.** The disc radius is `SHADOW_RS` × radiusM, with SHADOW_RS = 3√3 / 2 ≈ 2.598. That is the photon-capture (shadow) radius of a non-rotating hole, b_c = 3√3 GM/c², from Bardeen 1973 and EHT Collaboration 2019 Paper I (ApJL 875 L1). Spin is ignored. radiusM is read as R_s. In true scale the legend reads "Black hole: illustration; disc at the shadow radius, 2.6 R_s (Bardeen 1973); lensing not simulated". Enhanced mode is unchanged.
- **Placement panel.**
  - After each draw, the panel checks the placement cursor (projected with `toScreen`) and the selected body's marker (new `plate.where(index)`) against its own rectangle, with a 24 px clearance. If either point is under the panel at its current position, and neither would be under it at the other position, it flips. The flip check never oscillates.
  - Wide plates flip between the top-right and top-left corners. The legend moves to the right while the panel is on the left.
  - On plates narrower than 560 px the panel becomes a compact bar: heading, a one-line orbit summary with the Circular badge, Place here, Cancel, and a Details toggle (aria-expanded) that shows the help and the full readout. The keyboard cursor widget stays in the bar. The bar sits above the dock, or flips to the top.
  - All rectangles are in canvas coordinates, so the check also works when the legend is a band above the canvas (styles.css F6). The panel's top follows the canvas top (`--canvas-top`).
- **Derived host.** `hostsOf` uses worker-v1.3 `Body.derived.host` when it is present: an integer in range that is not the body itself. It is read structurally, because model.ts does not have the field yet. A host that is a planet or moon is followed up the chain (at most 4 hops) to a star or black hole, because reference circles are drawn about host stars. A missing, null or invalid value falls back to the Hill heuristic.
- **Found and fixed: dock hidden under narrow layouts.** With the F6 container rule, the canvas wrapper (flex `order: 2`) paints over the absolutely positioned dock and panel, which have order 0. In the harness at 480 px the dock buttons could not be clicked. `.plate-dock`, `.plate-place` and `.plate-notice` now have `z-index: 1`. I did not reproduce this in the full app; I only reproduced it in the harness with the F6 CSS copied in.

## Commands (real results, in the worktree)
- `npx tsc -p tsconfig.json`: exit 0. `npx biome check apps/web/src/scene`: 11 files, no errors.
- `npm run check -- --require-browser`: 13 passed, 0 failed, 0 skipped (e2e smoke in Chrome, 28 s).
- Harness: scratchpad `harness-polish`, copied from harness-placement, port 5261, not committed, server stopped. Chrome headless with SwiftShader. The F6 container CSS is copied in, and the frame width is set from `?w=`.
  - Tilt: the label reads "View tilt 50°"; Tilt + gives 60°; Tilt − twice gives 40°.
  - Mixed: preset-1-like plus a generated "Nova": the diamond, the suffix and the "Generated body, dashed circle" line are kept. All generated (builder wide binary): no diamonds or suffixes, and the legend line reads "All bodies generated (builder)".
  - Circumbinary: a 1 M☉ + 0.8 M☉ circular binary 0.4 au apart, a planet and its moon at 2 au, and an S-type planet at 0.03 au around star 2. Hosts are [−1, 0, 0, 1, 0]. The P-type planet and its moon are centred on (0, 0) au, which is the barycentre (star 1 is at (−0.170, −0.053)). The S-type planet is centred on star 2. With `derived.host` = [null, 0, 1, 1, 2], hosts become [−1, 0, 1, 1, 1]: the moon's planet host is followed to star 2, and the centres are the same.
  - Black hole (10 M☉, R_s 29.5 km) in true scale zoomed to 0.001 au: a locator dot and the shadow legend line. The shadow is 77 km, sub-pixel at the closest zoom, so I did not measure the disc size in pixels.
  - Placement at 1000 px: the panel starts flipped to top-left because the initial cursor is under the top-right corner, and the legend moves right. Approaching the panel's edge flips it back.
  - At 700 px a selection at the plate centre lies under both positions, so the panel correctly does not flip.
  - At 480 px: the compact bar shows "✓ Circular circle, e 0.000, …", the help is hidden and Details expands the readout. The bar flips between top (y 129–250, below the legend band) and above the dock (y 301–422) as the cursor approaches. Keyboard placement works in compact mode.
  - Console: only the harness favicon 404 and two three.js `texImage3D` FLIP_Y warnings. Both warnings also appear on the base commit.

## Limits and open issues
- When the plate is narrow (about 700 px or less), a point near the middle can lie under both panel positions. In that case the panel stays where it is and covers it. Only the compact bar (< 560 px) avoids this.
- The pointer over the panel does not reach the plate, so a mouse flip happens only as the pointer approaches the panel (24 px clearance). Keyboard and selection flips work anywhere.
- The circumbinary partner is the nearest bound comparable-mass primary. Hierarchical triples are not handled specially. The rule uses current velocities, so a pair with zero velocities counts as bound.
- `derived.host` = null is treated as "unknown" (Hill fallback), not as "no host". Change this if the contract means "free".
- Generated planets keep the banded "generated" surface art in all-generated systems.
- I checked this with SwiftShader only. I did not test a real GPU, a screen reader or touch.
