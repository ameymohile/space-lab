// relativity-unit gate (TASK-0041, ADR-0003). Loads the real apps/web/public/lab.wasm in Node and
// checks (1) the TS mirrors in apps/web/src/relativity/mirror.ts against the rel_* exports on
// seeded (β, cos θ) points at 1e-6 relative, (2) the deflection table built by
// apps/web/src/relativity/worker.ts: bounds, monotonicity, the weak-field limit α → 2r_s/b and
// the documented interpolation error, (3) the worker request handler and (4) the TASK-0076 Kerr
// view (worker.ts kerrView) against direct calls to the wasm-v1.14 kerr_* exports, and (5) the
// TASK-0082 kerrImage request and image colouring against a TEST-ONLY kerr_ray mock
// (kerr-ray-mock.mjs, "MOCK: replace with wasm") until TASK-0081's wasm-v1.15 export lands.
// Prints "SKIPPED: ..." and exits 0 if lab.wasm has not been built (npm run build:wasm).
// Run: node tests/e2e/relativity-unit.mjs [--report]
import "./ts-hooks.mjs";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const wasmPath = fileURLToPath(new URL("../../apps/web/public/lab.wasm", import.meta.url));
if (!existsSync(wasmPath)) {
  console.log(`SKIPPED: ${wasmPath} not found. Run npm run build:wasm first.`);
  process.exit(0);
}

const mirror = await import("../../apps/web/src/relativity/mirror.ts");
const worker = await import("../../apps/web/src/relativity/worker.ts");
const { asRelExports, buildDeflectionTable, createRelRuntime, DEFLECTION_TABLE } = worker;

const loadExports = async () =>
  (await WebAssembly.instantiate(readFileSync(wasmPath), {})).instance.exports;
const rel = asRelExports(await loadExports());
const REPORT = process.argv.includes("--report");

const MIRROR_TOLERANCE = 1e-6;
const POINTS = 4000;

/** xorshift64* (same generator family as the Rust tests), seeded, in [0, 1). */
function rng(seed) {
  let s = BigInt(seed);
  const mask = (1n << 64n) - 1n;
  return () => {
    s ^= s >> 12n;
    s ^= (s << 25n) & mask;
    s ^= s >> 27n;
    const out = (s * 0x2545f4914f6cdd1dn) & mask;
    return Number(out >> 11n) / 2 ** 53;
  };
}

/** Seeded (β, cos θ): uniform, near ±1 in β (1 − 10^-k, k up to 12), and exact edges in cos θ. */
function points(n) {
  const r = rng(0x5eed0041n);
  const out = [];
  for (let i = 0; i < n; i += 1) {
    const sign = r() < 0.5 ? -1 : 1;
    const beta = i % 3 === 0 ? sign * (1 - 10 ** -(1 + 11 * r())) : sign * r();
    const edge = [-1, 0, 1][i % 3];
    const cos = i % 10 === 0 ? edge : 2 * r() - 1;
    out.push([beta, cos]);
  }
  return out;
}

function agree(name, actual, expected, where) {
  if (Number.isNaN(expected)) {
    assert.ok(Number.isNaN(actual), `${name}${where}: mirror ${actual}, export NaN`);
    return 0;
  }
  const err = actual === expected ? 0 : Math.abs(actual - expected) / Math.abs(expected);
  assert.ok(err <= MIRROR_TOLERANCE, `${name}${where}: mirror ${actual}, export ${expected}`);
  return err;
}

test(`mirrors match the rel_* exports on ${POINTS} seeded points at 1e-6 relative`, () => {
  let worst = 0;
  for (const [beta, cos] of points(POINTS)) {
    const where = `(${beta}, ${cos})`;
    worst = Math.max(
      worst,
      agree("lorentz", mirror.lorentz(beta), rel.rel_lorentz(beta), where),
      agree("doppler", mirror.doppler(beta, cos), rel.rel_doppler(beta, cos), where),
      agree(
        "aberrationCos",
        mirror.aberrationCos(beta, cos),
        rel.rel_aberration_cos(beta, cos),
        where,
      ),
    );
  }
  if (REPORT) console.log(`worst mirror relative difference: ${worst}`);
});

test("mirrors return NaN exactly where the exports do", () => {
  const bad = [
    [1, 0],
    [-1, 0.5],
    [1.5, 0],
    [Number.NaN, 0],
    [Number.POSITIVE_INFINITY, 0],
    [0.5, 1.0000001],
    [0.5, -2],
    [0.5, Number.NaN],
  ];
  for (const [beta, cos] of bad) {
    assert.equal(Number.isNaN(rel.rel_doppler(beta, cos)), true, `export doppler(${beta}, ${cos})`);
    agree("lorentz", mirror.lorentz(beta), rel.rel_lorentz(beta), `(${beta})`);
    agree("doppler", mirror.doppler(beta, cos), rel.rel_doppler(beta, cos), `(${beta}, ${cos})`);
    agree(
      "aberrationCos",
      mirror.aberrationCos(beta, cos),
      rel.rel_aberration_cos(beta, cos),
      `(${beta}, ${cos})`,
    );
  }
});

test("GLSL_SR defines the three shader twins", () => {
  for (const fn of ["relLorentz", "relDoppler", "relAberrationCos"]) {
    assert.match(mirror.GLSL_SR, new RegExp(`float ${fn}\\(`));
  }
});

const SUN_RS = rel.rel_schwarzschild_radius(1.3271244004127942e20);

