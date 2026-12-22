// Nearby-star catalogue and geometry in Node, no browser (TASK-0046).
// Run: node tests/e2e/stars-unit.mjs
import "./ts-hooks.mjs";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const {
  positionOf,
  LY_PER_PC,
  catalogProblems,
  parseCatalog,
  classLetter,
  representativeTeffK,
  buildableInLab,
  sourceLabel,
  massText,
} = await import("../../apps/web/src/stars/catalog.ts");

const DATA = new URL("../../apps/web/public/data/nearby-stars.json", import.meta.url);
const raw = JSON.parse(readFileSync(DATA, "utf8"));
const copy = () => structuredClone(raw);
const near = (a, b, tol, what = "") => assert.ok(Math.abs(a - b) <= tol, `${what} ${a} vs ${b}`);

// Transcription of the Gaia DR3 archive response read on 2026-12-22 (gaiadr3.gaia_source,
// parallax > 199 mas; 54 rows returned). Values as reported to 4 decimals. See
// docs/DATA_SOURCES.md, "Nearby stars (TASK-0046)". [row id, source_id, parallax, error] in mas.
const ARCHIVE = [
  ["proxima-centauri", "5853498713190525696", 768.0665, 0.0499],
  ["barnards-star", "4472832130942575872", 546.9759, 0.0401],
  ["wolf-359", "3864972938605115520", 415.1794, 0.0684],
  ["lalande-21185", "762815470562110464", 392.7529, 0.0321],
  ["sirius", "2947050466531873024", 374.4896, 0.2313],
  ["ross-154", "4075141768785646848", 336.0266, 0.0317],
  ["ross-248", "1926461164913660160", 316.4812, 0.0444],
  ["epsilon-eridani", "5164707970261890560", 310.5773, 0.1355],
  ["lacaille-9352", "6553614253923452800", 304.1354, 0.02],
  ["ross-128", "3796072592206250624", 296.3053, 0.0302],
  ["61-cygni", "1872046574983497216", 286.0054, 0.0289],
  ["struve-2398", "2154880616774131840", 283.8401, 0.022],
  ["groombridge-34", "385334230892516480", 280.7068, 0.0203],
  ["dx-cancri", "703790044252850688", 279.2496, 0.0637],
  ["epsilon-indi", "6412595290592307840", 274.8431, 0.0956],
  ["tau-ceti", "2452378776434477184", 273.8097, 0.1701],
  ["gj-1061", "4848140361962951552", 272.1615, 0.0316],
  ["yz-ceti", "2358524597030794112", 269.0573, 0.0337],
  ["luytens-star", "3139847906307949696", 264.1269, 0.0413],
  ["teegardens-star", "35227046884571776", 260.9884, 0.0934],
  ["kapteyns-star", "4810594479418041856", 254.1986, 0.0168],
  ["lacaille-8760", "6583272171336048640", 251.9124, 0.0352],
  ["scr-1845-6357", "6439125097427143808", 249.6651, 0.133],
  ["denis-1048-3956", "5393446658454453632", 247.2156, 0.0512],
  ["wolf-1061", "4330690742322011520", 232.139, 0.0268],
  ["van-maanens-star", "2552928187080872832", 231.78, 0.0183],
  ["gliese-1", "2306965202564744064", 230.097, 0.0362],
  ["tz-arietis", "76868614540049408", 223.7321, 0.0699],
  ["wolf-424", "3902874650601954816", 223.4775, 0.4665],
  ["gliese-687", "1637645127018395776", 219.7898, 0.021],
  ["gliese-674", "5951824121022278144", 219.6463, 0.0262],
  ["lhs-292", "3757613049856225792", 219.3302, 0.0602],
  ["gliese-440", "5332606522595645952", 215.6753, 0.0181],
  ["gj-1245", "2079073928612821760", 214.5745, 0.0476],
  ["gliese-876", "2603090003484152064", 214.038, 0.0356],
  ["lhs-288", "5254061535106490112", 206.9698, 0.0448],
  ["gj-1002", "2441630500517079808", 206.35, 0.0474],
  ["denis-0255-4700", "4752399493622045696", 205.4251, 0.1857],
  ["groombridge-1618", "823773494718931968", 205.3148, 0.0224],
  ["gliese-412", "778947814402602752", 203.8876, 0.0332],
  ["ad-leonis", "625453654702751872", 201.4064, 0.0296],
  ["gliese-832", "6562924609150908416", 201.3252, 0.0237],
];

