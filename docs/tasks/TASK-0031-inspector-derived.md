# TASK-0031 Inspector: derived values, merges, builder learning, compare period
Done, awaiting review. Owner: Claude "ui6". Branch task/0031-derived-ui, worktree .tools/0031-derived-ui, base e75f6b5.
**Allowed:** apps/web/src/ui/Readout.tsx, ui/Compare.tsx, ui/Learn.tsx, ui/FieldHelp.tsx, a new ui/Merges.tsx, small wiring in App.tsx and useSim.ts, a marked styles.css block, tests/e2e/derived.mjs (new; call it from smoke.mjs), this file. TASK-0030 edits App.tsx in parallel; keep your diffs localized.
## Acceptance
- [x] Readout adds an "Orbit" group from Body.derived: host name, semi-major axis (au/km), eccentricity, period (days/years), each with a help toggle (the new fieldHelp keys) and a classification tag ("Osculating, simulated"). A "Climate" group: equilibrium temperature (K and °C) with its assumptions inline (albedo, f = 1/4, no greenhouse), and habitable-zone status as text ("Inside the conservative habitable zone" etc., never colour-only, with Kopparapu 2014 cited via Learn). Stars: luminosity (L☉), T_eff, spectral class if derivable, and the provenance tag "Observed" / "Zero-age fit". Missing values show "—" with a reason.
- [x] Merges: on the `merged` event, a persistent, dismissible notice listing "X absorbed Y at day N", announced once in the live region; selection moves to the survivor if the absorbed body was selected.
- [x] Learn: add builder topics (stars, archetypes, collisions, close encounters, habitable zone, equilibrium temperature, the Horizons epoch, system masses) to the topic list; the selected body's entry resolves via getTemplateEntry/getStarKindEntry when it has no name entry.
- [x] Compare: add the period column (derived.periodS), sortable.
- [x] npm run check -- --require-browser passes, including derived e2e: preset 1 → Earth shows a ≈ 1.00 au, period ≈ 365 d, T_eq ≈ 255 K, "inside"; the Moon's host is Earth; Venus is "too hot".

## Result (ui6, 2026-12-22)
- Readout: new exported `DerivedFacts` (rendered after Readout in App) with "Orbit" (host with Hill-rule note, a in au/km, e, P in days/years; tagged "Osculating, simulated", with an osculating-vs-mean note), "Climate" (T_eq in K and °C with albedo source, f = 1/4, no greenhouse, all stars at current distances; habitable-zone status as text, judged against the brightest star, Kopparapu et al. 2014 linked) and "Star" (L in L☉ and W, T_eff, spectral class from OpenStax Table 17.2 bins, "Observed"/"Zero-age fit" tags and a provenance note; black-hole note). Every missing value shows "—" plus a visible reason.
- Merges: useSim keeps `merges` (list, latest, seq), announces each `merged` event once in the live region, clears on a rebuilt run, `ready` or Dismiss. ui/Merges.tsx shows the persistent notice; App moves selection to the survivor (following chains).
- Learn: grouped builder/derived topics; a body without its own entry resolves via getTemplateEntry (by "<Template> N" name against ready.templates, now kept in useSim state) or getStarKindEntry (black hole, observed Sun, else spectral class M/F/B, otherwise Sun-like), with a "general topic for its type" note.
- Compare: sortable "Orbital period (days)" column; no-period rows stay last. tests/e2e/compare.mjs header count 4 → 5.
- tests/e2e/derived.mjs (called from smoke.mjs): Earth a 0.9992 au, P 364.8 d, e 0.0159, T_eq 257 K (at the 2026-01-01 near-perihelion distance), inside; Moon host Earth; Venus too hot; Sun observed, 1.000 L☉, 5772 K, G; period sort; Learn topics; merge reducer in Node.
- `npm run check -- --require-browser`: 14 passed, 0 failed, 0 skipped.

## Open issues
- Snapshots carry no template/star-kind id (lab_body field 11) or albedo, so Learn infers the template from the name and the star kind from provenance and T_eff, and the T_eq note names the albedo source but not its value. Proposed: add `originId` and `albedo` to Body (model.ts, abi.ts) in a contract change.
- A contact merge cannot be staged from this branch's UI, so the notice and the selection move are covered by a Node reducer test only; add a browser merge test once the builder (TASK-0030) can place colliding bodies.
- If a merge leaves one body, the following `halted` announcement replaces the merge announcement in the live region (the notice still shows it).
- useSim and App edits overlap TASK-0030 (both add templates to state); expect a small merge conflict.