for (const rs of [1, SUN_RS, 1.2e10]) {
  test(`deflection table (r_s = ${rs} m, ${DEFLECTION_TABLE.defaultSamples} samples)`, () => {
    const n = DEFLECTION_TABLE.defaultSamples;
    const t = buildDeflectionTable(rel, rs, n);
    assert.equal(t.bOverBc.length, n);
    assert.equal(t.bOverBc[0], 1 + 1e-6);
    assert.equal(t.bOverBc[n - 1], 1e4);
    const bc = rel.rel_critical_b(rs);
    for (let i = 0; i < n; i += 1) {
      assert.ok(Number.isFinite(t.alphaRad[i]) && t.alphaRad[i] > 0, `alpha[${i}]`);
      assert.ok(t.errorRad[i] >= 0 && t.errorRad[i] < 1e-6, `error[${i}] = ${t.errorRad[i]}`);
      if (i > 0) {
        assert.ok(t.bOverBc[i] > t.bOverBc[i - 1], `b not increasing at ${i}`);
        assert.ok(t.alphaRad[i] < t.alphaRad[i - 1], `alpha not decreasing at ${i}`);
      }
    }
    // Near b_c: α(1 + 1e-6) = 13.42 rad (RELATIVITY.md, divergence check).
    assert.ok(Math.abs(t.alphaRad[0] - 13.42) < 0.01, `alpha at 1+1e-6: ${t.alphaRad[0]}`);
    // Weak field: α → 2r_s/b. Checked as a positive excess α/(2r_s/b) − 1 below 2r_s/b that falls
    // with b (the same bound as the Rust weak-field test), over the last 40 samples.
    let lastRatio = Number.POSITIVE_INFINITY;
    for (let i = n - 40; i < n; i += 1) {
      const b = t.bOverBc[i] * bc;
      const ratio = t.alphaRad[i] / ((2 * rs) / b) - 1;
      assert.ok(
        ratio > 0 && ratio < (2 * rs) / b,
        `weak-field ratio ${ratio} at b = ${b / rs} r_s`,
      );
      assert.ok(ratio < lastRatio, "weak-field ratio not falling");
      lastRatio = ratio;
    }
    // α is a function of b/r_s only, so the table is the same for every r_s.
    const unit = buildDeflectionTable(rel, 1, n);
    for (let i = 0; i < n; i += 1) {
      const diff = Math.abs(t.alphaRad[i] - unit.alphaRad[i]);
      assert.ok(diff <= 1e-9 * unit.alphaRad[i] + 1e-12, `scale invariance at ${i}`);
    }
  });
}

/**
 * Linear interpolation error at every midpoint (in u = ln(b/b_c − 1)) of the default table,
 * against a fresh trace. Two schemes: α linear in u (what a texture with linear filtering does
 * when its coordinate is u), and ln α linear in u. The bounds are the measured values rounded up;
 * RELATIVITY.md quotes the measured numbers.
 */
test("interpolation error of the default table is within the documented bounds", () => {
  const n = DEFLECTION_TABLE.defaultSamples;
  const t = buildDeflectionTable(rel, 1, n);
  const bc = rel.rel_critical_b(1);
  let linAbs = 0;
  let linRel = 0;
  let logRel = 0;
  for (let i = 0; i + 1 < n; i += 1) {
    const u0 = Math.log(t.bOverBc[i] - 1);
    const u1 = Math.log(t.bOverBc[i + 1] - 1);
    const x = 1 + Math.exp(0.5 * (u0 + u1));
    const truth = rel.rel_deflection(1, x * bc);
    const lin = 0.5 * (t.alphaRad[i] + t.alphaRad[i + 1]);
    const log = Math.exp(0.5 * (Math.log(t.alphaRad[i]) + Math.log(t.alphaRad[i + 1])));
    linAbs = Math.max(linAbs, Math.abs(lin - truth));
    linRel = Math.max(linRel, Math.abs(lin - truth) / truth);
    logRel = Math.max(logRel, Math.abs(log - truth) / truth);
  }
  if (REPORT) {
    console.log(`alpha linear in u: max abs ${linAbs} rad, max rel ${linRel}`);
    console.log(`ln alpha linear in u: max rel ${logRel}`);
  }
  assert.ok(linRel < 3e-4, `alpha-linear relative error ${linRel}`);
  assert.ok(linAbs < 1e-4, `alpha-linear absolute error ${linAbs}`);
  assert.ok(logRel < 1e-4, `ln-alpha relative error ${logRel}`);
});