test("Proxima: 768.07 mas gives 1.3020 pc (hand-computed)", () => {
  // 1000 / 768.07 = 1.30196466...
  assert.equal(positionOf(0, 0, 768.07, 0).pc.toFixed(4), "1.3020");
  const p = positionOf(217.42917, -62.67944, 768.0665, 0.0499);
  // Hand values (independent Python, double precision): d = 1000/768.0665 = 1.30197060 pc,
  // σd = d·σϖ/ϖ = 8.4587e-5 pc, x, y, z = −0.474528, −0.363187, −1.156739 pc.
  near(p.pc, 1.3019706, 1e-7, "d");
  near(p.pcError, 8.4587e-5, 1e-8, "σd");
  near(p.xyzPc[0], -0.474528, 2e-6, "x");
  near(p.xyzPc[1], -0.363187, 2e-6, "y");
  near(p.xyzPc[2], -1.156739, 2e-6, "z");
  near(Math.hypot(...p.xyzPc), p.pc, 1e-12, "|r|");
});

test("light-year conversion from the exact pc and ly definitions", () => {
  // 648000/π × 149597870700 m / (365.25 × 86400 × 299792458 m) = 3.26156377716743
  near(LY_PER_PC, 3.26156377716743, 1e-12, "ly/pc");
  const p = positionOf(0, 0, 500, 5);
  near(p.ly, 2 * LY_PER_PC, 1e-12, "ly");
  near(p.lyError, 0.02 * LY_PER_PC, 1e-12, "ly error");
});

test("axes: RA 0h → +x, RA 6h → +y, north pole → +z", () => {
  const cases = [
    [0, 0, [2, 0, 0]],
    [90, 0, [0, 2, 0]],
    [180, 0, [-2, 0, 0]],
    [0, 90, [0, 0, 2]],
    [0, -90, [0, 0, -2]],
    [
      45,
      30,
      [2 * Math.cos(Math.PI / 6) * Math.SQRT1_2, 2 * Math.cos(Math.PI / 6) * Math.SQRT1_2, 1],
    ],
  ];
  for (const [ra, dec, want] of cases) {
    const got = positionOf(ra, dec, 500, 1).xyzPc;
    for (let i = 0; i < 3; i++) near(got[i], want[i], 1e-12, `ra ${ra} dec ${dec} axis ${i}`);
  }
  near(positionOf(0, 0, 500, 1).pcError, 0.004, 1e-15, "σd = d σϖ/ϖ");
});

test("invalid geometry input fails visibly", () => {
  assert.throws(() => positionOf(0, 0, 0, 1), /positive/);
  assert.throws(() => positionOf(0, 0, -3, 1), /positive/);
  assert.throws(() => positionOf(Number.NaN, 0, 100, 1), /non-finite/);
  assert.throws(() => positionOf(0, 0, 100, Number.POSITIVE_INFINITY), /non-finite/);
  assert.throws(() => positionOf(0, 0, 100, -1), /negative/);
});

test("catalogue schema: valid, sourced, finite, unique, within 5 pc", () => {
  assert.deepEqual(catalogProblems(raw), []);
  const cat = parseCatalog(raw);
  assert.ok(cat.rows.length >= 50 && cat.rows.length <= 60, `${cat.rows.length} rows`);
  const names = new Set();
  for (const r of cat.rows) {
    assert.ok(cat.sources[r.parallaxSource], `${r.name} parallax source`);
    assert.ok(cat.sources[r.indexSource], `${r.name} index source`);
    for (const k of ["raDeg", "decDeg", "parallaxMas", "parallaxErrorMas"])
      assert.ok(Number.isFinite(r[k]), `${r.name}.${k}`);
    const p = positionOf(r.raDeg, r.decDeg, r.parallaxMas, r.parallaxErrorMas);
    assert.ok(p.pc <= 5 && p.pc > 1, `${r.name} at ${p.pc} pc`);
    assert.ok(p.pcError / p.pc < 0.015, `${r.name} relative error too large for first order`);
    for (const n of [r.name, ...r.companions.map((c) => c.name)]) {
      assert.ok(!names.has(n), `duplicate ${n}`);
      names.add(n);
    }
  }
  for (const s of Object.values(cat.sources)) assert.ok(s.licence.length > 0);
  assert.match(cat.sources["gaia-dr3"].licence, /CC BY-NC 3\.0 IGO/);
  assert.match(cat.sources["gaia-dr3"].licence, /Credit: ESA, Gaia DPAC/);
  // Brown dwarfs are present and marked as such.
  assert.ok(cat.rows.filter((r) => r.kind === "brown dwarf").length >= 4);
});

