// Offline validation of the committed catalog-v2 files (TASK-0083, docs/contracts/catalog-v2.md).
// Reads apps/web/public/data/stars-v2/ only; never contacts the archive.
// Run: node tests/e2e/stars-v2-data.mjs
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { gzipSync } from "node:zlib";
import {
  gMinusV,
  photometricCheck,
  predictedV,
  RELATION,
  TOLERANCE_MAG,
} from "../../scripts/catalog/photometry.mjs";

const { indexNames } = await import("../../scripts/catalog/build-tiles.mjs");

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
const indexRows = nearby.rows.filter((r) => r.verification?.status === "verified");
// TASK-0094 (CLAUDE-0092 M1): rows whose checked parallax is a companion's Gaia DR3 source.
const companionRows = nearby.rows.filter((r) => r.verification?.status === "companion");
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
  // The archive query's IN clause also listed the companion sources (they were the TASK-0046 ids).
  const queried = new Set([
    ...indexIds,
    ...companionRows.map((r) => r.verification.parallaxSourceId),
  ]);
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
      assert.ok((plx >= 40 && plx / err >= 10) || queried.has(id), `${id} not selected`);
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
  assert.equal(indexRows.length, 39);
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

// ---------- TASK-0094: catalog-v2 amendment 5 and the CLAUDE-0092 M1 erratum ----------

const byId = new Map(allRows.map((row) => [row[col.source_id], row]));
const photometryOf = (row) => ({ g: row[col.phot_g_mean_mag], bpRp: row[col.bp_rp] });

test("photometric relation: Gaia EDR3 G − V(BP − RP), hand-computed", () => {
  // x = 1: −0.02704 + 0.01424 − 0.2156 + 0.01426 = −0.21414
  assert.ok(Math.abs(gMinusV(1) - -0.21414) < 1e-12);
  assert.ok(Math.abs(predictedV(10, 1) - 10.21414) < 1e-12);
  assert.equal(RELATION.bpRpMax, 5.0);
  assert.equal(TOLERANCE_MAG, 0.5);
  assert.equal(photometricCheck({ vMag: 10.2, g: 10, bpRp: 1 }).status, "consistent");
  assert.equal(photometricCheck({ vMag: 11, g: 10, bpRp: 1 }).status, "inconsistent");
  assert.equal(photometricCheck({ vMag: null, g: 10, bpRp: 1 }).status, "not-tested");
  assert.equal(photometricCheck({ vMag: 20, g: 14, bpRp: 5.1 }).status, "not-tested");
  assert.equal(photometricCheck({ vMag: 22, g: 18.5, bpRp: 4.8 }).status, "not-tested");
});

test("amendment 5: every named row is its index row's verified source, photometry consistent", () => {
  const named = allRows.filter((row) => row[col.name] !== null);
  const notTested = [];
  for (const row of named) {
    const id = row[col.source_id];
    const ref = nearby.rows.find((r) => r.name === row[col.name]);
    assert.ok(ref, `${id} named ${row[col.name]}, which is not an index row`);
    assert.equal(ref.verification.status, "verified", `${ref.name} named but not verified`);
    assert.equal(ref.verification.gaiaDr3SourceId, id, `${ref.name} named on another source`);
    const check = photometricCheck({ vMag: ref.vMag, ...photometryOf(row) });
    assert.notEqual(check.status, "inconsistent", `${ref.name} (${id}): ${check.reason}`);
    if (check.status === "not-tested") notTested.push(ref.id);
  }
  // Outside the relation's domain (BP − RP ≥ 5 or G ≥ 13); single Gaia sources at their positions.
  assert.deepEqual(notTested.sort(), ["denis-0255-4700", "denis-1048-3956", "scr-1845-6357"]);
  assert.equal(named.length, 39);
});

test("M1 erratum: Sirius A, 61 Cygni A and GJ 1245 A carry their companions' parallaxes", () => {
  assert.deepEqual(companionRows.map((r) => r.id).sort(), ["61-cygni", "gj-1245", "sirius"]);
  const expected = {
    sirius: ["2947050466531873024", "Sirius B", null],
    "61-cygni": ["1872046574983497216", "61 Cygni B", "1872046609345556480"],
    "gj-1245": ["2079073928612821760", "GJ 1245 B (G 208-45)", "2079074130463898624"],
  };
  for (const ref of companionRows) {
    const v = ref.verification;
    const [parallaxId, component, own] = expected[ref.id];
    assert.equal(v.parallaxSourceId, parallaxId, ref.id);
    assert.equal(v.parallaxComponent, component, ref.id);
    assert.equal(v.componentSourceId, own, ref.id);
    assert.match(v.erratum, /2026-12-22/);
    // The index values are unchanged and still equal the companion's archive values.
    const row = byId.get(parallaxId);
    assert.ok(row, `${parallaxId} missing`);
    assert.equal(row[col.name], null, `${parallaxId} must not carry the primary's name`);
    assert.equal(round4(row[col.parallax_mas]), ref.parallaxMas, `${ref.id} parallax`);
    assert.equal(round4(row[col.parallax_error_mas]), ref.parallaxErrorMas, `${ref.id} error`);
    // The companion's own V agrees with the source; the primary's V does not.
    const companion = ref.companions.find((c) => c.name === component);
    assert.equal(
      photometricCheck({ vMag: companion.vMag, ...photometryOf(row) }).status,
      "consistent",
    );
    assert.equal(
      photometricCheck({ vMag: ref.vMag, ...photometryOf(row) }).status,
      "inconsistent",
      `${ref.id}: the primary's V should not fit its companion's source`,
    );
  }
  // 61 Cygni A's own source is in the tiles (unnamed), and its photometry fits 61 Cygni A.
  const a = byId.get("1872046609345556480");
  const cyg = companionRows.find((r) => r.id === "61-cygni");
  assert.equal(a[col.name], null);
  assert.equal(photometricCheck({ vMag: cyg.vMag, ...photometryOf(a) }).status, "consistent");
});

test("build-tiles naming refuses a companion's source and accepts the corrected records", () => {
  const records = new Map(allRows.map((row) => [row[col.source_id], photometryOf(row)]));
  const names = indexNames(nearby, records);
  assert.equal(names.size, 39);
  assert.equal(names.get("1872046574983497216"), undefined);
  assert.equal(names.get("1872046609345556480"), undefined);
  assert.equal(names.get("5853498713190525696"), "Proxima Centauri");
  // The pre-erratum record (Sirius A verified on Sirius B's source) fails the build.
  const old = structuredClone(nearby);
  const sirius = old.rows.find((r) => r.id === "sirius");
  sirius.verification = {
    status: "verified",
    against: "gaia-dr3-archive",
    gaiaDr3SourceId: "2947050466531873024",
    gaiaRaDeg2016: 101.29,
    gaiaDecDeg2016: -16.72,
    fields: ["parallaxMas", "parallaxErrorMas", "position"],
  };
  assert.throws(() => indexNames(old, records), /Sirius A.*inconsistent|photometr/i);
  // A verified source that is missing from the archive response fails too.
  const gone = new Map(records);
  gone.delete("5853498713190525696");
  assert.throws(() => indexNames(nearby, gone), /missing/);
});