test("worker runtime answers every relativity-ui-v1 request and rejects bad input readably", async () => {
  const replies = [];
  const handle = createRelRuntime({
    load: loadExports,
    post: (reply, transfer) => replies.push({ reply, transfer }),
  });
  const last = () => replies.at(-1);

  await handle({ id: 1, op: "clock", rsM: 1, rM: 4 });
  assert.equal(last().reply.ok, false, "requests before init are refused");

  await handle({ id: 2, op: "init" });
  assert.deepEqual(last().reply, { id: 2, ok: true, value: null });

  await handle({ id: 3, op: "deflectionTable", rsM: 1, samples: 512 });
  assert.equal(last().reply.ok, true);
  assert.equal(last().reply.value.alphaRad.length, 512);
  assert.equal(last().transfer.length, 3);

  await handle({ id: 4, op: "clock", rsM: 1, rM: 4 });
  assert.equal(last().reply.value.staticRate, rel.rel_static_rate(1, 4));
  assert.equal(last().reply.value.orbitRate, rel.rel_orbit_rate(1, 4));
  assert.equal(last().reply.value.redshift, rel.rel_redshift(1, 4));
  await handle({ id: 5, op: "clock", rsM: 1, rM: 1.2 });
  assert.equal(last().reply.value.orbitRate, null, "no circular orbit inside the photon sphere");
  await handle({ id: 6, op: "clock", rsM: 1, rM: 0.5 });
  assert.equal(last().reply.ok, false);
  assert.match(last().reply.message, /event horizon/);

  await handle({ id: 7, op: "tidal", gm: 1e20, rM: 1e6, lengthM: 2 });
  assert.equal(last().reply.value, rel.rel_radial_tidal(1e20, 1e6, 2));
  await handle({ id: 8, op: "spaghettificationRadius", gm: 1e20, lengthM: 2, maxAccel: 100 });
  assert.equal(last().reply.value, rel.rel_spaghettification_radius(1e20, 2, 100));
  await handle({ id: 9, op: "landmarks", rsM: 2 });
  assert.deepEqual(last().reply.value, {
    rsM: 2,
    photonSphereM: 3,
    iscoM: 6,
    criticalBM: rel.rel_critical_b(2),
  });

  for (const [id, req] of [
    [10, { op: "deflectionTable", rsM: -1, samples: 512 }],
    [11, { op: "deflectionTable", rsM: 1, samples: 1 }],
    [12, { op: "deflectionTable", rsM: 1, samples: 1.5 }],
    [13, { op: "tidal", gm: 1e20, rM: 0, lengthM: 2 }],
    [14, { op: "spaghettificationRadius", gm: 1e20, lengthM: 2, maxAccel: Number.NaN }],
    [15, { op: "landmarks", rsM: 0 }],
  ]) {
    await handle({ id, ...req });
    assert.equal(last().reply.ok, false, `${req.op} should reject`);
    assert.equal(last().reply.id, id);
    assert.match(last().reply.message, /^[A-Z].*\.$/, "a readable sentence");
  }
});

test("a lab.wasm without the v1.8 exports is refused by name", async () => {
  const replies = [];
  const handle = createRelRuntime({
    load: async () => ({ memory: new WebAssembly.Memory({ initial: 1 }) }),
    post: (reply) => replies.push(reply),
  });
  await handle({ id: 1, op: "init" });
  assert.equal(replies[0].ok, false);
  assert.match(replies[0].message, /rel_deflection/);
});

// ---------- TASK-0076: Kerr view ----------
const { asKerrExports } = await import("../../apps/web/src/sim/abi.ts");
const { kerrView, KERR_LIMITS } = worker;
const kerr = asKerrExports(await loadExports());

test("kerrView returns exactly what the kerr_* exports return", () => {
  const gm = 1.327e21; // about 10 GM_sun
  const m = rel.rel_schwarzschild_radius(gm) / 2;
  const eq = Math.PI / 2;
  for (const spin of [0, 0.5, 0.9, KERR_LIMITS.maxSpin]) {
    for (const inc of [0, Math.PI / 3, eq]) {
      const v = kerrView(rel, kerr, gm, spin, inc, 6 * m, 64);
      assert.equal(v.unitM, m);
      assert.equal(v.outerHorizonM, kerr.kerr_outer_horizon(gm, spin));
      assert.equal(v.innerHorizonM, kerr.kerr_inner_horizon(gm, spin));
      assert.equal(v.ergosphereM, kerr.kerr_ergosphere(gm, spin, eq));
      assert.equal(v.photonProM, kerr.kerr_photon_orbit(gm, spin, 1));
      assert.equal(v.photonRetroM, kerr.kerr_photon_orbit(gm, spin, -1));
      assert.equal(v.iscoProM, kerr.kerr_isco(gm, spin, 1));
      assert.equal(v.iscoRetroM, kerr.kerr_isco(gm, spin, -1));
      assert.equal(v.efficiencyPro, kerr.kerr_efficiency(spin, 1));
      assert.equal(v.efficiencyRetro, kerr.kerr_efficiency(spin, -1));
      assert.equal(v.frameDraggingRadS, kerr.kerr_frame_dragging(gm, spin, 6 * m, eq));
      assert.equal(v.schwarzschildShadowM, rel.rel_critical_b(2 * m));
      assert.equal(v.shadowAlphaM.length, 64);
      for (let j = 0; j < 64; j++) {
        assert.equal(v.shadowAlphaM[j], kerr.kerr_shadow(gm, spin, inc, 64, j, 0));
        assert.equal(v.shadowBetaM[j], kerr.kerr_shadow(gm, spin, inc, 64, j, 1));
      }
    }
  }
});

test("kerrView at a* = 0 is Schwarzschild: ISCO 6, photon 3, shadow circle sqrt 27", () => {
  const gm = 1e20;
  const m = rel.rel_schwarzschild_radius(gm) / 2;
  const v = kerrView(rel, kerr, gm, 0, Math.PI / 2, 10 * m, 256);
  const close = (a, b, what) => assert.ok(Math.abs(a - b) <= 1e-12 * Math.abs(b), `${what} ${a}`);
  close(v.iscoProM / m, 6, "ISCO pro");
  close(v.iscoRetroM / m, 6, "ISCO retro");
  close(v.photonProM / m, 3, "photon pro");
  close(v.outerHorizonM / m, 2, "horizon");
  assert.equal(v.innerHorizonM, 0);
  assert.equal(v.frameDraggingRadS, 0);
  for (let j = 0; j < 256; j++) {
    close(Math.hypot(v.shadowAlphaM[j], v.shadowBetaM[j]) / m, Math.sqrt(27), `radius ${j}`);
  }
});