test("schema validation rejects broken copies", () => {
  const dup = copy();
  dup.rows[1].name = dup.rows[0].name;
  assert.ok(catalogProblems(dup).some((p) => /duplicate name/.test(p)));
  const nan = copy();
  nan.rows[2].parallaxMas = null;
  assert.ok(catalogProblems(nan).some((p) => /parallaxMas is not a finite number/.test(p)));
  const unsourced = copy();
  unsourced.rows[3].parallaxSource = "somewhere";
  assert.ok(catalogProblems(unsourced).some((p) => /not a listed source/.test(p)));
  const far = copy();
  far.rows[4].parallaxMas = 150;
  assert.ok(catalogProblems(far).some((p) => /beyond 5 pc/.test(p)));
  const claimed = copy();
  const target = claimed.rows.find((r) => r.verification.status === "unverified");
  target.verification = { status: "verified" };
  assert.ok(catalogProblems(claimed).some((p) => /gaia-dr3|source_id/.test(p)));
  const silent = copy();
  silent.rows.find((r) => r.verification.status === "unverified").verification.reason = "";
  assert.ok(catalogProblems(silent).some((p) => /gives no reason/.test(p)));
  assert.throws(() => parseCatalog(dup), /invalid/);
  assert.deepEqual(catalogProblems(null), ["catalogue is not an object"]);
});

// TASK-0094 (CLAUDE-0092 M1 erratum, 2026-12-22): these three archive sources are the
// companions, not the named primaries. The rows keep their index values; their records say so.
const COMPANION_PARALLAX = {
  sirius: "Sirius B",
  "61-cygni": "61 Cygni B",
  "gj-1245": "GJ 1245 B (G 208-45)",
};

test("verified sample: at least 10 rows, each matching the archive transcription", () => {
  const cat = parseCatalog(raw);
  const verified = cat.rows.filter((r) => r.verification.status === "verified");
  const companion = cat.rows.filter((r) => r.verification.status === "companion");
  assert.ok(verified.length >= 10, `${verified.length} verified`);
  assert.equal(verified.length, 39);
  assert.deepEqual(companion.map((r) => r.id).sort(), Object.keys(COMPANION_PARALLAX).sort());
  assert.equal(
    verified.length + companion.length,
    ARCHIVE.length,
    "checked rows and archive transcription differ",
  );
  const byId = new Map(ARCHIVE.map((a) => [a[0], a]));
  for (const r of [...verified, ...companion]) {
    const a = byId.get(r.id);
    const v = r.verification;
    assert.ok(a, `${r.name} is marked checked but is not in the archive transcription`);
    const sourceId = v.status === "verified" ? v.gaiaDr3SourceId : v.parallaxSourceId;
    assert.equal(sourceId, a[1], `${r.name} source_id`);
    near(r.parallaxMas, a[2], 5e-5, `${r.name} parallax`);
    near(r.parallaxErrorMas, a[3], 5e-5, `${r.name} parallax error`);
    assert.equal(r.parallaxSource, "gaia-dr3");
    // J2000 position within 0.06° of Gaia's epoch-2016 position (proper motion over 16 yr is at
    // most ~0.046°, Barnard's Star; Gaia positions were read rounded to 0.01°).
    const dRa =
      Math.abs(((r.raDeg - v.gaiaRaDeg2016 + 540) % 360) - 180) *
      Math.cos((r.decDeg * Math.PI) / 180);
    assert.ok(dRa < 0.06, `${r.name} RA offset ${dRa}°`);
    assert.ok(Math.abs(r.decDeg - v.gaiaDecDeg2016) < 0.06, `${r.name} Dec offset`);
    if (v.status === "verified") assert.equal(sourceLabel(r), "Gaia DR3 (checked)");
    else {
      assert.equal(v.parallaxComponent, COMPANION_PARALLAX[r.id], r.id);
      assert.equal(sourceLabel(r), "Gaia DR3, companion's parallax (checked)");
    }
  }
  for (const r of cat.rows.filter((x) => x.verification.status === "unverified")) {
    assert.match(sourceLabel(r), /unverified/, `${r.name} must be labelled unverified`);
    assert.ok(!byId.has(r.id), `${r.name} is in the transcription but marked unverified`);
  }
});

