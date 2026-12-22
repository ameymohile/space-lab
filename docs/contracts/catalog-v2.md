# Star catalogue v2 (accepted 2026-12-22, orchestrator; TASK-0083 data + TASK-0084 view)

Extends the 53-row nearby-stars set (schema 1, apps/web/public/data/nearby-stars.json, which stays immutable and verified) with a larger, generated-from-source catalogue for the #/stars page.

## Data (TASK-0083)
- Source: Gaia DR3 (gaia_source), via the ESA Gaia archive TAP service, query and retrieval date recorded. Licence: Gaia data are CC BY-NC 3.0 IGO (amended 2026-12-22 per TASK-0083, which read https://www.cosmos.esa.int/web/gaia-users/license); credit line "Credit: ESA, Gaia DPAC"; non-commercial use only without ESA authorisation. Record the URL + text in docs/DATA_SOURCES.md. No other source unless its licence is verified and recorded.
- Selection: parallax ≥ 40 mas (≤ 25 pc) and parallax_over_error ≥ 10, plus the 53 index systems matched by Gaia source_id where available. Record the exact ADQL.
- Files: apps/web/public/data/stars-v2/index.json + shell tiles `shell-0-5.json`, `shell-5-10.json`, `shell-10-15.json`, `shell-15-20.json`, `shell-20-25.json` (distance shells in pc). index.json: { schema: 2, retrieved, adql, licence, citation, tiles: [{ file, minPc, maxPc, count, sha256 }], columns }.
- Row (compact arrays, column order in index.columns): source_id (string), ra_deg, dec_deg (epoch 2016.0, ICRS), parallax_mas, parallax_error_mas, pmra_masyr, pmdec_masyr, phot_g_mean_mag, bp_rp (nullable), radial_velocity_kms (nullable), name (nullable; only from the 53-row index match).
- Derived values (distance, absolute G, xyz in pc) are NOT stored; the view computes them and labels them "derived from Gaia parallax (1/ϖ, no bias correction)".
- Validation script (tests/e2e/stars-v2-data.mjs, registered in check.mjs): schema, sha256, counts, no duplicate source_id, every row within its shell, and every Gaia-matched row of the 53 index systems agrees with nearby-stars.json within the tolerances already used there.
- Size budget: all tiles together ≤ 1.5 MB gzip. If the selection exceeds it, tighten parallax_over_error and record why.
- The fetch script lives in scripts/catalog/ and is run once by the agent; the app never contacts the archive (no runtime service dependency).

## View (TASK-0084)
- Loads index.json, then tiles nearest-first, progressively (status text "Loaded N of M stars"); the 53-row set remains the default table with its verified labels.
- 3D view: thousands of points with LOD (point size/brightness from absolute G; screen-space culling; picking still works), keyboard camera as on the existing page.
- Table: virtualised, sortable, filterable by distance shell and by "verified index system" vs "Gaia only"; keeps its accessible name, caption and keyboard sorting; fits 320 px (tests/e2e/reflow.mjs).
- Develops against a generated fixture in tests (tests/e2e/fixtures/stars-v2/, schema-valid, clearly fake source_ids) until TASK-0083 merges; the fixture is never served by the app.

## Amendments (accepted 2026-12-22 after TASK-0083; recorded here per CLAUDE-0092 L7)
1. Licence: CC BY-NC 3.0 IGO, credit "ESA, Gaia DPAC" (applied above).
2. `phot_g_mean_mag` is non-null in every row: the ADQL adds `AND phot_g_mean_mag IS NOT NULL` (11 sources excluded, listed in DATA_SOURCES.md).
3. Tile file: `{ "schema": 2, "minPc", "maxPc", "rows": [[...]] }`, rows in `index.columns` order, nearest first.
4. Shell membership: minPc < 1000/parallax_mas ≤ maxPc.
5. (CLAUDE-0092 M1) A row is named from the 53-row index only if its source_id equals that index row's verified Gaia source_id AND its photometry is consistent with the index V magnitude (|V − G − f(BP−RP)| within the tolerance documented in DATA_SOURCES.md); otherwise the build fails. Name-only matching is allowed for test fixtures only and never marks a row verified.
   - Revision 1 (accepted 2026-12-22 after TASK-0094): the relation is Gaia EDR3 doc §5.5.1 (valid −0.5 < BP−RP < 5.0, G < 13); tolerance 0.5 mag. A row outside the relation's validity range cannot be tested: it is named if its source_id matches, the build logs it as "untested", and DATA_SOURCES.md lists it. Rows whose check fails, or whose index record is a companion mix-up (status `"companion"`), are never named.