test("kerrView reports inside-horizon dragging as null and rejects bad input readably", () => {
  const gm = 1e20;
  const m = rel.rel_schwarzschild_radius(gm) / 2;
  assert.equal(kerrView(rel, kerr, gm, 0, 0, 1.5 * m, 16).frameDraggingRadS, null);
  assert.equal(
    kerrView(rel, kerr, gm, 0.5, 0, kerr.kerr_outer_horizon(gm, 0.5), 16).frameDraggingRadS,
    null,
  );
  for (const args of [
    [0, 0.5, 0, m, 16],
    [gm, -0.1, 0, m, 16],
    [gm, 0.999, 0, m, 16],
    [gm, 0.5, -0.1, m, 16],
    [gm, 0.5, Math.PI / 2 + 1e-9, m, 16],
    [gm, 0.5, 0, 0, 16],
    [gm, 0.5, 0, m, 2],
    [gm, 0.5, 0, m, 16.5],
    [gm, Number.NaN, 0, m, 16],
  ]) {
    assert.throws(() => kerrView(rel, kerr, ...args), /^Error: [A-Z].*\.$/, String(args));
  }
});

test("worker runtime answers the kerr request and transfers the shadow buffers", async () => {
  const replies = [];
  const handle = createRelRuntime({
    load: loadExports,
    post: (reply, transfer) => replies.push({ reply, transfer }),
  });
  await handle({ id: 1, op: "init" });
  const req = { op: "kerr", gm: 1e20, spin: 0.9, inclinationRad: 1, dragRadiusM: 1e4, points: 32 };
  await handle({ id: 2, ...req });
  const { reply, transfer } = replies.at(-1);
  assert.equal(reply.ok, true, reply.message);
  assert.equal(transfer.length, 2);
  assert.equal(reply.value.iscoProM, kerr.kerr_isco(1e20, 0.9, 1));
  await handle({ id: 3, ...req, spin: 1 });
  assert.equal(replies.at(-1).reply.ok, false);
  assert.match(replies.at(-1).reply.message, /0\.998/);
});

test("a lab.wasm without the v1.14 exports fails only the kerr request, by name", async () => {
  const replies = [];
  const full = await loadExports();
  const partial = Object.fromEntries(
    Object.entries(full).filter(([name]) => name !== "kerr_shadow"),
  );
  const handle = createRelRuntime({ load: async () => partial, post: (r) => replies.push(r) });
  await handle({ id: 1, op: "init" });
  assert.equal(replies[0].ok, true);
  await handle({
    id: 2,
    op: "kerr",
    gm: 1e20,
    spin: 0.5,
    inclinationRad: 1,
    dragRadiusM: 1e4,
    points: 8,
  });
  assert.equal(replies[1].ok, false);
  assert.match(replies[1].message, /kerr_shadow/);
});

// ---------- TASK-0082: kerrImage (against the kerr_ray MOCK) ----------
// Uses lab.wasm's own kerr_ray when it has one (wasm-v1.15, TASK-0081). Only a lab.wasm without it
// falls back to the TEST-ONLY mock (MOCK: replace with wasm; delete kerr-ray-mock.mjs and this
// fallback once every lab.wasm has kerr_ray).
const { withKerrRayMock } = await import("./kerr-ray-mock.mjs");
const REAL_RAY = typeof (await loadExports()).kerr_ray === "function";
console.log(`kerrImage tests use ${REAL_RAY ? "lab.wasm's kerr_ray" : "the kerr_ray MOCK"}`);
const renderer = await import("../../apps/web/src/relativity/kerrRenderer.ts");
const { NO_KERR_RAY, SUPERSEDED, pixelAlpha, pixelBeta } = worker;
const loadWithRay = REAL_RAY ? loadExports : async () => withKerrRayMock(await loadExports());
/** lab.wasm's exports without kerr_ray, as a wasm-v1.14 engine would have them. */
const loadWithoutRay = async () =>
  Object.fromEntries(Object.entries(await loadExports()).filter(([n]) => n !== "kerr_ray"));
const C2 = 299_792_458 ** 2;
const imgGm = 1.327e21; // 10 M☉
const imgM = imgGm / C2;
const imageReq = (over = {}) => ({
  op: "kerrImage",
  gm: imgGm,
  spin: 0.9,
  inclinationRad: (60 * Math.PI) / 180,
  diskInM: kerr.kerr_isco(imgGm, 0.9, 1),
  diskOutM: 20 * imgM,
  size: 32,
  fovM: 12 * imgM,
  ...over,
});
const runtime = async (load = loadWithRay, extra = {}) => {
  const replies = [];
  const handle = createRelRuntime({
    load,
    post: (reply, transfer) => replies.push({ reply, transfer }),
    ...extra,
  });
  await handle({ id: 1, op: "init" });
  return { handle, replies };
};

