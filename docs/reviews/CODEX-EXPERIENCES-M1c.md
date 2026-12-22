# TASK-0055 review: experience pages and catalogue honesty (M1c)
**Status (TASK-0065, 2026-12-22):** H1, M1 and L1–L5 fixed on branch task/0065-experience-fixes. The ADR-0003 gap is closed by the new `relativity-units` gate. See docs/tasks/TASK-0065-experience-fixes.md for the evidence.

Reviewer: Claude "codex-exp", standing in for Codex (usage limit). Base 77601b9, branch review/0055-codex-exp. Read-only for product code.
Scope: apps/web/src/relativity/**, stellar/**, stars/** with public/data/nearby-stars.json, education/**, plus galaxy/** and wormhole/** (they landed after the task was written). Also checked ADR-0003 compliance.
Method: read the code and the docs (ADR-0003, docs/models/*, DATA_SOURCES.md). Ran float32 emulation and lab.wasm scratch scripts. Took Playwright screenshots with Chrome and SwiftShader, which uses IEEE float32, under a vite dev server. Used three web-fetch passes: the Gaia TAP archive, Wikipedia "List of nearest stars" oldid 1389954839, and six education sources. Scratch files are in /private/tmp/claude-501/s/519490341426/scratchpad/rev-exp/ (f32.mjs, ms.mjs, mw.mjs, shots.mjs, wh-*.png, bh-*.png).

## Gates (run 2026-12-22 in this worktree, against apps/web/public/lab.wasm)
| Gate | Result |
|---|---|
| relativity-unit | 9/9 pass |
| stellar-unit | 9/9 pass |
| stars-unit | 8/8 pass |
| wormhole-unit | 9/9 pass |
| galaxy-unit | 5/5 pass (real lab.wasm, not SKIPPED) |
| education-unit | 7/7 pass |

## Findings

### High
**H1. At large observer distances the wormhole view collapses to one flat colour.**
- Code: `apps/web/src/wormhole/lensRenderer.ts:110` computes `float theta = acos(clamp(-d.z, -1.0, 1.0));` in float32.
- Cause: near θ = 0, float32 `-d.z` rounds to 1, so acos can only return 0, then about 4.9e-4 rad, then 6.9e-4 rad.
- Why it bites: the page lets the observer go out to l = 1e4 b₀ (`WormholePage.tsx:129-130`). The half field of view is 2.5 × asin(b₀/r) (`lensing.ts:21`), which is 2.5e-4 rad at the far end. That whole field is smaller than the first non-zero θ step.
- Screenshots:
  - wh-10000.png is a single uniform beacon-gold canvas.
  - wh-1000.png shows a posterized throat, about 7-pixel concentric steps, and the beacon drawn far too large.
  - wh-100.png is already slightly stepped.
  - wh-3.png is correct.
- Arithmetic: the θ step at θ ≈ b₀/l is about 6e-8·l rad, against a pixel of about 5/(630·l). Banding starts near l ≈ 360 b₀, roughly the top 40% of the log slider.
- Impact: the physics-tagged image is wrong over a large part of the allowed range, and no label says so.
- Fix: compute θ without acos near 0, for example `theta = atan(length(d.xy), -d.z)`, or straight from `length(vNdc * vec2(uAspect, 1.0)) * uTanHalf`. Add an e2e pixel check at the maximum distance.

### Medium
**M1. "Within a few million years" contradicts the lifetime the same page computes.**
- Text: `apps/web/src/stellar/stages.ts:65` (end code 3) says "Hydrogen runs out in the core within a few million years".
- Code 3 covers masses above 10 and below 15 M☉ (ASTRO_MODELS.md, "End states").
- The engine's own t_MS at Z = 0.02 (`astro_ms`, field 4, read from lab.wasm) is 20.5 Myr at 11 M☉, 17.7 Myr at 12 M☉, 15.6 Myr at 13 M☉ and 24.3 Myr at 10 M☉. The page prints this lifetime as a computed fact just above the descriptive stage list.
- The cited OpenStax §23.2 gives no figure for this mass range ("millions of years" only).
- Fix: change the sentence to "within about ten to twenty million years", or say "within tens of millions of years" with no number, or interpolate the computed t_MS into the sentence.

### Low
**L1. The same float32 acos problem affects the black-hole lensing view near the shadow.**
- Code: `apps/web/src/relativity/lensRenderer.ts:96`, the same acos line as H1.
- At D = 1e4 r_s the true shadow radius is 2.60e-4 rad. In float32 emulation the drawn edge falls at 4.23e-4 rad, 1.63× too large. Only 0, 4.88e-4 and 6.9e-4 rad exist below three shadow radii, so the photon-ring region vanishes (bh-10000.png).
- It is only a few pixels, because the field is set by the Einstein ring, but the readout and the image disagree.
- Fix: same as H1.

**L2. The documented float32 accuracy of GLSL_SR is too optimistic.**
- Claim: `apps/web/src/relativity/mirror.ts:42-43` and RELATIVITY.md:87 say γ is "good to ~1e-7 relative only while 1 − |β| ≳ 1e-3".
- Measured, with β rounded to f32 as the uniform is (f32.mjs):

| β | relative error in γ |
|---|---|
| 0.99 | 4.5e-7 |
| 0.998 | 6.5e-6 |
| 0.999 | 6.4e-6 |

- The error is dominated by rounding β itself (δγ/γ ≈ δβ/(2(1−β))).
- This has no visual consequence and the gate correctly checks only the TS twins. The documented bound is simply wrong.
- Fix: say "~1e-5 at β = 0.999, ~5e-7 at β = 0.99".

**L3. The shadow uses b = D sin θ, not the exact static-observer relation.**
- Code: `apps/web/src/relativity/units.ts:133` and `lensRenderer.ts:97`.
- The exact relation for a static observer in Schwarzschild is b = D sin θ / √(1 − r_s/D).
- At the minimum D = 10 r_s the "Shadow angular diameter" readout is 5.4% too large (15.06° vs 14.27° radius).
- It is labelled "Thin-lens approximation, distant observer" and "only qualitative near 10 r_s", so this is honest. The exact shadow (Synge) is closed form, though, and would remove one approximation from a readout.
- Fix: optional. Use sin θ_sh = (b_c/D)√(1 − r_s/D) for the readout, or keep the label as it is.

**L4. "Every known star system within 5 parsecs" is not supported.**
- Text: `apps/web/src/education/nearby.ts:18`.
- The catalogue is the rows of one Wikipedia index cut at 5 pc. No completeness check is documented (CATALOGS.md "Limits", DATA_SOURCES.md).
- Fix: say "the star systems within 5 parsecs listed in the index (Wikipedia, 'List of nearest stars')".

**L5. The Sgr A* distance is not in the cited source.**
- Text: `apps/web/src/education/relativity.ts:126` says "at a distance of about 8.28 kpc".
- The only source is the arXiv:2112.07478 abstract, which gives the mass ("4.30 x 10^6 M_sun … ±0.25%", confirmed) but no R0. The value may be right in the full paper, but it was not read.
- Fix: drop the distance, or cite the place in the paper where it was read.

## Verified, no finding
**Nearby-star rows. 15 rows were checked independently, and the "verified" flags are honest.**
- Gaia DR3 TAP (HTTP 200): 12 verified rows match the JSON parallax and error to 4 decimals. Their Gaia 2016.0 positions are within the documented 0.06° of the JSON J2000 positions, for example Epsilon Indi A at 0.020°, and Barnard's Star at 0.046° in Dec. The 12 rows: Proxima, Barnard's, Wolf 359, Sirius A, Epsilon Eridani, Epsilon Indi A, SCR 1845−6357 A, DENIS J1048−3956, Wolf 424 A, Van Maanen's, DENIS 0255−4700 and AD Leonis.
- Cone searches (0.1°, ϖ > 100 mas) found no DR3 source at Kruger 60 or Luhman 16. That is consistent with both being marked unverified, and with the "no DR3 solution matched" note for Kruger 60. The Procyon cone returned HTTP 503 twice.
- Wikipedia oldid 1389954839: spectral type, magnitude, mass and parallax match the JSON for all 18 requested objects. This includes Alpha Centauri A, printed "0.01#" with no sign (`vMag: null` is a conservative but honest choice), the Gliese 65 GRAVITY parallax 371.92 ± 0.42, Kruger 60 249.5 ± 0.1, and Luhman 16 500.993 ± 0.050.
- SCR 1845 A and DENIS J1048 both have V = 17.39. The index prints both values that way, and their Gaia G magnitudes are also equal (14.005 and 14.006), so this is not a transcription error.
- Epsilon Eridani uses Gaia (310.58 mas) rather than the index's 311.37. This is disclosed in DATA_SOURCES.md.

**Catalogue geometry and colour.**
- `positionOf` is correct.
- The ICRS→three map (x, z, −y) has determinant +1.
- The class temperatures are the midpoints of OpenStax Table 17.2, re-read: O >30 000, B 10 000–30 000, A 7500–10 000, F 6000–7500, G 5200–6000, K 3700–5200, M 2400–3700.
- The proper-motion caveat (Barnard's Star 0.075° over 2000→2026) checks out.

**Relativity.**
- The GLSL_SR expressions are identical to the TS twins and the Rust code.
- The near-light shader is correct:
  - inverse aberration via aberrationCos(−β, cos θ′);
  - D = doppler(β, cos θ′);
  - D² flux at a fixed screen-frame point size, with the rest-frame Gaussian width scaled by D as dθ_rest = D dθ_obs requires;
  - colour from the blackbody at D·T.
- The readouts (side-on arccos β, D·5772 K) are correct.
- Lens shader:
  - Weak-field branch 2/(q·b_c) = 2 r_s/b.
  - The bend θ − α is in the correct sense.
  - The Einstein ring condition θ = α(Dθ) is right for a source at infinity.
  - The field of view (≤ 60°, finite aspect) never reaches θ > 90°, so no false antipodal shadow appears.
- Clocks and tides formulas and the education numbers are correct: 58% at 1.5 r_s, r_s(Sgr A*) = 0.0849 au, and 0.0219 s/yr.
- NASA's "roughly twice as big" shadow sentence was confirmed.

**Wormhole physics (apart from H1).**
- b = r sin θ is exact in the ultrastatic Ellis metric.
- The other side's ψ = sweep − θ follows from φ_out = θ for a distant observer.
- The lateral tide γ²v²b₀²L/r⁴ agrees with Morris–Thorne's (γ²v²/2r²)(b′ − b/r) for b = b₀²/r.
- Every entry carries the "hypothetical" class and the NOT_REAL sentence.

**Galaxy encounters.**
- The model label is shown.
- Kepler timing formulas are correct for e < 1, e = 1 and e > 1.
- The "time from today" arithmetic is t − t_peri + t_today.
- The MW–M31 preset gives 3.99 Gyr to first pericentre from 766.5 kpc, with a radial speed of 115 km/s and a tangential speed of 24 km/s (mw.mjs). This is plausible, and it is labelled schematic.
- The education numbers match arXiv:1205.6865: 3.87 (+0.42/−0.32) Gyr, 5.86 (+1.61/−0.72) Gyr, and p = 41% for a pericentre under 25 kpc. They also match the NASA 2012 page: 2.5 Mly, 250,000 mph, 4 Gyr.

**ADR-0003.**
- Lensing angles come from engine tables.
- The closed forms in GLSL are the gate-checked SR mirrors plus the weak-field tails, and wormhole-unit checks the TS weak-field tail.
- Art and physics are labelled separately on each canvas.
- One gap: `relativity/units.ts` alphaAt, einsteinRadiusRad and shadowRadiusRad have no unit gate. Only the e2e test checks the ring at 1e4 r_s. This is minor and was not raised as a finding.