test("companion records are validated (TASK-0094)", () => {
  const cat = copy();
  const sirius = () => cat.rows.find((r) => r.id === "sirius");
  assert.equal(sirius().verification.status, "companion");
  assert.deepEqual(catalogProblems(cat), []);
  const noId = copy();
  delete noId.rows.find((r) => r.id === "sirius").verification.parallaxSourceId;
  assert.ok(catalogProblems(noId).some((p) => /Sirius A: .*parallax source_id/.test(p)));
  const stranger = copy();
  stranger.rows.find((r) => r.id === "sirius").verification.parallaxComponent = "Procyon B";
  assert.ok(catalogProblems(stranger).some((p) => /not one of its companions/.test(p)));
  const badOwn = copy();
  badOwn.rows.find((r) => r.id === "61-cygni").verification.componentSourceId = 42;
  assert.ok(catalogProblems(badOwn).some((p) => /componentSourceId/.test(p)));
  const noNote = copy();
  noNote.rows.find((r) => r.id === "gj-1245").verification.erratum = "";
  assert.ok(catalogProblems(noNote).some((p) => /erratum/.test(p)));
  assert.ok(
    cat.notes.some((n) => /^Erratum 2026-12-22/.test(n)),
    "erratum note missing",
  );
});

test("spectral colour and the Lab note follow the stated rules", () => {
  assert.equal(classLetter("M5.5Ve"), "M");
  assert.equal(classLetter("DA2"), "D");
  assert.equal(classLetter("?"), null);
  assert.equal(representativeTeffK("G2V"), 5600);
  assert.equal(representativeTeffK("L8±1"), null);
  assert.equal(representativeTeffK("DQ6"), null);
  const cat = parseCatalog(raw);
  const row = (id) => cat.rows.find((r) => r.id === id);
  assert.equal(buildableInLab(row("sirius")), true); // primary, 2.063 M☉
  assert.equal(buildableInLab(row("barnards-star")), true); // single, 0.144 M☉
  assert.equal(buildableInLab(row("gliese-1")), true); // range 0.45–0.48 inside 0.1–100
  assert.equal(buildableInLab(row("proxima-centauri")), false); // member of Alpha Centauri
  assert.equal(buildableInLab(row("wolf-359")), false); // 0.090 M☉, below 0.1
  assert.equal(buildableInLab(row("van-maanens-star")), false); // white dwarf
  assert.equal(buildableInLab(row("luhman-16")), false); // brown dwarf
  assert.equal(massText(row("gliese-1")), "0.45–0.48");
  assert.equal(massText(row("wise-1741-2553")), null);
});

// ---------- catalog-v2 view half (TASK-0084), against the generated fixture ----------

const v2 = await import("../../apps/web/src/stars/catalogV2.ts");
const { generateFixture } = await import("./fixtures/stars-v2/generate.mjs");
const fixture = generateFixture({ count: 1500, seed: 7 });
const fxJson = (name) => JSON.parse(fixture.files.get(name));
const fxIndex = () => fxJson("index.json");
const indexRows = () => parseCatalog(raw).rows;

