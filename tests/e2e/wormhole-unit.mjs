// wormhole-unit gate (TASK-0059). HYPOTHETICAL physics (Ellis wormhole). Loads the real
// apps/web/public/lab.wasm in Node and checks (1) the wh_* ABI encodings, (2) wh_deflection against
// an independent closed form evaluated here (α = 2K(b₀/b) − π, Nakajima & Asada 2012, and
// 2(b/b₀)K(b/b₀) − π through the throat, K by the arithmetic–geometric mean) within the engine's
// own error estimate, (3) the weak-field limit, (4) the deflection table built by
// apps/web/src/wormhole/worker.ts and the shader's interpolation error, (5) geometry, trip and
// tides against closed forms, and (6) the worker request handler.
// Prints "SKIPPED: ..." and exits 0 if lab.wasm has not been built (npm run build:wasm).
// Run: node tests/e2e/wormhole-unit.mjs [--report]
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

const worker = await import("../../apps/web/src/wormhole/worker.ts");
const lensing = await import("../../apps/web/src/wormhole/lensing.ts");
const { asWhExports, buildWormholeTable, createWhRuntime, WORMHOLE_TABLE, THIS_SIDE, OTHER_SIDE } =
  worker;

const loadExports = async () =>
  (await WebAssembly.instantiate(readFileSync(wasmPath), {})).instance.exports;
const wh = asWhExports(await loadExports());
const REPORT = process.argv.includes("--report");
const C = 299_792_458;

/** K(k) = π / (2 AGM(1, k′)), with k′ passed directly to keep precision near k = 1. */
function ellipticK(kp) {
  let a = 1;
  let g = kp;
  for (let i = 0; i < 64 && Math.abs(a - g) > 2e-16 * a; i += 1) {
    [a, g] = [(a + g) / 2, Math.sqrt(a * g)];
  }
  return Math.PI / (a + g);
}
/**
 * Independent closed form of the deflection, from b₀ and the same (rounded) b the engine gets:
 * near |b| = b₀ the rounding of b itself moves α by more than the engine's error.
 */
function closedForm(b0, b) {
  if (b > b0) return 2 * ellipticK(Math.sqrt((b - b0) * (b + b0)) / b) - Math.PI;
  return 2 * (b / b0) * ellipticK(Math.sqrt((b0 - b) * (b0 + b)) / b0) - Math.PI;
}

/** xorshift64*, seeded, in [0, 1). */
function rng(seed) {
  let s = BigInt(seed);
  const mask = (1n << 64n) - 1n;
  return () => {
    s ^= s >> 12n;
    s ^= (s << 25n) & mask;
    s ^= s >> 27n;
    return Number(((s * 0x2545f4914f6cdd1dn) & mask) >> 11n) / 2 ** 53;
  };
}

test("ABI encodings: crossing flag, turning point, side_out and NaN", () => {
  assert.equal(wh.wh_crosses(1, 0.5), 1);
  assert.equal(wh.wh_crosses(1, -0.999), 1);
  assert.equal(wh.wh_crosses(1, 1), 0);
  assert.equal(wh.wh_crosses(1, 2), 0);
  assert.ok(Number.isNaN(wh.wh_crosses(0, 0.5)));
  assert.ok(Number.isNaN(wh.wh_crosses(1, Number.NaN)));
  assert.equal(wh.wh_turning_point(3, 5), 4);
  assert.equal(wh.wh_turning_point(3, 3), 0);
  assert.equal(wh.wh_turning_point(3, 2), Number.POSITIVE_INFINITY);
  assert.ok(Number.isNaN(wh.wh_turning_point(-3, 5)));
  // side_out must match the ray's fate and be exactly 0 or 1.
  assert.ok(Number.isFinite(wh.wh_deflection(1, 2, THIS_SIDE)));
  assert.ok(Number.isNaN(wh.wh_deflection(1, 2, OTHER_SIDE)));
  assert.ok(Number.isFinite(wh.wh_deflection(1, 0.5, OTHER_SIDE)));
  assert.ok(Number.isNaN(wh.wh_deflection(1, 0.5, THIS_SIDE)));
  assert.ok(Number.isNaN(wh.wh_deflection(1, 2, 0.5)));
  assert.ok(Number.isNaN(wh.wh_deflection_error(1, 2, OTHER_SIDE)));
  for (const s of [THIS_SIDE, OTHER_SIDE]) {
    assert.ok(Number.isNaN(wh.wh_deflection(1, 1, s)), "|b| = b0 has no deflection");
    assert.ok(Number.isNaN(wh.wh_deflection(0, 0.5, s)));
    assert.ok(Number.isNaN(wh.wh_deflection(1, Number.POSITIVE_INFINITY, s)));
  }
  assert.equal(wh.wh_deflection(1, 0, OTHER_SIDE), -Math.PI, "straight through the middle");
});