test("kerrImage: size² × 4 fields, row-major from the top-left, cell-centred, as kerr_ray says", async () => {
  const { handle, replies } = await runtime();
  const req = imageReq();
  await handle({ id: 2, ...req });
  const { reply, transfer } = replies.at(-1);
  assert.equal(reply.ok, true, reply.message);
  const { size, fovM, fields } = reply.value;
  assert.equal(size, 32);
  assert.equal(fovM, req.fovM);
  assert.ok(fields instanceof Float32Array);
  assert.equal(fields.length, 32 * 32 * 4);
  assert.deepEqual(transfer, [fields.buffer]);
  assert.equal(pixelAlpha(0, 32, 1), -1 + 1 / 32);
  assert.equal(pixelBeta(0, 32, 1), 1 - 1 / 32, "row 0 is the top (beta positive)");
  assert.equal(pixelAlpha(31, 32, 1), 1 - 1 / 32);
  const ray = (await loadWithRay()).kerr_ray;
  const seen = new Set();
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      const a = pixelAlpha(col, size, fovM);
      const b = pixelBeta(row, size, fovM);
      const f = (k) =>
        ray(req.gm, req.spin, req.inclinationRad, a, b, req.diskInM, req.diskOutM, k);
      const at = (row * size + col) * 4;
      const o = f(0);
      seen.add(o);
      assert.equal(fields[at], o);
      const [x, y] = o === 0 ? [f(1), f(2)] : o === 2 ? [f(3), f(4)] : [Number.NaN, Number.NaN];
      assert.ok(Object.is(fields[at + 1], Math.fround(x)), `pixel ${row},${col} field 1`);
      assert.ok(Object.is(fields[at + 2], Math.fround(y)), `pixel ${row},${col} field 2`);
      assert.equal(fields[at + 3], f(5));
    }
  }
  assert.deepEqual([...seen].sort(), [0, 1, 2], "all three outcomes appear at i = 60°");
});

test("kerrImage rejects bad requests with a sentence and accepts diskOutM = 0", async () => {
  const { handle, replies } = await runtime();
  const horizon = kerr.kerr_outer_horizon(imgGm, 0.9);
  const bad = [
    { size: 31 },
    { size: 513 },
    { size: 64.5 },
    { fovM: 0 },
    { fovM: 1001 * imgM },
    { spin: 1 },
    { spin: Number.NaN },
    { inclinationRad: 2 },
    { gm: -1 },
    { diskInM: 20 * imgM },
    { diskInM: horizon },
    { diskOutM: Number.POSITIVE_INFINITY },
    { diskOutM: 0, diskInM: Number.NaN },
  ];
  let id = 10;
  for (const over of bad) {
    await handle({ id: id++, ...imageReq(over) });
    const r = replies.at(-1).reply;
    assert.equal(r.ok, false, JSON.stringify(over));
    assert.match(r.message, /^[A-Z].*\.$/, JSON.stringify(over));
  }
  await handle({ id: id++, ...imageReq({ diskInM: 0, diskOutM: 0 }) });
  const r = replies.at(-1).reply;
  assert.equal(r.ok, true, r.message);
  for (let p = 0; p < r.value.fields.length; p += 4) assert.notEqual(r.value.fields[p], 2);
});

test("a lab.wasm without kerr_ray fails only kerrImage, saying so", async () => {
  const { handle, replies } = await runtime(loadWithoutRay);
  await handle({ id: 2, ...imageReq() });
  assert.equal(replies.at(-1).reply.ok, false);
  assert.equal(replies.at(-1).reply.message, NO_KERR_RAY);
  await handle({
    id: 3,
    op: "kerr",
    gm: 1e20,
    spin: 0.5,
    inclinationRad: 1,
    dragRadiusM: 1e4,
    points: 8,
  });
  assert.equal(replies.at(-1).reply.ok, true);
});

test("a newer kerrImage supersedes one still tracing; other requests are answered meanwhile", async () => {
  // Pause = a macrotask, as in the worker; sliceMs 0 yields after every row.
  const slowLoad = async () => {
    const ex = await loadWithRay();
    const ray = ex.kerr_ray;
    return {
      ...ex,
      kerr_ray: (...args) => {
        const t = performance.now();
        while (performance.now() - t < 0.002);
        return ray(...args);
      },
    };
  };
  const replies = [];
  const handle = createRelRuntime({
    load: slowLoad,
    post: (reply) => replies.push(reply),
    pause: () => new Promise((done) => setTimeout(done, 0)),
  });
  await handle({ id: 1, op: "init" });
  const first = handle({ id: 2, ...imageReq({ size: 64 }) });
  await new Promise((done) => setTimeout(done, 5));
  await handle({ id: 3, op: "landmarks", rsM: 2953 });
  assert.equal(replies.find((r) => r.id === 3)?.ok, true, "landmarks answered during tracing");
  assert.equal(
    replies.find((r) => r.id === 2),
    undefined,
    "image 2 still tracing",
  );
  const second = handle({ id: 4, ...imageReq({ size: 32 }) });
  await Promise.all([first, second]);
  const r2 = replies.find((r) => r.id === 2);
  const r4 = replies.find((r) => r.id === 4);
  assert.equal(r2.ok, false);
  assert.equal(r2.message, SUPERSEDED);
  assert.equal(r4.ok, true, r4.message);
  assert.equal(r4.value.size, 32);
});

test("at a* = 0 the captured pixels fill the √27 circle", async () => {
  const ray = (await loadWithRay()).kerr_ray;
  const size = 64;
  const fov = 8;
  for (let row = 0; row < size; row += 3) {
    for (let col = 0; col < size; col += 3) {
      const a = pixelAlpha(col, size, fov);
      const b = pixelBeta(row, size, fov);
      const r = Math.hypot(a, b);
      if (Math.abs(r - Math.sqrt(27)) < 0.1) continue;
      const o = ray(imgGm, 0, 1, a * imgM, b * imgM, 0, 0, 0);
      assert.equal(o, r < Math.sqrt(27) ? 1 : 0, `(${a}, ${b})`);
    }
  }
});

