// stellar-unit gate (TASK-0048). Loads the real apps/web/public/lab.wasm in Node and checks the
// "Life of a star" worker (apps/web/src/stellar/worker.ts) against the wasm-v1.11 astro_* exports
// and against independently stated values: TASK-0034's Sun at 4.57 Gyr, the end-state codes and
// range edges, t_KH = GM²/(RL) recomputed here, track and ZAMS-line shape, and the request handler.
// Prints "SKIPPED: ..." and exits 0 if lab.wasm has not been built (npm run build:wasm).
// Run: node tests/e2e/stellar-unit.mjs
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

const worker = await import("../../apps/web/src/stellar/worker.ts");
const stages = await import("../../apps/web/src/stellar/stages.ts");
const { asStellarExports, createStellarRuntime, overview, point, track, zamsLine } = worker;

const loadExports = async () =>
  (await WebAssembly.instantiate(readFileSync(wasmPath), {})).instance.exports;
const astro = asStellarExports(await loadExports());

// Independent constants (ASTRO_MODELS.md "Constants"), not imported from the app.
const G = 6.6743e-11;
const MSUN = 1.327_124_400_412_794_2e20 / G;
const LSUN = 3.828e26;
const RSUN = 6.957e8;
const GYR = 1e9 * 365.25 * 86_400;

const near = (actual, expected, rel, what) =>
  assert.ok(
    Math.abs(actual - expected) <= rel * Math.abs(expected),
    `${what}: ${actual} vs ${expected} (rel ${rel})`,
  );

test("asStellarExports names what is missing", () => {
  assert.throws(() => asStellarExports({ astro_ms: () => 0 }), /astro_end_state, astro_end_range/);
});

test("1 M☉ at 4.57 Gyr matches the TASK-0034 values", () => {
  const p = point(astro, 1, 4.57 * GYR);
  near(p.lW / LSUN, 0.955962, 1e-6, "L");
  near(p.rM / RSUN, 0.984707, 1e-6, "R");
  near(p.tK, 5751.5, 1e-5, "T_eff");
  near(p.tau, 0.415, 2e-3, "tau");
  const o = overview(astro, 1);
  near(o.tMsS / GYR, 11.0031, 1e-5, "t_MS");
  near(o.tMsS / GYR, 11.0, 1e-2, "t_MS ≈ 11.0 Gyr");
  assert.equal(o.classCode, 0);
  assert.equal(o.endCode, 1);
});

test("t_MS(2 M☉) and the ZAMS of 1 M☉ (ASTRO_MODELS.md)", () => {
  near(overview(astro, 2).tMsS / GYR, 1.1642, 1e-4, "t_MS(2)");
  const z = overview(astro, 1).zams;
  near(z.lW / LSUN, 0.698, 1e-3, "ZAMS L");
  near(z.rM / RSUN, 0.888, 1e-3, "ZAMS R");
});

test("Kelvin–Helmholtz time is GM²/(RL) at the ZAMS", () => {
  for (const m of [0.2, 1, 8, 30]) {
    const o = overview(astro, m);
    const kg = m * MSUN;
    near(o.tKhS, (G * kg * kg) / (o.zams.rM * o.zams.lW), 1e-12, `t_KH(${m})`);
  }
  // Order of magnitude for the Sun: tens of millions of years.
  const yr = overview(astro, 1).tKhS / (365.25 * 86_400);
  assert.ok(yr > 1e7 && yr < 1e8, `t_KH(1 M☉) = ${yr} yr`);
});

test("end-state codes, range edges and the uncertainty text", () => {
  const codes = [0.2, 1, 3, 8, 12, 15, 30].map((m) => overview(astro, m).endCode);
  assert.deepEqual(codes, [1, 1, 1, 2, 3, 4, 4]);
  assert.deepEqual(overview(astro, 1).ranges, [7, 10, 15, 25]);
  assert.equal(overview(astro, 7).endCode, 2);
  assert.equal(overview(astro, 10).endCode, 2);
  assert.equal(overview(astro, 6.99).endCode, 1);
  assert.equal(overview(astro, 10.01).endCode, 3);
  assert.equal(stages.REMNANT[2], "white dwarf or neutron star");
  assert.match(stages.uncertainty(2, [7, 10, 15, 25]), /7–10 M☉ may form either/);
  assert.match(stages.uncertainty(4, [7, 10, 15, 25]), /between 15 and 25 M☉/);
  assert.equal(stages.uncertainty(1, [7, 10, 15, 25]), null);
  for (const code of [1, 2, 3, 4]) assert.ok(stages.stagesFor(code).length >= 4);
});

