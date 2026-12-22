// Offline validation of the committed catalog-v2 files (TASK-0083, docs/contracts/catalog-v2.md).
// Reads apps/web/public/data/stars-v2/ only; never contacts the archive.
// Run: node tests/e2e/stars-v2-data.mjs
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { gzipSync } from "node:zlib";

const DIR = new URL("../../apps/web/public/data/stars-v2/", import.meta.url);
const NEARBY = new URL("../../apps/web/public/data/nearby-stars.json", import.meta.url);
const COLUMNS = [
  "source_id",
  "ra_deg",
  "dec_deg",
  "parallax_mas",
  "parallax_error_mas",
  "pmra_masyr",
  "pmdec_masyr",
  "phot_g_mean_mag",
  "bp_rp",
  "radial_velocity_kms",
  "name",
];
const SHELLS = [
  [0, 5],
  [5, 10],
  [10, 15],
  [15, 20],
  [20, 25],
];
const GZIP_BUDGET_BYTES = 1_500_000;
const EXPECTED_TOTAL = 5312;

const index = JSON.parse(readFileSync(new URL("index.json", DIR), "utf8"));
const texts = new Map(index.tiles.map((t) => [t.file, readFileSync(new URL(t.file, DIR), "utf8")]));
const tiles = index.tiles.map((t) => ({ meta: t, data: JSON.parse(texts.get(t.file)) }));
const allRows = tiles.flatMap((t) => t.data.rows);
const nearby = JSON.parse(readFileSync(NEARBY, "utf8"));
const indexRows = nearby.rows.filter((r) => typeof r.verification?.gaiaDr3SourceId === "string");
const col = Object.fromEntries(COLUMNS.map((name, i) => [name, i]));
const round4 = (x) => Math.round(x * 1e4) / 1e4;
const sepDeg = (ra1, dec1, ra2, dec2) => {
  const r = Math.PI / 180;
  const c =
    Math.sin(dec1 * r) * Math.sin(dec2 * r) +
    Math.cos(dec1 * r) * Math.cos(dec2 * r) * Math.cos((ra1 - ra2) * r);
  return Math.acos(Math.min(1, c)) / r;
};

test("index.json has the catalog-v2 shape", () => {
  assert.deepEqual(Object.keys(index).sort(), [
    "adql",
    "citation",
    "columns",
    "licence",
    "retrieved",
    "schema",
    "tiles",
  ]);
  assert.equal(index.schema, 2);
  assert.match(index.retrieved, /^\d{4}-\d{2}-\d{2}$/);
  assert.match(index.adql, /FROM gaiadr3\.gaia_source/);
  assert.match(index.adql, /parallax >= 40 AND parallax_over_error >= 10/);
  assert.match(index.licence, /CC BY-NC 3\.0 IGO/);
  assert.match(index.licence, /ESA, Gaia DPAC/);
  assert.match(index.citation, /Gaia DR3/);
  assert.deepEqual(index.columns, COLUMNS);
  assert.deepEqual(
    index.tiles.map((t) => [t.file, t.minPc, t.maxPc]),
    SHELLS.map(([a, b]) => [`shell-${a}-${b}.json`, a, b]),
  );
  const files = readdirSync(DIR).sort();
  assert.deepEqual(files, ["index.json", ...index.tiles.map((t) => t.file)].sort());
});

test("tiles match their sha256, counts and size budget", () => {
  let gzipBytes = 0;
  for (const { meta, data } of tiles) {
    const text = texts.get(meta.file);
    assert.equal(createHash("sha256").update(text).digest("hex"), meta.sha256, meta.file);
    assert.deepEqual(Object.keys(data), ["schema", "minPc", "maxPc", "rows"], meta.file);
    assert.equal(data.schema, 2);
    assert.equal(data.minPc, meta.minPc);
    assert.equal(data.maxPc, meta.maxPc);
    assert.equal(data.rows.length, meta.count, meta.file);
    gzipBytes += gzipSync(text, { level: 9 }).length;
  }
  assert.equal(allRows.length, EXPECTED_TOTAL);
  assert.ok(gzipBytes <= GZIP_BUDGET_BYTES, `tiles ${gzipBytes} B gzip > ${GZIP_BUDGET_BYTES}`);
});

test("rows are typed, unique, selected and inside their shell", () => {
  const indexIds = new Set(indexRows.map((r) => r.verification.gaiaDr3SourceId));
  const seen = new Set();
  for (const { meta, data } of tiles) {
    for (const row of data.rows) {
      const id = row[col.source_id];
      assert.equal(row.length, COLUMNS.length, id);
      assert.match(id, /^\d{1,19}$/);
      assert.ok(!seen.has(id), `duplicate ${id}`);
      seen.add(id);
      for (const name of COLUMNS.slice(1, 8)) {
        assert.ok(Number.isFinite(row[col[name]]), `${id} ${name}`);
      }
      for (const name of ["bp_rp", "radial_velocity_kms"]) {
        const v = row[col[name]];
        assert.ok(v === null || Number.isFinite(v), `${id} ${name}`);
      }
      const ra = row[col.ra_deg];
      const dec = row[col.dec_deg];
      assert.ok(ra >= 0 && ra < 360 && dec >= -90 && dec <= 90, `${id} position`);
      const plx = row[col.parallax_mas];
      const err = row[col.parallax_error_mas];
      assert.ok(err > 0, `${id} parallax error`);
      assert.ok((plx >= 40 && plx / err >= 10) || indexIds.has(id), `${id} not selected`);
      const d = 1000 / plx;
      assert.ok(d > meta.minPc && d <= meta.maxPc, `${id} at ${d} pc not in ${meta.file}`);
      const name = row[col.name];
      if (indexIds.has(id)) assert.equal(typeof name, "string");
      else assert.equal(name, null, `${id} named without an index match`);
    }
  }
});

test("every Gaia-matched index system agrees with nearby-stars.json", () => {
  const byId = new Map(allRows.map((row) => [row[col.source_id], row]));
  assert.equal(indexRows.length, 42);
  for (const ref of indexRows) {
    const v = ref.verification;
    const row = byId.get(v.gaiaDr3SourceId);
    assert.ok(row, `${ref.id} (${v.gaiaDr3SourceId}) missing`);
    assert.equal(row[col.name], ref.name);
    // Tolerances of TASK-0046 (docs/DATA_SOURCES.md "What verified means"): parallax and error
    // equal to 4 decimals; J2000 index position within 0.06 deg of the epoch-2016.0 Gaia position.
    assert.equal(round4(row[col.parallax_mas]), ref.parallaxMas, `${ref.id} parallax`);
    assert.equal(round4(row[col.parallax_error_mas]), ref.parallaxErrorMas, `${ref.id} error`);
    const sep = sepDeg(row[col.ra_deg], row[col.dec_deg], ref.raDeg, ref.decDeg);
    assert.ok(sep <= 0.06, `${ref.id} ${sep} deg from its J2000 index position`);
    // The transcribed Gaia position was rounded to 0.01 deg.
    assert.ok(Math.abs(row[col.ra_deg] - v.gaiaRaDeg2016) <= 0.005 + 1e-9, `${ref.id} RA`);
    assert.ok(Math.abs(row[col.dec_deg] - v.gaiaDecDeg2016) <= 0.005 + 1e-9, `${ref.id} Dec`);
  }
});