test("v2 index: fixture valid; malformed indexes are listed, not accepted", () => {
  assert.deepEqual(v2.indexProblems(fxIndex()), []);
  const idx = v2.parseIndex(fxIndex());
  assert.equal(idx.columns.length, 11);
  // Columns may also be { name } objects.
  const objCols = fxIndex();
  objCols.columns = objCols.columns.map((name) => ({ name, unit: "" }));
  assert.deepEqual(v2.indexProblems(objCols), []);
  const bad = fxIndex();
  bad.schema = 1;
  bad.columns = bad.columns.filter((c) => c !== "parallax_mas");
  bad.tiles[0].sha256 = "nope";
  bad.tiles[1].file = "../escape.json";
  const p = v2.indexProblems(bad);
  for (const want of [/schema 1/, /parallax_mas missing/, /tile 0 malformed/, /tile 1/])
    assert.ok(
      p.some((x) => want.test(x)),
      `${want} in ${p}`,
    );
  assert.throws(() => v2.parseIndex(bad), /invalid/);
  assert.deepEqual(
    v2.nearestFirst([{ minPc: 10 }, { minPc: 0 }, { minPc: 5 }]).map((t) => t.minPc),
    [0, 5, 10],
  );
});

test("v2 derived values: 1/ϖ distance, absolute G and xyz (hand-computed)", () => {
  const tile = { file: "t.json", minPc: 0, maxPc: 25, count: 2, sha256: "0".repeat(64) };
  const rows = v2.decodeTile(
    [
      ["A", 0, 0, 100, 1, 0, 0, 10, null, null, null],
      ["B", 90, 30, 200, 4, 1, 2, 10, 1.2, -5, null],
    ],
    tile,
    0,
    v2.V2_COLUMNS,
    v2.indexMatcher([]),
  );
  // A: d = 1000/100 = 10 pc, σd = 10 · 1/100 = 0.1 pc, M = 10 + 5 log10(100/100) = 10.
  near(rows[0].pc, 10, 1e-12, "d");
  near(rows[0].pcError, 0.1, 1e-12, "σd");
  near(rows[0].absG, 10, 1e-12, "M");
  near(rows[0].xyzPc[0], 10, 1e-12, "x");
  // B: d = 5 pc, M = 10 + 5 log10(2) = 11.50515; x, y, z = 0, 5 cos30°, 5 sin30° = 0, 4.33013, 2.5.
  near(rows[1].absG, 11.50515, 1e-5, "M(B)");
  near(rows[1].xyzPc[0], 0, 1e-12, "x(B)");
  near(rows[1].xyzPc[1], 4.330127, 1e-6, "y(B)");
  near(rows[1].xyzPc[2], 2.5, 1e-12, "z(B)");
  assert.equal(rows[1].bpRp, 1.2);
  assert.equal(rows[0].indexId, null);
  assert.equal(v2.membershipLabel(rows[0]), "Gaia only");
});

test("v2 tiles: fixture decodes; bad rows, wrong shell and wrong counts fail visibly", () => {
  const idx = v2.parseIndex(fxIndex());
  const match = v2.indexMatcher(indexRows());
  let total = 0;
  let matched = 0;
  idx.tiles.forEach((t, i) => {
    const rows = v2.decodeTile(fxJson(t.file), t, i, idx.columns, match);
    assert.equal(rows.length, t.count);
    for (const r of rows) assert.ok(r.pc >= t.minPc && r.pc <= t.maxPc);
    total += rows.length;
    matched += rows.filter((r) => r.indexId !== null).length;
  });
  assert.equal(total, fixture.rows);
  assert.equal(matched, indexRows().length, "every index row matched by name");
  const t0 = idx.tiles[0];
  const good = fxJson(t0.file);
  const wrongShell = structuredClone(good);
  wrongShell.rows[0][3] = 50; // 20 pc, outside 0–5
  assert.throws(() => v2.decodeTile(wrongShell, t0, 0, idx.columns, match), /outside 0–5 pc/);
  const nonFinite = structuredClone(good);
  nonFinite.rows[1][7] = "bright";
  assert.throws(() => v2.decodeTile(nonFinite, t0, 0, idx.columns, match), /phot_g_mean_mag/);
  const short = structuredClone(good);
  short.rows.pop();
  assert.throws(() => v2.decodeTile(short, t0, 0, idx.columns, match), /index says/);
  // A bare array of rows is accepted too (the contract does not fix the tile wrapper).
  assert.equal(v2.decodeTile(good.rows, t0, 0, idx.columns, match).length, t0.count);
});