/** A synthetic grid: captured disc of radius 3 centred at α = c, disk ring 6–9 with g = 1 ∓ k α/9. */
function synthetic({ size = 64, fov = 10, c = 0, k = 0.3, failAt = -1, disk = true } = {}) {
  const fields = new Float32Array(size * size * 4).fill(Number.NaN);
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      const a = pixelAlpha(col, size, fov);
      const b = pixelBeta(row, size, fov);
      const at = (row * size + col) * 4;
      if (row * size + col === failAt) continue;
      const r = Math.hypot(a, b);
      if (Math.hypot(a - c, b) < 3) fields.set([1, Number.NaN, Number.NaN, 0], at);
      else if (disk && r > 6 && r < 9) fields.set([2, r, 1 - (k * a) / 9, r > 8.5 ? 1 : 0], at);
      else fields.set([0, Math.PI / 2 + b / 20, Math.PI + a / 20, 0], at);
    }
  }
  return { fields, size, fov };
}

test("kerrRenderer: black shadow, magenta failures, sky, and statistics", () => {
  const { fields, size, fov } = synthetic({ failAt: 0 });
  const { rgba, stats } = renderer.paintKerrImage(fields, size, fov, 6, 1);
  const px = (row, col) =>
    Array.from(rgba.slice((row * size + col) * 4, (row * size + col) * 4 + 4));
  assert.deepEqual(px(32, 32), [0, 0, 0, 255], "centre is captured: black");
  assert.deepEqual(px(0, 0), [255, 0, 255, 255], "failed ray: magenta");
  assert.equal(stats.counts.failed, 1);
  assert.equal(stats.counts.escaped + stats.counts.captured + stats.counts.disk + 1, size * size);
  const pixel = (2 * fov) / size;
  assert.ok(Math.abs(stats.shadow.right - stats.shadow.left - 6) <= 2 * pixel, "shadow width");
  assert.ok(stats.diskLeft.meanBrightness > stats.diskRight.meanBrightness, "g larger on the left");
  assert.ok(stats.diskLeft.gMax > 1 && stats.diskRight.gMin < 1);
  assert.ok(stats.higherOrder > 0);
  // Disk pixels at α = ∓7: lit, and brighter where g is larger (left).
  const lum = ([r, g, b]) => r + g + b;
  const leftDisk = px(32, Math.round(32 - (7 * size) / (2 * fov)));
  const rightDisk = px(32, Math.round(32 + (7 * size) / (2 * fov)));
  assert.ok(lum(leftDisk) > 150, `left disk pixel ${leftDisk}`);
  assert.ok(lum(leftDisk) > lum(rightDisk), `${leftDisk} vs ${rightDisk}`);
  for (let p = 3; p < rgba.length; p += 4) assert.equal(rgba[p], 255, "opaque");
});

test("kerr_ray is read one pixel at a time, fields consecutive (its cache: one trace per pixel)", async () => {
  const calls = [];
  const load = async () => {
    const ex = await loadWithRay();
    return {
      ...ex,
      kerr_ray: (...args) => {
        calls.push(`${args[3]},${args[4]}`);
        return ex.kerr_ray(...args);
      },
    };
  };
  const { handle, replies } = await runtime(load);
  await handle({ id: 2, ...imageReq() });
  assert.equal(replies.at(-1).reply.ok, true);
  let groups = 0;
  for (let i = 0; i < calls.length; i++) if (i === 0 || calls[i] !== calls[i - 1]) groups++;
  assert.equal(groups, 32 * 32, "each pixel's calls form one consecutive run");
});

test("kerrRenderer: disk pixels with g = NaN are grey 'no circular orbit', not failures", () => {
  const size = 32;
  const fields = new Float32Array(size * size * 4);
  for (let p = 0; p < size * size; p++) fields.set([2, 1.5, Number.NaN, 0], p * 4);
  const { rgba, stats } = renderer.paintKerrImage(fields, size, 10, 6, 1);
  assert.equal(stats.counts.noOrbit, size * size);
  assert.equal(stats.counts.failed, 0);
  assert.deepEqual(Array.from(rgba.slice(0, 4)), [96, 96, 96, 255]);
  assert.match(renderer.describeKerrImage(stats), /no circular orbit exists/);
});