test("wh_deflection matches the closed form within its error estimate (2000 seeded rays)", () => {
  const r = rng(0x5eed0059n);
  let worstExcess = 0;
  let worstEstimate = 0;
  for (let i = 0; i < 2000; i += 1) {
    // Half on each side; offsets from the light ring down to 1e-10.
    const offset = 10 ** (-10 + 10 * r());
    const q = i % 2 === 0 ? 1 + offset * 1e4 ** r() : 1 - Math.min(1, offset);
    const b0 = 10 ** (12 * r());
    const side = q > 1 ? THIS_SIDE : OTHER_SIDE;
    const alpha = wh.wh_deflection(b0, q * b0, side);
    const err = wh.wh_deflection_error(b0, q * b0, side);
    const exact = closedForm(b0, q * b0);
    const diff = Math.abs(alpha - exact);
    // The closed form on this side has ~1e-15 rad absolute roundoff as α → 0.
    const allowed = err + 4e-15 * Math.max(1, Math.abs(exact));
    assert.ok(diff <= allowed, `q = ${q}: ${alpha} vs ${exact} (estimate ${err})`);
    assert.ok(err < 1e-11, `estimate ${err} at q = ${q}`);
    worstExcess = Math.max(worstExcess, diff);
    worstEstimate = Math.max(worstEstimate, err);
  }
  if (REPORT)
    console.log(`worst |engine − closed form| ${worstExcess}, worst estimate ${worstEstimate}`);
  // K(1/2) = 1.68575035481259604287…
  assert.ok(
    Math.abs(wh.wh_deflection(1, 2, THIS_SIDE) - (2 * 1.685750354812596 - Math.PI)) < 1e-14,
  );
});

test("deflection falls to zero as (π/4)(b₀/b)² (Nakajima & Asada 2012, eq. 14)", () => {
  for (const q of [10, 100, 1e3, 1e4]) {
    const alpha = wh.wh_deflection(1, q, THIS_SIDE);
    const lead = Math.PI / (4 * q * q);
    const excess = alpha / lead - 1;
    // Next term: excess = (9/16) q⁻² (1 + O(q⁻²)).
    assert.ok(
      Math.abs(excess / (9 / 16 / (q * q)) - 1) < 2 / (q * q) + 1e-5,
      `q = ${q}: excess ${excess}`,
    );
  }
});