test("v2 matching: source_id first, then exact index name; verified flag follows the index", () => {
  const rows = indexRows();
  const proxima = rows.find((r) => r.id === "proxima-centauri");
  const match = v2.indexMatcher(rows);
  assert.equal(match(proxima.verification.gaiaDr3SourceId, null)?.id, "proxima-centauri");
  // TASK-0094: a companion-parallax record does not match its companion's source.
  assert.equal(match("2947050466531873024", null), null);
  assert.equal(match("FIXTURE-1", "Sirius A")?.id, "sirius");
  assert.equal(match("FIXTURE-1", null), null);
  const filter = (membership, shells = [0, 1, 2, 3, 4]) => ({
    shells: new Set(shells),
    membership,
  });
  const r = { shell: 2, indexId: null, verified: false, member: null };
  assert.ok(v2.passes(r, filter("all")));
  assert.ok(v2.passes(r, filter("gaia")));
  assert.ok(!v2.passes(r, filter("verified")));
  assert.ok(!v2.passes(r, filter("all", [0, 1])));
  assert.ok(v2.passes({ shell: 0, indexId: "sirius", verified: true }, filter("verified")));
});

test("v2 loader: absent index, nearest-first tiles, sha256 and duplicate failures", async () => {
  const serve =
    (files, log = []) =>
    async (url) => {
      const name = url.split("/").pop();
      log.push(name);
      const body = files.get(name);
      return body === undefined
        ? new Response("not found", { status: 404 })
        : new Response(body, { status: 200 });
    };
  const run = async (files, log) => {
    const events = [];
    await v2.loadCatalogV2(
      "/data/stars-v2/",
      indexRows(),
      (e) => events.push(e),
      undefined,
      serve(files, log),
    );
    return events;
  };
  assert.deepEqual(
    (await run(new Map())).map((e) => e.kind),
    ["absent"],
  );
  // The SPA fallback page answers 200 with HTML: still "absent", not a JSON error.
  const html = await run(new Map([["index.json", "<!doctype html><html></html>"]]));
  assert.deepEqual(
    html.map((e) => e.kind),
    ["absent"],
  );
  const log = [];
  const ok = await run(fixture.files, log);
  assert.deepEqual(log, ["index.json", ...v2.nearestFirst(fxIndex().tiles).map((t) => t.file)]);
  assert.equal(ok.filter((e) => e.kind === "tile").length, 5);
  assert.equal(ok.at(-1).kind, "done");
  assert.ok(
    ok.filter((e) => e.kind === "tile").every((e) => e.checked),
    "sha256 checked",
  );
  assert.equal(ok[0].total, fixture.rows);
  // Tampered tile: sha256 mismatch is reported, the other tiles still load.
  const tampered = new Map(fixture.files);
  tampered.set("shell-5-10.json", tampered.get("shell-5-10.json").replace("FIXTURE-", "FIXTURF-"));
  const t = await run(tampered);
  const err = t.find((e) => e.kind === "tile-error");
  assert.match(err.message, /shell-5-10\.json: sha256/);
  assert.equal(t.filter((e) => e.kind === "tile").length, 4);
  // A source_id repeated in a later tile (with a correct sha256) is reported for that tile.
  const dup = new Map(fixture.files);
  const near5 = JSON.parse(dup.get("shell-0-5.json"));
  const far = JSON.parse(dup.get("shell-5-10.json"));
  far.rows[0][0] = near5.rows[0][0];
  const farText = JSON.stringify(far);
  dup.set("shell-5-10.json", farText);
  const idx = fxIndex();
  idx.tiles.find((x) => x.file === "shell-5-10.json").sha256 = createHash("sha256")
    .update(farText)
    .digest("hex");
  dup.set("index.json", JSON.stringify(idx));
  const d = await run(dup);
  assert.match(d.find((e) => e.kind === "tile-error").message, /duplicate source_id/);
});

test("v2 LOD: brighter and nearer points are larger; faint distant ones are culled", () => {
  assert.ok(v2.lodSizePx(2, 10) > v2.lodSizePx(12, 10));
  assert.ok(v2.lodSizePx(12, 5) > v2.lodSizePx(12, 50));
  assert.ok(v2.lodSizePx(-30, 0.001) <= 10);
  // An M dwarf (M_G 12) stays visible across the 25 pc view; a brown dwarf (M_G 18) at 40 pc is culled.
  assert.ok(v2.lodSizePx(12, 40) >= v2.LOD_MIN_PX);
  assert.ok(v2.lodSizePx(18, 40) < v2.LOD_MIN_PX);
});

