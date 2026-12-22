# TASK-0084: 25 pc catalogue on #/stars (catalog-v2 view half)
Base: 56a237a. Sole writer: Claude "catview". Branch task/0084-catalog-view, worktree .tools/0084-catalog-view. Pair: TASK-0083 produces the real data in parallel.
Implement "View (TASK-0084)" of docs/contracts/catalog-v2.md: progressive tile loading nearest-first, LOD point rendering for thousands of stars with picking, virtualised accessible table with distance-shell and verified/Gaia-only filters, derived-value labels. Develop against a schema-valid generated fixture under tests/e2e/fixtures/stars-v2/ (fake source_ids "FIXTURE-…", never served). The page must work with the real files once present at apps/web/public/data/stars-v2/ and must keep working (53-row view, with a clear notice) if index.json is absent. Files: apps/web/src/stars/**, apps/web/src/education/nearby.ts, tests/e2e/stars*.mjs (+ smoke registration), tests/e2e/fixtures/stars-v2/**, this file. Do not touch apps/web/public/data/** or scripts/catalog/** (TASK-0083). Keep reflow.mjs (320 px) and axe clean; measure frame time with ~5000 points. Full gate; one commit; no push.

## Scope additions (orchestrator, during the task)
- HCI-0080 H1 (WCAG 2.4.2): StarsPage no longer saves/restores `document.title`; main.tsx (routes.ts) owns it. e2e step checks the title after `#/stars` → each other route via the nav links.
- HCI-0080 L9 (WCAG 1.4.4): map labels scale with the root font size (`textScale()` in StarMap.tsx). e2e step measures label backing height on the overlay: 20 px at 100% text, 40 px at 200%.
- SECURITY-0087 L2: catalog.ts now rejects non-string aliases, a non-string `system`, and a missing `epoch` / verification date / method. `parseCatalog` and `parseIndex` return detached `structuredClone` copies. v2 rows are rebuilt field by field, and non-string `source_id`/`name` fail the tile. Unit test covers `aliases: [{ toString: null }]` and the detached copies.
- Licence: removed the hard-coded "CC BY-SA 3.0 IGO" sentence from the 53-row provenance. The page now shows only the licences in the data files: nearby-stars.json `sources[].licence`, now CC BY-NC 3.0 IGO with "Credit: ESA, Gaia DPAC", and index.json `licence`/`citation` in the Gaia section.
- Contract amendments 1–4 (tile wrapper, minPc < d ≤ maxPc, non-null G, licence) are applied in the view and in the fixture. Real data: the branch was fast-forwarded to task/0001-lab 9ecc6a6, which has TASK-0083's files (24d27db). The view is tested against both the fixture and the real files.

## What was built
- `apps/web/src/stars/catalogV2.ts` (pure):
  - validates index.json and tiles; tiles may be `{rows}` or a bare array, and columns may be strings or `{name}`
  - decodes rows in `index.columns` order and derives 1/ϖ distance, first-order σ, absolute G and ICRS xyz
  - matches rows to the 53-row index by source_id, then by exact name
  - shell and membership filters
  - progressive loader with an injectable fetch: index first, then tiles nearest-first. Each tile gets a sha256 check (SubtleCrypto) plus count, range, shell and duplicate-source_id checks. A bad tile is reported in a visible alert and skipped. A 404 or the SPA HTML fallback counts as "absent".
  - `lodSizePx`, shared by the shader and CPU picking
- `StarMap.tsx`: a single `Points` layer (ShaderMaterial).
  - Point size and alpha come from a pseudo-flux of absolute G at view depth. Points below 0.8 px are culled in the shader, and the same rule culls them on the CPU so they cannot be picked.
  - A per-draw CPU projection with a screen-space cull drives picking. Index markers win ties by 3 px.
  - With Gaia loaded: rings at 10/15/20/25 pc and zoom-out to 90 pc.
  - Reticle and label for the selected point. `data-points` / `data-points-drawn` attributes for tests.
- `GaiaTable.tsx`: virtualised table.
  - Rows are measured to keep spacers exact, with 8 rows of overscan. `aria-rowcount` / `aria-rowindex`, sticky header, a focusable scroll region, and sort buttons with `aria-sort` (keyboard). Shell checkboxes with counts and an All / Verified index systems / Gaia only radio group. The filters drive the map points too.
  - `GaiaDetails` for Gaia-only stars. Every derived value carries the label "derived from Gaia parallax (1/ϖ, no bias correction)".
- `StarsPage.tsx`:
  - The 53-row table stays the default, unchanged.
  - Status line "Loaded N of M stars (k of 5 distance shells, nearest first)". If index.json is absent, a notice says so and the 53-row view keeps working.
  - Gaia section with the table, licence, citation, ADQL and hash status. A verified match shares the index row's selection id.
- `education/nearby.ts`: one sentence on the 25 pc set, and a limitation about 1/ϖ bias.
- Fixture: `tests/e2e/fixtures/stars-v2/generate.mjs`.
  - Seeded, deterministic, with "FIXTURE-" source_ids. 5000 random rows plus the 53 index rows, named so name matching gets exercised.
  - Generated in memory and served only through Playwright `page.route`. Nothing is committed under public/ or dist/.

## Evidence
- Unit (`node tests/e2e/stars-unit.mjs`): 16/16 pass, 8 of them new:
  - index validation
  - hand-computed derived values (ϖ = 100 mas → 10 pc, M = G; ϖ = 200 mas, G = 10 → M = 11.50515; xyz at RA 90°, Dec 30°)
  - tile failures (shell, type, count)
  - matching and filters
  - loader (absent, SPA fallback, nearest-first order, sha256 tamper, duplicate source_id)
  - LOD
  - SECURITY-0087 L2
  - real TASK-0083 files decoding under the view's checks (all 5 tiles, sha256, every verified index system found by source_id)
- Browser (`tests/e2e/stars-v2.mjs`, registered in smoke.mjs after stars.mjs): 9 steps covering:
  - absent notice
  - progressive nearest-first load with a 250 ms tile delay (≥3 distinct status counts)
  - virtualised table: aria-rowcount 5054, <60 DOM rows, keyboard sort, deep scroll, filters, map point count equal to table count
  - Gaia point picking on the map (click lands within 1.5 px of the selected point)
  - frame time
  - real files (5,312 rows, 5 of 5 shells, no alert, verified filter, Proxima selects the index row, licence CC BY-NC 3.0 IGO and the ESA, Gaia DPAC credit shown)
  - axe (0 violations) and 320 px fit with 5,053 rows loaded
  - 200% text labels
  - titles
- Frame time, headless Chrome 1440×1000 at DPR 1, rotating the camera every rAF for 3 s at the widest view, shared machine (~9 agents):
  - Fixture, 5,000 points (4,123 drawn after LOD): frame p50 16.7 ms, p95 16.8 ms. Draw handler (render + CPU projection + labels) p50 0.50 ms, p95 0.60 ms, 176 frames.
  - Real data, 5,270 points (5,312 rows minus 42 index-matched, 4,383 drawn): frame p50 16.7 ms, p95 16.8 ms. Handler p50 0.50 ms, p95 0.90 ms.
  - So there are 60 fps with headroom. The page renders on demand, so nothing runs while idle.
- Screenshots (scratch): /private/tmp/claude-501/s/519490341426/scratchpad/0084/shots/
  - stars-v2-real-1440.png
  - stars-v2-fixture-1440.png
  - stars-v2-320.png
  - stars-text200.png
- Existing stars.mjs (5 steps) and reflow.mjs (6 pages at 320 px) pass with the real catalogue present.
- Full gate `node scripts/check.mjs --require-browser`: 23 passed, 0 failed, 0 skipped.

## Contract notes / open issues
- `name` matching: the real data matches by source_id. The name fallback exists only for the fixture, which has fake ids. If a future data file names a row without a source_id match, it relies on an exact match with nearby-stars.json `name`.
- The sha256 check needs SubtleCrypto, which requires a secure context (localhost or https). Elsewhere the page says the hash was "not checked". The row checks still run.
- Gaia points carry no colour claim (a single tint). BP−RP colouring could come later, with a label.
- N/P step only through the 53 index objects. Gaia stars are reached through the table or by pointer.
- Distances use plain 1/ϖ, as the contract specifies. A bias-aware estimate (e.g. Bailer-Jones) would be a contract change.