test("the track runs from age 0 to exactly t_MS, τ from 0 to 1", () => {
  for (const m of [0.1, 1, 3, 15, 100]) {
    const o = overview(astro, m);
    const t = track(astro, m, 400);
    assert.equal(t.ageS[0], 0);
    assert.equal(t.ageS[399], o.tMsS);
    assert.equal(t.tau[0], 0);
    assert.equal(t.tau[399], 1);
    for (let i = 1; i < 400; i += 1) {
      assert.ok(t.ageS[i] > t.ageS[i - 1], `age order at ${i}`);
      assert.ok(t.lW[i] > 0 && t.rM[i] > 0 && t.tK[i] > 0, `positive at ${i}`);
    }
    assert.equal(t.lW[0], o.zams.lW);
    assert.equal(t.tK[0], o.zams.tK);
  }
  // The 11-row table samples τ = 0, 0.1, ..., 1.
  const t11 = track(astro, 1, 11);
  for (let k = 0; k <= 10; k += 1) near(t11.tau[k] + 1, k / 10 + 1, 1e-12, `tau ${k}`);
});

test("the ZAMS line covers exactly 0.1–100 M☉ and brightens with mass", () => {
  const z = zamsLine(astro, 120);
  assert.equal(z.massMsun[0], 0.1);
  assert.equal(z.massMsun[119], 100);
  for (let i = 1; i < 120; i += 1) assert.ok(z.lW[i] > z.lW[i - 1], `L order at ${i}`);
  const four = zamsLine(astro, 4);
  near(four.massMsun[1], 1, 1e-12, "decade 1");
  near(four.massMsun[2], 10, 1e-12, "decade 10");
});

test("invalid input is refused with a sentence", () => {
  assert.throws(() => overview(astro, 0.09), /from 0.1 to 100 solar masses/);
  assert.throws(() => overview(astro, 101), /from 0.1 to 100 solar masses/);
  assert.throws(() => overview(astro, Number.NaN), /from 0.1 to 100 solar masses/);
  assert.throws(() => point(astro, 2, 4.57 * GYR), /past the end of the main sequence/);
  assert.throws(() => point(astro, 1, -1), /zero or a positive/);
  assert.throws(() => track(astro, 1, 1), /whole number of samples/);
  assert.throws(() => zamsLine(astro, 2.5), /whole number of samples/);
});

test("runtime: refuses before init, answers and transfers after", async () => {
  const replies = [];
  const handle = createStellarRuntime({
    load: loadExports,
    post: (reply, transfer) => replies.push({ reply, transfer }),
  });
  await handle({ id: 1, op: "overview", massMsun: 1 });
  assert.equal(replies[0].reply.ok, false);
  assert.match(replies[0].reply.message, /not loaded/);
  await handle({ id: 2, op: "init" });
  assert.deepEqual(replies[1].reply, { id: 2, ok: true, value: null });
  await handle({ id: 3, op: "overview", massMsun: 8 });
  assert.equal(replies[2].reply.value.endCode, 2);
  await handle({ id: 4, op: "track", massMsun: 1, samples: 5 });
  assert.equal(replies[3].transfer.length, 5);
  await handle({ id: 5, op: "zams", samples: 4 });
  assert.equal(replies[4].transfer.length, 3);
  await handle({ id: 6, op: "point", massMsun: 1, ageS: 99 * GYR });
  assert.equal(replies[5].reply.ok, false);
  const failing = [];
  const broken = createStellarRuntime({
    load: () => Promise.reject(new Error("no wasm")),
    post: (reply) => failing.push(reply),
  });
  await broken({ id: 1, op: "init" });
  assert.deepEqual(failing[0], { id: 1, ok: false, message: "no wasm" });
});