test("SECURITY-0087 L2: non-string display fields are rejected; parsed copies are detached", () => {
  const bad = copy();
  bad.rows[0].aliases = [{ toString: null }];
  bad.rows[1].system = { toString: null };
  bad.epoch = ["x"];
  const p = catalogProblems(bad);
  assert.ok(
    p.some((x) => /every alias must be a string/.test(x)),
    p.join("; "),
  );
  assert.ok(
    p.some((x) => /system must be a string or null/.test(x)),
    p.join("; "),
  );
  assert.ok(
    p.some((x) => /epoch missing/.test(x)),
    p.join("; "),
  );
  assert.throws(() => parseCatalog(bad), /invalid/);
  // Detached: mutating the input after parsing does not change the parsed catalogue.
  const input = copy();
  const cat = parseCatalog(input);
  input.rows[0].name = "changed";
  input.rows[0].aliases.push("x");
  assert.notEqual(cat.rows[0].name, "changed");
  assert.ok(!cat.rows[0].aliases.includes("x"));
  // v2: a name or source_id that is not a string fails the tile; the index copy is detached.
  const tile = { file: "t.json", minPc: 0, maxPc: 25, count: 1, sha256: "0".repeat(64) };
  const decode = (row) => v2.decodeTile([row], tile, 0, v2.V2_COLUMNS, v2.indexMatcher([]));
  assert.throws(
    () => decode(["A", 0, 0, 100, 1, 0, 0, 10, null, null, { toString: null }]),
    /bad name/,
  );
  assert.throws(
    () => decode([{ toString: null }, 0, 0, 100, 1, 0, 0, 10, null, null, null]),
    /source_id/,
  );
  const rawIndex = fxIndex();
  const idx = v2.parseIndex(rawIndex);
  rawIndex.tiles[0].file = "changed.json";
  assert.notEqual(idx.tiles[0].file, "changed.json");
});

test("v2 real data (TASK-0083), when present: every tile decodes under the view's checks", () => {
  const base = new URL("../../apps/web/public/data/stars-v2/", import.meta.url);
  let index;
  try {
    index = JSON.parse(readFileSync(new URL("index.json", base), "utf8"));
  } catch {
    return; // not in this checkout: the page shows the 53-row view (see stars-v2.mjs)
  }
  const idx = v2.parseIndex(index);
  const match = v2.indexMatcher(indexRows());
  let rows = 0;
  let verified = 0;
  const seen = new Set();
  idx.tiles.forEach((t, i) => {
    const text = readFileSync(new URL(t.file, base));
    assert.equal(createHash("sha256").update(text).digest("hex"), t.sha256, t.file);
    for (const r of v2.decodeTile(JSON.parse(text), t, i, idx.columns, match)) {
      assert.ok(!seen.has(r.sourceId), `duplicate ${r.sourceId}`);
      seen.add(r.sourceId);
      rows++;
      if (r.verified) verified++;
    }
  });
  assert.equal(
    rows,
    idx.tiles.reduce((n, t) => n + t.count, 0),
  );
  const indexVerified = indexRows().filter((r) => r.verification.status === "verified").length;
  assert.equal(verified, indexVerified, "every verified index system found by source_id");
  assert.match(idx.licence, /Credit: ESA, Gaia DPAC|ESA, Gaia DPAC/);
});

// ---------- TASK-0094: CLAUDE-0092 L1, L2, L3, L5 ----------

test("L1: sorting by name puts unnamed Gaia rows last in both directions", () => {
  const rows = [
    { name: null, sourceId: "5853", pc: 1 },
    { name: "Barnard's Star", sourceId: "4472", pc: 1.8 },
    { name: null, sourceId: "1002", pc: 3 },
    { name: "61 Cygni B", sourceId: "1872", pc: 3.5 },
  ];
  const order = (dir) =>
    [...rows].sort((a, b) => v2.compareGaiaRows(a, b, { key: "name", dir })).map((r) => r.sourceId);
  // Unnamed rows tie, so they follow distance (then source_id) in either direction.
  assert.deepEqual(order(1), ["1872", "4472", "5853", "1002"]);
  assert.deepEqual(order(-1), ["4472", "1872", "5853", "1002"]);
});