test("kerrRenderer: the text alternative names the brighter side, the shift and failures", () => {
  const shifted = renderer.paintKerrImage(
    ...Object.values(synthetic({ c: 1, failAt: 5 })).slice(0, 3),
    6,
    1,
  );
  const words = renderer.describeKerrImage(shifted.stats);
  assert.match(words, /brighter on the left/);
  assert.match(words, /comes towards you/);
  assert.match(words, /blueshifted where g > 1 \(\d+ pixels, g up to 1\.3/);
  assert.match(words, /The dark centre, where rays fall into the hole, spans/);
  assert.doesNotMatch(words, /orbits with the spin/, "no flattening read off the dark centre");
  assert.match(words, /1 pixels could not be traced/);
  // The synthetic ring 8.5–9 around the disc of radius 3 crossed the plane once: a thin ring.
  assert.match(words, /disk pixels form a thin ring around the dark centre\. They carry light/);
  assert.match(words, /the disk's underside, lensed into view/);
  const even = renderer.paintKerrImage(...Object.values(synthetic({ k: 0 })).slice(0, 3), 6, 1);
  const evenWords = renderer.describeKerrImage(even.stats);
  assert.match(evenWords, /about equally bright/);
  assert.doesNotMatch(evenWords, /could not be traced/);
  // No disk: the captured disc is the shadow, so its shift and short side are described.
  const bareGrid = synthetic({ c: 1, disk: false });
  const bare = renderer.paintKerrImage(bareGrid.fields, bareGrid.size, bareGrid.fov, 6, 1);
  const bareWords = renderer.describeKerrImage(bare.stats);
  assert.match(bareWords, /The black shadow spans/);
  assert.match(bareWords, /centre [\d.]+ GM\/c² to the right/);
  assert.match(
    bareWords,
    /reaches only [\d.]+ GM\/c² on the left, where light orbits with the spin/,
  );
  assert.match(bareWords, /No disk is in view/);
  const centred = synthetic({ disk: false });
  const centredWords = renderer.describeKerrImage(
    renderer.paintKerrImage(centred.fields, centred.size, centred.fov, 6, 1).stats,
  );
  assert.match(centredWords, /centred on the hole/);
  // With an outline: a disc of radius 3 matches a 64-gon of radius 3.
  const ring = Array.from({ length: 64 }, (_, j) => (2 * Math.PI * j) / 64);
  const outline = {
    alpha: ring.map((t) => 3 * Math.cos(t)),
    beta: ring.map((t) => 3 * Math.sin(t)),
  };
  const matched = renderer.paintKerrImage(centred.fields, centred.size, centred.fov, 6, 1, outline);
  assert.match(
    renderer.describeKerrImage(matched.stats),
    /matches the shadow outline that kerr_shadow computes \(6 × 6 GM\/c²\) to within two pixels/,
  );
  assert.ok(Math.abs(matched.stats.outline.insideCaptured - matched.stats.outline.inside) <= 4);
});

test("kerrRenderer on a mock trace: at i = 60° the left (approaching) side is brighter", async () => {
  const { handle, replies } = await runtime();
  await handle({ id: 2, ...imageReq({ size: 64 }) });
  const { value } = replies.at(-1).reply;
  const isco = kerr.kerr_isco(imgGm, 0.9, 1) / imgM;
  const { stats } = renderer.paintKerrImage(value.fields, 64, 12, isco, imgM);
  assert.match(renderer.describeKerrImage(stats), /brighter on the left/);
  assert.ok(
    stats.diskLeft.meanBrightness > 0.05,
    `disk too dark: ${stats.diskLeft.meanBrightness}`,
  );
  await handle({ id: 3, ...imageReq({ size: 64, inclinationRad: 0 }) });
  const pole = renderer.paintKerrImage(replies.at(-1).reply.value.fields, 64, 12, isco, imgM);
  assert.match(renderer.describeKerrImage(pole.stats), /about equally bright/);
});

// ---------- CLAUDE-0093 M1 / L5 (TASK-0096): the text alternative against the real kerr_ray ----------
/** Traces one view with lab.wasm's kerr_ray and paints it with the kerr_shadow outline. */
async function realImage(spin, incDeg, disk, size = 128) {
  const ex = await loadExports();
  const inc = (incDeg * Math.PI) / 180;
  const v = kerrView(rel, kerr, imgGm, spin, inc, 6 * imgM, 64);
  const req = {
    gm: imgGm,
    spin,
    inclinationRad: inc,
    diskInM: disk ? v.iscoProM : 0,
    diskOutM: disk ? 20 * imgM : 0,
    size,
    fovM: 12 * imgM,
  };
  worker.checkKerrImage(req, kerr);
  const img = await worker.traceKerrImage(ex.kerr_ray, req, {
    pause: async () => {},
    cancelled: () => false,
    sliceMs: 1e9,
  });
  const outline = {
    alpha: Array.from(v.shadowAlphaM, (a) => a / imgM),
    beta: Array.from(v.shadowBetaM, (b) => b / imgM),
  };
  const painted = renderer.paintKerrImage(img.fields, size, 12, v.iscoProM / imgM, imgM, outline);
  return { fields: img.fields, size, outline, words: renderer.describeKerrImage(painted.stats) };
}

/** What the pixels say, computed here independently of kerrRenderer. */
function pixelFacts({ fields, size, outline }) {
  const pix = 24 / size;
  let gMax = -1;
  let captured = 0;
  const box = { l: 99, r: -99, b: 99, t: -99 };
  const second = [];
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      const at = (row * size + col) * 4;
      const a = -12 + (col + 0.5) * pix;
      const b = 12 - (row + 0.5) * pix;
      if (fields[at] === 1) {
        captured++;
        box.l = Math.min(box.l, a - pix / 2);
        box.r = Math.max(box.r, a + pix / 2);
        box.b = Math.min(box.b, b - pix / 2);
        box.t = Math.max(box.t, b + pix / 2);
      }
      if (fields[at] === 2 && Number.isFinite(fields[at + 2]))
        gMax = Math.max(gMax, fields[at + 2]);
      if (fields[at] === 2 && fields[at + 3] >= 1) second.push([a, b]);
    }
  }
  let area = 0;
  const { alpha: x, beta: y } = outline;
  for (let j = 0; j < x.length; j++) {
    const k = (j + 1) % x.length;
    area += x[j] * y[k] - x[k] * y[j];
  }
  // Pixels whose centre is inside the outline (even-odd), and their outcomes.
  let inside = 0;
  let insideDark = 0;
  let insideDisk = 0;
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      const a = -12 + (col + 0.5) * pix;
      const b = 12 - (row + 0.5) * pix;
      let odd = false;
      for (let j = 0, k = x.length - 1; j < x.length; k = j++) {
        if (y[j] > b !== y[k] > b && a < ((x[k] - x[j]) * (b - y[j])) / (y[k] - y[j]) + x[j]) {
          odd = !odd;
        }
      }
      if (!odd) continue;
      inside++;
      const o = fields[(row * size + col) * 4];
      if (o === 1) insideDark++;
      if (o === 2) insideDisk++;
    }
  }
  const cx = (box.l + box.r) / 2;
  const cy = (box.b + box.t) / 2;
  const quadrants = new Set(second.map(([a, b]) => `${a > cx}${b > cy}`)).size;
  return {
    gMax,
    darkShare: insideDark / inside,
    diskShare: insideDisk / inside,
    darkArea: captured * pix * pix,
    outlineArea: Math.abs(area) / 2,
    width: box.r - box.l,
    height: box.t - box.b,
    secondArea: second.length * pix * pix,
    secondBelow: second.filter(([, b]) => b < cy).length / Math.max(1, second.length),
    quadrants,
  };
}
const n3 = (x) => String(Number(x.toPrecision(3)));

