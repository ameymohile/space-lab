# TASK-0094: catalogue correctness (CLAUDE-0092 M1, L1–L8)
Base: e3fe0e0. Sole writer: Claude "catfix". Branch task/0094-catalog-correctness, worktree .tools/0094-catalog-correctness.
- M1: nearby-stars.json verifies "Sirius A" and "61 Cygni A" against their companions' Gaia sources. Find the correct Gaia DR3 source_ids for every index component (re-query the ESA Gaia archive TAP anonymously, generic User-Agent, no personal data; or derive from the archive rows already fetched by TASK-0083 in /private/tmp/claude-501/s/519490341426/scratchpad/0083/raw/ if present). Correct ONLY the verification records (source_id/verification fields), never the index-transcribed values; add an "errata" entry in the file's notes and in docs/DATA_SOURCES.md with date and reason. Audit all 42 matches with a V−G vs BP−RP consistency check (document the relation and tolerance, e.g. Riello et al. 2021 Gaia photometric relations) and fix any other mismatch the same way. Implement catalog-v2 amendment 5 in scripts/catalog/build-tiles.mjs and tests/e2e/stars-v2-data.mjs; rebuild tiles index names (tile rows unchanged except names; update sha256s).
- L1 sort unnamed last; L2 name-only match never "verified", detect duplicate source_ids within a tile; L3 "Gaia only" filter must not include index-system members (label them as members); L4 keep focus when the focused virtual row scrolls out; L5 network failure on index.json → visible alert, not "not installed"; L6 Gaia credit visible without expanding; L8 Home view frames 25 pc when Gaia is loaded and masthead text reflects it.
Files: apps/web/public/data/nearby-stars.json (verification records + notes only), apps/web/public/data/stars-v2/**, scripts/catalog/**, apps/web/src/stars/**, apps/web/src/education/nearby.ts, tests/e2e/stars*.mjs, docs/DATA_SOURCES.md, this file. Each fix gets a failing-before test. Full gate; one commit; no push.

## Result (Claude "catfix", 2026-12-22)

### M1: Gaia verification records (data)
- **Three** mix-ups, not two. In each, a verified row named its companion's Gaia DR3 source. The parallax and position checks pass because both components share the system's parallax:

  | Row | Source checked by TASK-0046 | Which star it is | V − predicted V | The row's own source |
  |---|---|---|---|---|
  | Sirius A | 2947050466531873024 | Sirius B | −10.03 | none in DR3 (only faint artefacts within 0.07°) |
  | 61 Cygni A | 1872046574983497216 | 61 Cygni B | −0.81 | 1872046609345556480 (G 4.767, BP − RP 1.463, residual +0.02) |
  | GJ 1245 A (new finding) | 2079073928612821760 | GJ 1245 B | −0.78 | 2079074130463898624 (5.9″ away; two-parameter solution with no parallax; residual −0.28) |

  Each companion's own index V fits its source: Sirius B −0.13, 61 Cyg B +0.01, GJ 1245 B −0.23.
- Fix:
  - Only those three `verification` records changed. They now have `status: "companion"`, with:
    - `parallaxSourceId` and `parallaxComponent`: the companion source that was checked, and which companion it is;
    - `componentSourceId`: the row's own source, or null;
    - `erratum`: the reason, with its date.
  - An "Erratum 2026-12-22" line was added to the `notes`. No index value changed.
  - The 39 other verified records are untouched.
- Audit of all 42 checked rows, using the Gaia EDR3 documentation's G − V(BP − RP) relation (Table 5.7/5.8; validity −0.5 < BP − RP < 5, fit sample G < 13), with tolerance |V − V_pred| ≤ 0.5 mag:
  - 36 consistent (−0.353 to +0.060 mag);
  - 3 inconsistent (above);
  - 3 not tested, being outside the relation's domain: SCR 1845−6357 A and DENIS J1048−3956 (BP − RP > 5), and DENIS 0255−4700 (G 18.6).
  - The relation, tolerance, the full table and the archive query provenance are in docs/DATA_SOURCES.md, "Erratum 2026-12-22" and "Photometric check".
- Archive: one anonymous TAP sync query (cones of 0.07° around the 53 index positions), run at 2026-12-22T13:59:27Z. HTTP 200, 48,375 rows, sha256 `850d9f82…`. Generic User-Agent, no personal data. Its values agree with the TASK-0083 raw response for all 43 sources involved.
- Amendment 5:
  - `scripts/catalog/photometry.mjs` (new) holds the relation.
  - `build-tiles.mjs` `indexNames()` names a row only from a `verified` record whose source_id matches. It throws (the build fails) on an inconsistent photometric check, a missing verified source, or a companion source inconsistent with the companion's V.
  - `fetch-gaia.mjs` still sends the identical ADQL; checked: `buildAdql(indexSourceIds(nearby)) === index.json adql`.
- Tiles were rebuilt from the TASK-0083 raw response (sha256 verified against its meta). The only differences are the names of 3 rows in shell-0-5.json (now null) and the 5 sha256 values in index.json (only shell-0-5's bytes changed). Every value is unchanged, checked row by row. 39 rows are named.

### Lows (view)
- L1: `compareGaiaRows` (catalogV2.ts) sorts null names last in both directions, then by distance and source_id.
- L2:
  - `verified` now requires `status === "verified"` and a matching `gaiaDr3SourceId`, so a name-only match shows as "Index system (unverified)".
  - `decodeTile` reports a source_id repeated within one tile.
  - The browser fixture gets the real source_ids of the verified rows (in-test patch, sha256 recomputed), so the verified filter still exercises real matches.
- L3:
  - `memberFinder` labels unmatched rows "Member of the X system (component)" from the companion records, and otherwise "Probable member of the X system (position and parallax)": within 0.15° of an index row, parallax within 5%.
  - The real data gives exactly 11 members: 61 Cyg A and B, Sirius B, GJ 1245 B, Gliese 65 ×2, Struve 2398 B, Groombridge 34 B, ε Indi B, Wolf 424 B and Gliese 412 B. There are no strays.
  - "Gaia only" now excludes members. A new filter, "Other members of index systems", lists them.
- L4: the focused row stays rendered at its true place when the window scrolls past it. Keys and order are stable, so React never moves the focused node.
- L5: a rejected index.json request now emits `error` (alert "index.json could not be requested (…)"). 404 and the HTML fallback stay `absent`.
- L6: a visible line "Gaia DR3 data: Credit: ESA, Gaia DPAC (CC BY-NC 3.0 IGO)" appears in the Gaia section intro and in the map legend item.
- L8:
  - Home distance scales with the extent: 13 for 5 pc, 65 with the 25 pc layer. Reset view uses it.
  - When the layer arrives, the camera moves only if it is still at the old Home and nothing is selected.
  - The masthead adds "with 5,312 Gaia DR3 stars out to 25 parsecs (about 82 light-years)".
  - stars.mjs's pointer step now zooms in first, because at the 25 pc Home the index labels overlap.
- Page text:
  - Companion rows read "Gaia DR3, companion's parallax (checked)". The details panel explains them.
  - The provenance line says "39 of 53 … checked … 3 more carry a companion's checked Gaia DR3 parallax".
  - nearby.ts gains one limitation sentence.

### Failing-before evidence (outputs in /private/tmp/claude-501/s/519490341426/scratchpad/0094/before/)
- stars-v2-data: 4 new or changed tests failed on the old data and code, e.g. `Sirius A (2947050466531873024): V -1.46 vs 8.572 predicted … (residual -10.032 mag, tolerance 0.5)`, `42 !== 39`, no companion records, `indexNames is not a function`.
- stars-unit: 6 failed:
  - verified sample;
  - companion validation;
  - L1 (`compareGaiaRows is not a function`);
  - L2 (`verified true !== false`);
  - L3 (`memberFinder is not a function`);
  - L5 (`["absent"]` instead of `["error"]`).
- Browser (old build):
  - L1 "Name ▲ starts with Gaia DR3 FIXTURE-000000";
  - L4 "focus went to BODY";
  - L5 timed out waiting for "could not be loaded";
  - L6 "no visible credit";
  - L8 masthead lacked "25 parsecs";
  - real-data step "42 verified index systems".

### After
- stars-unit 21/21, stars-v2-data 8/8, education-unit 7/7.
- All stars.mjs and stars-v2.mjs browser steps pass, including the real-data step (39 verified, 11 members, no Gaia row named Sirius A, 61 Cygni A or GJ 1245 A, visible credit). Real-data frame time: p50 16.7 ms, p95 16.8 ms.
- Full gate `node scripts/check.mjs --require-browser`: **23 passed, 0 failed, 0 skipped**.

### Open issues / for the orchestrator
- Amendment 5 interpretation: a verified row whose photometry cannot be tested (outside the relation's domain: 3 rows) is still named, and the build logs it. It is not a build failure. The contract text could say so.
- Wolf 424 A/B: the photometry cannot tell the components apart (G 11.240 vs 11.235; V 13.18 vs 13.17). The record stays `verified` on 3902874650601954816. Both solutions have high RUWE (13.9 and 6.1) and differ by 7.6 mas.
- Component identification is by photometry and relative brightness, not by SIMBAD (still unreachable). GJ 1245 A's own source has no DR3 parallax.
- Not done, to stay in scope: L7 (contract text, already applied by the orchestrator) and M2/L9–L11 (other tasks). The Gaia map points still carry the bare "Gaia DR3 <id>" label. Member labels appear in the table and the details panel.