test("L2: a name-only match is never verified; a source_id repeated in one tile fails", () => {
  const tile = { file: "t.json", minPc: 0, maxPc: 5, count: 1, sha256: "0".repeat(64) };
  const match = v2.indexMatcher(indexRows());
  const [row] = v2.decodeTile(
    [["1234", 217.4, -62.7, 768.0665, 0.05, 0, 0, 9, 3.8, null, "Proxima Centauri"]],
    tile,
    0,
    v2.V2_COLUMNS,
    match,
  );
  assert.equal(row.indexId, "proxima-centauri");
  assert.equal(row.verified, false);
  assert.notEqual(v2.membershipLabel(row), "Verified index system");
  const dup = ["999", 10, 10, 300, 0.05, 0, 0, 9, 2, null, null];
  assert.throws(
    () => v2.decodeTile([dup, [...dup]], { ...tile, count: 2 }, 0, v2.V2_COLUMNS, match),
    /duplicate source_id 999/,
  );
});

const realTiles = () => {
  const base = new URL("../../apps/web/public/data/stars-v2/", import.meta.url);
  const idx = v2.parseIndex(JSON.parse(readFileSync(new URL("index.json", base), "utf8")));
  const rows53 = indexRows();
  const match = v2.indexMatcher(rows53);
  const member = v2.memberFinder(rows53);
  return idx.tiles.flatMap((t, i) =>
    v2.decodeTile(
      JSON.parse(readFileSync(new URL(t.file, base), "utf8")),
      t,
      i,
      idx.columns,
      match,
      member,
    ),
  );
};

test("L3: index-system members are labelled as members, not 'Gaia only'", () => {
  const rows = realTiles();
  const by = new Map(rows.map((r) => [r.sourceId, r]));
  const all = { shells: new Set([0, 1, 2, 3, 4]), membership: "all" };
  const only = (membership) => ({ ...all, membership });
  // Members identified by the corrected verification records (photometry, TASK-0094).
  const cases = [
    ["1872046609345556480", "61 Cygni", "61 Cygni A"],
    ["1872046574983497216", "61 Cygni", "61 Cygni B"],
    ["2947050466531873024", "Sirius", "Sirius B"],
    ["2079073928612821760", "GJ 1245", "GJ 1245 B (G 208-45)"],
    // Members by position and parallax only (component not identified).
    ["5140693571158946048", "Gliese 65", null],
    ["5140693571158739840", "Gliese 65", null],
    ["2154880616774131712", "Struve 2398", null],
    ["385334196532776576", "Groombridge 34", null],
    ["6412596012146801152", "Epsilon Indi", null],
    ["3902874650602495232", "Wolf 424", null],
    ["778947608243864320", "Gliese 412", null],
  ];
  for (const [id, system, component] of cases) {
    const r = by.get(id);
    assert.ok(r, `${id} missing`);
    assert.equal(r.indexId, null, id);
    assert.equal(r.member?.system, system, id);
    assert.equal(r.member?.component ?? null, component, id);
    assert.ok(!v2.passes(r, only("gaia")), `${id} counted as Gaia only`);
    assert.ok(v2.passes(r, only("members")), `${id} not in the members filter`);
    assert.match(v2.membershipLabel(r), new RegExp(`${system} system`));
  }
  const members = rows.filter((r) => r.member !== null).map((r) => r.sourceId);
  assert.deepEqual(members.sort(), cases.map((c) => c[0]).sort(), "unexpected members");
  assert.equal(rows.filter((r) => r.verified).length, 39);
  assert.equal(v2.membershipLabel(by.get("5853498713190525696")), "Verified index system");
  assert.equal(v2.membershipLabel(rows.find((r) => r.indexId === null && !r.member)), "Gaia only");
});

test("L5: a rejected index.json request is an error with its reason, not 'absent'", async () => {
  const events = [];
  await v2.loadCatalogV2(
    "/data/stars-v2/",
    indexRows(),
    (e) => events.push(e),
    undefined,
    async () => {
      throw new TypeError("Failed to fetch");
    },
  );
  assert.deepEqual(
    events.map((e) => e.kind),
    ["error"],
  );
  assert.match(events[0].message, /index\.json could not be requested.*Failed to fetch/);
});