test("CLAUDE-0093 M1: with the disk on, no blueshift unless g > 1 (a* 0.5 i 20°, a* 0.998 i 10°)", async () => {
  if (!REAL_RAY) return console.log("  skipped: needs lab.wasm's kerr_ray");
  for (const [spin, inc] of [
    [0.5, 20],
    [0.998, 10],
  ]) {
    const img = await realImage(spin, inc, true);
    const f = pixelFacts(img);
    assert.ok(f.gMax < 1, `g max ${f.gMax}`);
    assert.doesNotMatch(img.words, /blueshift/, img.words);
    assert.match(img.words, new RegExp(`less redshifted \\(g up to ${n3(f.gMax)}`), img.words);
  }
});

test("CLAUDE-0093 M1: with the disk on the black region is the dark centre, smaller than kerr_shadow", async () => {
  if (!REAL_RAY) return console.log("  skipped: needs lab.wasm's kerr_ray");
  for (const [spin, inc] of [
    [0.9, 75],
    [0.998, 10],
    [0.9, 30],
  ]) {
    const img = await realImage(spin, inc, true);
    const f = pixelFacts(img);
    const w = img.words;
    assert.ok(
      f.darkArea < 0.9 * f.outlineArea,
      `${spin}/${inc}: ${f.darkArea} vs ${f.outlineArea}`,
    );
    assert.doesNotMatch(w, /black shadow|The shadow spans/, w);
    assert.match(
      w,
      new RegExp(`dark centre[^.]*spans ${n3(f.width)} GM/c² across and ${n3(f.height)} GM/c² up`),
      w,
    );
    assert.match(w, /smaller than the shadow outline that kerr_shadow computes/, w);
    assert.ok(f.darkShare < 0.9, `${spin}/${inc}: dark share ${f.darkShare}`);
    const pc = (x) => Math.round(100 * x);
    assert.match(
      w,
      new RegExp(
        `only ${pc(f.darkShare)}% fall into the hole and ${pc(f.diskShare)}% show the disk`,
      ),
      w,
    );
    assert.doesNotMatch(
      w,
      /orbits with the spin/,
      `${spin}/${inc}: flattening read off the dark centre: ${w}`,
    );
  }
  // Disk off: the captured pixels are the shadow and match the outline; the flattening is measured.
  const bare = await realImage(0.9, 75, false);
  const fb = pixelFacts(bare);
  assert.ok(Math.abs(fb.width - 9.68) < 0.3, `bare width ${fb.width}`);
  assert.match(bare.words, /The black shadow spans/, bare.words);
  assert.match(bare.words, /matches the shadow outline that kerr_shadow computes/, bare.words);
  assert.match(bare.words, /on the left, where light orbits with the spin/, bare.words);
});

test("CLAUDE-0093 M1: secondary-image pixels are named for what they are (a* 0.9 i 75°)", async () => {
  if (!REAL_RAY) return console.log("  skipped: needs lab.wasm's kerr_ray");
  const img = await realImage(0.9, 75, true);
  const f = pixelFacts(img);
  // The review's measurement: a broad band, mostly below the dark centre, not a thin ring.
  assert.ok(f.secondArea > 0.2 * f.outlineArea, `secondary area ${f.secondArea}`);
  assert.ok(f.secondBelow > 0.5, `share below ${f.secondBelow}`);
  assert.doesNotMatch(img.words, /ring/, img.words);
  assert.match(img.words, /underside/, img.words);
  assert.match(img.words, new RegExp(`${n3(f.secondArea)} \\(GM/c²\\)²`), img.words);
  assert.match(img.words, /mostly below the dark centre/, img.words);
});

test("CLAUDE-0093 L5: an invalid newer kerrImage request does not cancel a valid older one", async () => {
  const { handle, replies } = await runtime(loadWithRay, {
    pause: () => new Promise((done) => setTimeout(done, 0)),
  });
  const first = handle({ id: 2, ...imageReq({ size: 64 }) });
  await new Promise((done) => setTimeout(done, 5));
  const second = handle({ id: 3, ...imageReq({ size: 7 }) });
  await Promise.all([first, second]);
  const r2 = replies.find((r) => r.reply.id === 2).reply;
  const r3 = replies.find((r) => r.reply.id === 3).reply;
  assert.equal(r3.ok, false);
  assert.match(r3.message, /whole number of pixels/);
  assert.equal(r2.ok, true, r2.message);
  assert.equal(r2.value.size, 64);
});

test("the shipped sources contain no kerr_ray mock", () => {
  for (const f of ["worker.ts", "engine.ts", "KerrImage.tsx", "kerrRenderer.ts", "Kerr.tsx"]) {
    const src = readFileSync(
      new URL(`../../apps/web/src/relativity/${f}`, import.meta.url),
      "utf8",
    );
    assert.doesNotMatch(src, /MOCK|kerr-ray-mock|withKerrRayMock/, f);
  }
});
