// relativity-unit gate (TASK-0041, ADR-0003). Loads the real apps/web/public/lab.wasm in Node and
// checks (1) the TS mirrors in apps/web/src/relativity/mirror.ts against the rel_* exports on
// seeded (β, cos θ) points at 1e-6 relative, (2) the deflection table built by
// apps/web/src/relativity/worker.ts: bounds, monotonicity, the weak-field limit α → 2r_s/b and
// the documented interpolation error, (3) the worker request handler and (4) the TASK-0076 Kerr
// view (worker.ts kerrView) against direct calls to the wasm-v1.14 kerr_* exports.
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