test(`deflection table (${WORMHOLE_TABLE.defaultSamples} samples): endpoints, order, errors`, () => {
  const n = WORMHOLE_TABLE.defaultSamples;
  const t = buildWormholeTable(wh, n);
  assert.equal(t.thisQ[0], 1 + 1e-6);
  assert.equal(t.thisQ[n - 1], 1e4);
  assert.equal(t.otherQ[0], 1 - 1e-6);
  assert.equal(t.otherQ[n - 1], 0);
  assert.equal(t.otherSweepRad[n - 1], 0, "b = 0 sweeps no azimuth");
  let worstError = 0;
  for (let i = 0; i < n; i += 1) {
    assert.ok(t.thisAlphaRad[i] > 0);
    worstError = Math.max(worstError, t.thisErrorRad[i], t.otherErrorRad[i]);
    if (i > 0) {
      assert.ok(t.thisQ[i] > t.thisQ[i - 1] && t.thisAlphaRad[i] < t.thisAlphaRad[i - 1]);
      assert.ok(t.otherQ[i] < t.otherQ[i - 1] && t.otherSweepRad[i] < t.otherSweepRad[i - 1]);
    }
  }
  assert.ok(worstError < 1e-11, `node error estimate ${worstError}`);
  if (REPORT) {
    console.log(`node estimates ≤ ${worstError} rad`);
    console.log(
      `α from ${t.thisAlphaRad[0]} to ${t.thisAlphaRad[n - 1]} rad; sweep from ${t.otherSweepRad[0]} to 0`,
    );
  }
});

/**
 * Interpolation error of what the shader samples (Float32 storage, ln α linear in ln(q − 1) on
 * this side, sweep linear in ln(1 − q) on the other) at every interval midpoint, against a fresh
 * engine evaluation. Bounds are the measured values rounded up; RELATIVITY.md quotes them.
 */
test("interpolation error of the default table is within the documented bounds", () => {
  const n = WORMHOLE_TABLE.defaultSamples;
  const t = buildWormholeTable(wh, n);
  const tx = lensing.lensTextures(t);
  let thisRel = 0;
  let otherAbs = 0;
  for (let i = 0; i + 1 < n; i += 1) {
    const q = 1 + Math.exp(0.5 * (Math.log(t.thisQ[i] - 1) + Math.log(t.thisQ[i + 1] - 1)));
    const truth = wh.wh_deflection(1, q, THIS_SIDE);
    thisRel = Math.max(thisRel, Math.abs(lensing.alphaAt(tx, q) - truth) / truth);
    const p = 1 - Math.exp(0.5 * (Math.log(1 - t.otherQ[i]) + Math.log(1 - t.otherQ[i + 1])));
    const sweep = wh.wh_deflection(1, p, OTHER_SIDE) + Math.PI;
    otherAbs = Math.max(otherAbs, Math.abs(lensing.sweepAt(tx, p) - sweep));
  }
  if (REPORT) {
    console.log(`this side, ln α linear: max rel ${thisRel}`);
    console.log(`other side, sweep linear: max abs ${otherAbs} rad`);
  }
  assert.ok(thisRel < 1.2e-4, `this-side relative error ${thisRel}`);
  assert.ok(otherAbs < 4e-4, `other-side absolute error ${otherAbs}`);
  // Beyond the table: the weak-field form the shader uses.
  assert.equal(lensing.alphaAt(tx, 2e4), Math.PI / (4 * 4e8));
  assert.ok(Number.isNaN(lensing.alphaAt(tx, 1 + 1e-7)), "inside the light-ring margin");
});

test("throat view geometry helpers", () => {
  assert.ok(Math.abs(lensing.apparentThroatRad(1, 2) - Math.PI / 6) < 1e-15);
  assert.equal(lensing.apparentThroatRad(1, 1), Math.PI / 2);
  assert.ok(Number.isNaN(lensing.apparentThroatRad(1, 0.5)));
  assert.equal(lensing.halfFov(0.01), 0.025);
  assert.equal(lensing.halfFov(1), Math.PI / 3);
});

