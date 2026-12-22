// Nearby-star catalogue and geometry in Node, no browser (TASK-0046).
// Run: node tests/e2e/stars-unit.mjs
import "./ts-hooks.mjs";
import assert from "node:assert/strict";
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
  assert.match(cat.sources["gaia-dr3"].licence, /CC BY-SA 3\.0 IGO/);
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

test("verified sample: at least 10 rows, each matching the archive transcription", () => {
  const cat = parseCatalog(raw);
  const verified = cat.rows.filter((r) => r.verification.status === "verified");
  assert.ok(verified.length >= 10, `${verified.length} verified`);
  assert.equal(verified.length, ARCHIVE.length, "verified rows and archive transcription differ");
  const byId = new Map(ARCHIVE.map((a) => [a[0], a]));
  for (const r of verified) {
    const a = byId.get(r.id);
    assert.ok(a, `${r.name} is marked verified but is not in the archive transcription`);
    assert.equal(r.verification.gaiaDr3SourceId, a[1], `${r.name} source_id`);
    near(r.parallaxMas, a[2], 5e-5, `${r.name} parallax`);
    near(r.parallaxErrorMas, a[3], 5e-5, `${r.name} parallax error`);
    assert.equal(r.parallaxSource, "gaia-dr3");
    // J2000 position within 0.06° of Gaia's epoch-2016 position (proper motion over 16 yr is at
    // most ~0.046°, Barnard's Star; Gaia positions were read rounded to 0.01°).
    const dRa =
      Math.abs(((r.raDeg - r.verification.gaiaRaDeg2016 + 540) % 360) - 180) *
      Math.cos((r.decDeg * Math.PI) / 180);
    assert.ok(dRa < 0.06, `${r.name} RA offset ${dRa}°`);
    assert.ok(Math.abs(r.decDeg - r.verification.gaiaDecDeg2016) < 0.06, `${r.name} Dec offset`);
    assert.equal(sourceLabel(r), "Gaia DR3 (checked)");
  }
  for (const r of cat.rows.filter((x) => x.verification.status === "unverified")) {
    assert.match(sourceLabel(r), /unverified/, `${r.name} must be labelled unverified`);
    assert.ok(!byId.has(r.id), `${r.name} is in the transcription but marked unverified`);
  }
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
