# TASK-0042 "Black hole up close" and "Near light speed" experience (M4b UI)
Done, awaiting orchestrator review. Owner: Claude "bhlab". Branch task/0042-bh-lab, worktree .tools/0042-bh-lab, base 069e1fa.
**Allowed:** apps/web/src/relativity/** except engine.ts, worker.ts and mirror.ts (TASK-0041 writes those; until they land, code against docs/contracts/relativity-ui-v1.md with a local stub that you delete before finishing, or merge task/0041-rel-adapter when it is ready), apps/web/src/main.tsx (hash routing: `#/relativity` renders the new page, everything else renders App), apps/web/src/education/** (new entries only), tests/e2e/relativity.mjs (new) plus one call line in smoke.mjs, this file. Not App.tsx, ui/ or styles.css: put a "Relativity lab" link in your own page header, and give the orchestrator a one-line App patch for the link back.
## Design (orchestrator decisions; brief: "Black hole up close: gravitational lensing, time dilation, tidal stretching"; ADR-0003)
- One page with three sections (a tablist or a stacked layout; your call, justify it with HCI reasoning), all keyboard-first with text alternatives:
  1. Lensing: a Three.js full-screen-quad shader. A procedural starfield (labelled "Art: procedural background") is lensed by a Schwarzschild black hole using the deflection table texture. It shows the shadow at b_c and the Einstein ring. Controls: mass (M☉, 1 to 1e10, log) and observer distance in r_s, plus a text readout of r_s, the photon sphere, the ISCO and the shadow angular size. It is labelled "Schwarzschild, non-rotating; observer and sources far away; no accretion disk". Use thin-lens geometry for a distant observer and state the approximation.
  2. Clocks: a radius slider in r_s from 1.01 to 100. It shows the static clock rate, the circular-orbit clock rate (or "no circular orbit inside the photon sphere") and the redshift. One accessible chart (SVG, with a table alternative) shows the rate against r.
  3. Tides: body length (default 2 m human) and mass. It shows the tidal stretch at r and the spaghettification radius versus the horizon, comparing a 10 M☉ black hole with Sgr A* (4.3e6 M☉, cite GRAVITY 2019 or a NASA page) with words such as "you would be stretched apart outside the horizon" and "you would cross the horizon intact (tides only)".
  4. Optional if time allows: "Near light speed", a starfield with aberration, Doppler colour and beaming via the GLSL_SR mirrors, with a β slider.
- Every number carries its model label. No animation when prefers-reduced-motion is set. WCAG 2.2 AA.
## Acceptance
- [x] The page works at #/relativity. e2e covers the sliders and readouts against values computed independently in the test (e.g. Sun-mass r_s = 2953 m; static rate at 1.5 r_s = 0.57735; ISCO 3 r_s). Axe is clean, with no console errors.
- [x] `node scripts/check.mjs --require-browser` passes.

## Result (bhlab, 2026-12-22)
Merged task/0041-rel-adapter at 7f4d4e5 (fast-forward). My temporary stub engine.ts was deleted before the merge, so the page uses only TASK-0041's engine.ts, worker.ts and mirror.ts. All four sections are built, including the optional "Near light speed".

### Layout decision: one stacked page, not a tablist
The primary object is one Schwarzschild black hole, seen three ways. I compared three structures:
- (a) A tablist, one section visible at a time.
- (b) Stacked sections with a sticky "On this page" link bar.
- (c) A single "descent" radius slider that drives everything.

(c) lost because lensing depends on observer distance while clocks and tides depend on radius. One slider would hide that difference and mix two quantities (a mapping error, in Norman's terms). (a) lost on these grounds:
- Visibility and recognition over recall (Nielsen 1 and 6). The tides comparison and the clock table should be visible together with the lensing readouts, not remembered across hidden panels.
- Browser find, screen-reader heading and landmark navigation, and printing all work only on content that is in the DOM. Hidden tab panels defeat them.
- WCAG 2.2 reflow (1.4.10) and 200% text fall out naturally from a single scroll flow. The design system already prescribes one scroll flow at narrow widths.
- The ARIA tabs pattern adds a roving-focus model for learners to discover. Native links and headings need nothing new.

Each section is self-contained, with its own mass control, so no setting changes values off screen. The clocks section says its rates depend only on r/r_s. The link bar uses `#/relativity/<section>` (so it never leaves the route), moves focus to the section heading, and is offset with scroll-margin so it never covers a focused element (2.4.11). The views are drawn only when an input changes and there is no animation loop, so prefers-reduced-motion is met by construction.

### What is where (apps/web/src/relativity/)
- RelativityPage.tsx: shell, engine lifecycle (loading, error and Try again), and the link bars.
- Lensing.tsx and lensRenderer.ts: the full-screen-quad shader.
  - It uploads ln α from the engine's 512-sample table as an R32F texture and interpolates it linearly in u = ln(b/b_c − 1). The TASK-0041 measured error is 4.1e-5 relative.
  - It uses the weak-field 2r_s/b beyond b/b_c = 1e4.
  - b/b_c < 1 + 1e-6, including b_c itself where α is NaN, is drawn as captured.
  - Thin-lens geometry: b = D sin θ, and the total deflection is applied once. The approximation is stated on the page.
  - Readouts: shadow angular diameter 2 asin(b_c/D), and the Einstein ring radius from bisection on α(b) = θ using the same table.
  - The source disc behind the black hole (art, toggleable) makes the Einstein ring visible.
- Clocks.tsx: radius control (1.01 to 100, log) and readouts. The SVG chart has static, stable-orbit and unstable-orbit curves, distinguished by dash pattern and marker shape as well as colour. A table alternative sits in a disclosure.
- Tides.tsx: mass (with 10 M☉ and Sgr A* presets), radius, body length (2 m) and tolerable stretch (10 g, labelled an assumption). It shows the verdict, the stretch at the horizon, and a 10 M☉ vs Sgr A* table.
- NearLight.tsx and speedRenderer.ts: β from 0 to 0.999, capped because GLSL_SR is f32 and the cap is stated in the UI.
  - Shader: screen θ′ → rest frame via aberrationCos(−β, cos θ′), D = doppler(β, cos θ′), blackbody colour at D·T (scene/blackbody.ts lookup), point flux × D².
  - Readouts use the gate-checked TS mirrors. This section does not need the engine.
- parts.tsx: log or linear slider plus exact-value field. Invalid drafts are kept with a correction and the value is unchanged. Also the readouts with model tags and the folded Learn panels.
- units.ts: GM☉ (DE440, same binary64 as lab.rs), c, the Sgr A* mass, formatting and the table helpers. No relativity formulas: r_s, rates and tides all come from the engine.
- education/relativity.ts: gravitational-lensing, gravitational-time-dilation, spaghettification, sgr-a-star and relativistic-aberration, registered in index.ts.

### Sgr A* mass
4.30 × 10⁶ M☉ is from GRAVITY Collaboration 2022, A&A, arXiv:2112.07478, DOI 10.1051/0004-6361/202142465. Verbatim from the abstract: "M = 4.30 x 10^6 M_sun with a precision of about +-0.25%". The web-fetch agent read https://arxiv.org/abs/2112.07478 on 2026-12-22. GRAVITY 2019 (A&A 625, L10, arXiv:1904.05721 v1 Table 1) gives 4.154 ± 0.014 × 10⁶ M☉ with R0 = 8178 pc, so it does not support the brief's 4.3e6. The 2022 paper does, and the page and the sgr-a-star entry say so. The other new sources (Wikipedia Spaghettification and Einstein ring, NASA "Black Hole Anatomy") were read the same day. The Wikipedia SR and GR pages are those verified in RELATIVITY.md.

### Evidence
- `node scripts/check.mjs --require-browser`: 15 passed, 0 failed, 0 skipped (2026-12-22).
- tests/e2e/relativity.mjs has 14 steps, called from smoke.mjs. It checks against values computed in the test:
  - Sun r_s ≈ 2953 m, photon sphere 1.5 r_s, ISCO 3 r_s, b_c/r_s = 2.598.
  - Shadow diameter at 100 r_s; Einstein ring at 1e4 r_s within 2% of √(2r_s/D).
  - Mass slider End/Home by keyboard, 1e10 M☉ r_s in au.
  - Centre pixel black and lit pixels present.
  - Static rate 0.57735 and "no circular orbit" at 1.5 r_s; 0.70711 and √(2/3) at 3 r_s; "unstable" at 2 r_s.
  - An invalid draft keeps the value; one slider arrow step.
  - Chart image and an 11-row table.
  - Tides 10 M☉: spaghettification radius and stretch at 10 r_s. Both verdicts. Sgr A* r_s.
  - Near light speed at β = 0.6: γ = 1.25, D = 2 and 0.5, 53.13°. β = 0.9995 is rejected. At 0.9 the view ahead is brighter than behind.
  - In-page link focus, axe (0 violations of any impact, with disclosures open), App → relativity → App, no console errors.

### Open
- The App needs a link to `#/relativity`; I did not touch App.tsx. One-line patch in apps/web/src/App.tsx, inside `<header className="masthead">` right after `</h1>`: `<a href="#/relativity" style={{ marginLeft: "auto", color: "var(--text)", fontSize: "0.875rem" }}>Relativity lab</a>` (self-contained; moving the style into styles.css is optional).
- main.tsx keeps App mounted but hidden while #/relativity is open, so a sandbox run and its unsaved edits survive the visit. A playing run keeps running in the background. The orchestrator may want App to pause when hidden.
- The lensing image is qualitative near D = 10 r_s, where thin-lens geometry is crude. The page says so. A full ray trace from a finite observer would need a new export.