test("geometry, trip and tides against closed forms", () => {
  assert.equal(wh.wh_throat_circumference(1), 2 * Math.PI);
  assert.equal(wh.wh_radius(3, -4), 5);
  assert.equal(wh.wh_embedding_z(2, 0), 0);
  const z = wh.wh_embedding_z(2, 7);
  assert.ok(Math.abs((2 * Math.cosh(z / 2)) / wh.wh_radius(2, 7) - 1) < 1e-14, "catenoid");
  const v = 0.6 * C;
  assert.ok(Math.abs(wh.wh_trip_time(1e3, v) / (2e3 / v) - 1) < 1e-15);
  assert.ok(Math.abs(wh.wh_trip_proper_time(1e3, v) / wh.wh_trip_time(1e3, v) - 0.8) < 1e-15);
  assert.equal(wh.wh_radial_tidal(10, 0, v, 2), 0);
  // γ²v²L/b₀² at the throat: 1 km/s, L = 2 m, b₀ = 1 m gives 2e6 m/s².
  assert.ok(Math.abs(wh.wh_lateral_tidal(1, 0, 1e3, 2) / 2e6 - 1) < 1e-10);
  assert.ok(
    Math.abs(wh.wh_lateral_tidal(1, 1, 1e3, 2) / wh.wh_lateral_tidal(1, 0, 1e3, 2) - 0.25) < 1e-14,
  );
  for (const bad of [
    wh.wh_trip_time(1, C),
    wh.wh_trip_proper_time(0, 1),
    wh.wh_lateral_tidal(1, 0, -1, 2),
    wh.wh_radial_tidal(1, Number.NaN, 1, 2),
    wh.wh_throat_circumference(0),
    wh.wh_radius(1, Number.POSITIVE_INFINITY),
  ]) {
    assert.ok(Number.isNaN(bad));
  }
});

test("worker runtime answers every request and rejects bad input readably", async () => {
  const replies = [];
  const handle = createWhRuntime({
    load: loadExports,
    post: (reply, transfer) => replies.push({ reply, transfer }),
  });
  const last = () => replies.at(-1);
  await handle({ id: 1, op: "throat", b0M: 1, observerLM: 3 });
  assert.equal(last().reply.ok, false, "requests before init are refused");
  await handle({ id: 2, op: "init" });
  assert.deepEqual(last().reply, { id: 2, ok: true, value: null });
  await handle({ id: 3, op: "table", samples: 64 });
  assert.equal(last().reply.value.thisQ.length, 64);
  assert.equal(last().transfer.length, 6);
  await handle({ id: 4, op: "throat", b0M: 3, observerLM: 4 });
  assert.deepEqual(last().reply.value, { b0M: 3, circumferenceM: 6 * Math.PI, observerRadiusM: 5 });
  await handle({ id: 5, op: "profile", b0M: 2, lMaxM: 10, n: 121 });
  assert.equal(last().reply.value.rM[60], 2, "throat at the middle sample");
  assert.equal(last().transfer.length, 3);
  await handle({ id: 6, op: "trip", b0M: 1, halfLengthM: 1e3, speedMS: 0.6 * C, lengthM: 2 });
  const trip = last().reply.value;
  assert.equal(trip.staticS, wh.wh_trip_time(1e3, 0.6 * C));
  assert.equal(trip.radialTidal, 0);
  assert.equal(trip.lateralTidalThroat, wh.wh_lateral_tidal(1, 0, 0.6 * C, 2));
  for (const [id, req] of [
    [10, { op: "table", samples: 1 }],
    [11, { op: "throat", b0M: 0, observerLM: 1 }],
    [12, { op: "profile", b0M: 1, lMaxM: -1, n: 10 }],
    [13, { op: "trip", b0M: 1, halfLengthM: 1, speedMS: C, lengthM: 2 }],
  ]) {
    await handle({ id, ...req });
    assert.equal(last().reply.ok, false, `${req.op} should reject`);
    assert.equal(last().reply.id, id);
    assert.match(last().reply.message, /^[A-Z].*\.$/, "a readable sentence");
  }
});

test("a lab.wasm without the wh_* exports is refused by name", async () => {
  const replies = [];
  const handle = createWhRuntime({
    load: async () => ({ memory: new WebAssembly.Memory({ initial: 1 }) }),
    post: (reply) => replies.push(reply),
  });
  await handle({ id: 1, op: "init" });
  assert.equal(replies[0].ok, false);
  assert.match(replies[0].message, /wh_deflection/);
});
