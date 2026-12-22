# TASK-0022 Stars, black holes and builder body kinds in the plate
Done, awaiting review. Owner: Claude "render4". Branch task/0022-stars, worktree .tools/0022-stars, base 4904dd7.
**Allowed:** apps/web/src/scene/**, this file. Consume the optional Body fields kind, teffK and luminosityW (model.ts). Fall back to the current behaviour when they're absent (index 0 = star).
## Acceptance
- [x] Any number of stars (binaries): each body with kind "star" gets a star look whose colour comes from T_eff via a blackbody → sRGB approximation (cite the method, e.g. CIE colour matching or a published fit; label it "approximate perceived colour"). The corona scales with the marker. Planet shading takes light from the nearest or brightest star(s) (sum of directions weighted by L/d²; this is art, document it).
- [x] kind "blackHole": a dark disc with a thin photon-ring-like rim, explicitly labelled in the legend "Illustration, lensing not simulated". No accretion disc unless labelled illustrative.
- [x] Moons and small bodies get smaller default enhanced markers, plus a distinct label weight.
- [x] Reference circles are drawn around each body's **host star** (the nearest star by gravitational dominance; compute it view-side from the snapshot, Hill-sphere style as TASK-0019 does), not always bodies[0]. Fit all considers every star.
- [x] tsc and biome pass. Check visually with the harness (TASK-0019's harness at /private/tmp/claude-501/s/519490341426/scratchpad/harness-multiscale/): a binary, a red dwarf, a B star, a black hole, and preset 1 unchanged.

## Changes
- scene/blackbody.ts (new): `blackbodyRgb(T_eff)`, the approximate perceived colour. This is a numerical approximation, not a measurement. It integrates Planck B(λ, T) against the CIE 1931 2° colour-matching functions from 380 to 780 nm (5 nm midpoint sum). The functions come from the multi-lobe piecewise Gaussian fit of Wyman, Sloan & Shirley, "Simple Analytic Approximations to the CIE XYZ Color Matching Functions", JCGT 2(2), 2013. The coefficients were checked against Table 1 / Listing 1 of the paper PDF (jcgt.org/published/0002/02/01). XYZ then goes to linear sRGB with the IEC 61966-2-1 D65 matrix. Negative channels are clipped, the result is scaled so the brightest channel is 1 (chromaticity only), then sRGB-encoded. T is clamped to 1000–40000 K. Results: 3000 K (255,185,110), 5772 K (255,241,234), 6500 K (255,249,254), 10000 K (205,217,255), 20000 K (171,194,255). These are within a few units of Mitchell Charity's published D65 blackbody table (e.g. 10000 K #cad7ff).
- scale.ts:
  - `kindOf`: the v1.3 kind; without it, index 0 is the star and the rest are planets.
  - `primariesOf`: the stars and black holes.
  - `originOf`: the frame origin, the heaviest star (index 0 without kinds).
  - `hostsOf`, Hill-sphere style: each non-origin star owns r_H = d(s, origin)·(m_s / 3 M_origin)^(1/3). A body's host is the star with the smallest such sphere that contains it, otherwise the origin. A star only hosts bodies no heavier than itself. This is a view heuristic; wasm-v1.3 `lab_derived` field 0 stays authoritative.
  - fitAll and fitInner measure from the origin. They include every star and each body's circle about its host (host distance + orbitM).
  - hill, neighboursOf and fitSelected use the host star. Fit selected on a non-origin star frames the bodies it hosts.
- plate.ts:
  - Everything is relative to the origin, not bodies[0].
  - Each model has its own halo instead of the single glow. Every star gets a corona tinted by its colour, scaled with the marker. Black holes get a ring.
  - Reference circles are centred on each body's host star. Companion stars get a circle and a trail.
  - Planet lighting is the sum of unit directions to each star, weighted by L/d² (ART). L comes from luminosityW, or M^3.5 when it is missing. Black holes give no light. When nothing shines, the host star is used.
  - Default marker sizes by kind: star 32 px, black hole 14, planet 11, moon 5, small 4. When a star has a kind, its size is multiplied by (R/R☉)^¼, clamped to 0.6–1.5. Named catalog sizes still win.
  - The reference circle is dashed whenever `generated` is set, stars included.
- art.ts:
  - `Look` gains "blackHole"; `lookOf(kind, generated)`.
  - Star shader: TINTED (blackbody pigment, art granulation and limb darkening) when T_eff is present. Otherwise the original STAR plasma, unchanged.
  - HOLE: a near-black disc.
  - `corona(tint?)`.
  - `blackHoleRing()`: a thin bright photon-ring-like rim at the disc edge with a faint halo. No accretion disc.
  - `trailTint` accepts the star colour.
- labels.ts: `Marker.minor` is set for kind moon or small. These labels use weight 400 and a font 2 px smaller (planets 500, selection 650).
- trails.ts: `History.sample(snapshot, origin)`. History is relative to the origin and is cleared when the origin changes.
- Viewport.tsx:
  - The Centre button and the follow fallback use the origin's name ("Sun" for presets). Follow and Fit selected compare against the origin, not index > 0.
  - New legend line when a star has teffK: "Star colours: approximate perceived colour from T_eff (blackbody, CIE 1931); glow is art".
  - New legend line when a black hole is present: "Black hole: illustration, lensing not simulated".
  - With more than one star, the circle line reads "around each host star".
  - scene.css: `.legend-star` and `.legend-hole` swatches.

## Commands (real results, in the worktree)
- `npx tsc -p tsconfig.json`: exit 0, no output.
- `npx biome check apps/web/src/scene`: 8 files, no fixes, no errors.
- Harness: scratchpad harness-stars, copied from harness-multiscale and not committed. Chrome headless with SwiftShader, Viewport under StrictMode, port 5222. The scenarios are fake snapshots with kinds, and their orbits are Kepler circles, not dynamics.
  - Preset 0 default, preset 1 default and preset 1 Fit inner (no kinds) are **pixel-identical** to the TASK-0019 screenshots: 0 of 540 000 pixels differ in a canvas comparison.
  - Wide binary: 5772 K and 4400 K stars 12 au apart, planets around each, a moon and an asteroid. Circles centre on each host, Fit all holds both stars, the stars are white and pale orange, and Fit selected on Star 2 frames its planet.
  - Red dwarf (3100 K, 0.22 R☉): an orange star, smaller than the Sun-like one.
  - B star (22 000 K, 3.8 R☉): blue-white and larger.
  - Black hole (10 M☉) with an F star (6500 K) at 1 au that has a hot Jupiter, plus a planet at 4 au. The black hole is a dark disc with a thin bright rim and its legend line shows. The hot Jupiter's circle is centred on the F star (its Hill host), and its trail loops around it.
  - Preset 1 with kinds and T_eff filled: the Sun turns near-white (5772 K), the Moon gets the lighter, smaller label, and the rest is as before.
  - The only console error is the harness favicon 404. There are no page errors.

## Limits and open issues
- **orbitM semantics for builder bodies are unspecified** in wasm-v1.3, and model.ts still says "starting distance from Sun". The plate assumes orbitM is the initial distance from the body's host *star*. For a builder moon, the adapter should fill orbitM that way, not as the distance to its planet, or its circle will be wrong. This needs an orchestrator or contract decision.
- Once the worker fills kind and teffK for presets, the Sun changes from the old orange art to its blackbody near-white. That colour is honest, but the change is visible.
- All builder bodies are `generated`, so every one of them, stars included, gets the diamond and the "(generated)" label. Merged labels get long, for example "Star 2 (generated) + Hot Jupiter 1 (generated)". A lighter marking may be better when the whole system is generated (UI decision).
- The host heuristic can disagree with `lab_derived` field 0 (largest acceleration), especially for circumbinary planets. Those get the origin star as host, and their circles are not centred on the barycentre.
- The black-hole disc is drawn at the enhanced marker radius, not at the shadow radius (about 2.6 r_s). In true scale it shows as a locator dot, and the ring and corona are hidden.
- When luminosity is missing, lighting uses an M^3.5 proxy (art). Planet colour is not tinted by the star.
- hostsOf allocates small arrays every draw (16 bodies at most); this was not profiled. Checked with SwiftShader only: no real GPU, screen reader, 200% text or touch.
