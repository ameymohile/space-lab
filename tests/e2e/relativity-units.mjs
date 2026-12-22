// relativity-units gate (TASK-0065, ADR-0003 gap noted in CODEX-EXPERIENCES-M1c). Loads the real
// apps/web/public/lab.wasm in Node and checks the geometry helpers in
// apps/web/src/relativity/units.ts that turn engine values into the lensing readouts and view:
// (1) shadowRadiusRad (thin lens) and shadowRadiusStaticRad (Synge 1966) against closed forms
// evaluated here, (2) alphaAt against the table nodes, fresh traces between them and its two
// tails, (3) einsteinRadiusRad against its defining condition θ = α(D sin θ) and the weak-field
// limit, and (4) halfFov.
// Prints "SKIPPED: ..." and exits 0 if lab.wasm has not been built (npm run build:wasm).
// Run: node tests/e2e/relativity-units.mjs [--report]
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

const units = await import("../../apps/web/src/relativity/units.ts");
const worker = await import("../../apps/web/src/relativity/worker.ts");
const { asRelExports, buildDeflectionTable, DEFLECTION_TABLE } = worker;
const rel = asRelExports(
  (await WebAssembly.instantiate(readFileSync(wasmPath), {})).instance.exports,
);
const REPORT = process.argv.includes("--report");

const RS = 1; // α and the shadow depend on b / r_s and D / r_s only
const BC = rel.rel_critical_b(RS) / RS; // 3√3/2 from the engine
const raw = buildDeflectionTable(rel, RS, DEFLECTION_TABLE.defaultSamples);
const table = units.lensTable(raw.bOverBc, raw.alphaRad);
const rel1 = (a, b) => Math.abs(a - b) / Math.abs(b);

test("shadow radius: thin lens asin(b_c/D) and exact static observer (Synge 1966)", () => {
  assert.ok(rel1(BC, (3 * Math.sqrt(3)) / 2) < 1e-15, `b_c / r_s from the engine: ${BC}`);
  for (const D of [1.5, 3, 10, 100, 1e4]) {
    const g = { bcOverRs: BC, distanceRs: D };
    const thin = Math.asin(Math.min(1, BC / D));
    assert.ok(rel1(units.shadowRadiusRad(g), thin) < 1e-15, `thin lens at ${D} r_s`);
    // Independent: sin θ = (3√3/2)(r_s/D)√(1 − r_s/D) (Perlick & Tsupko 2022, eq. 6).
    const exact = Math.asin(Math.min(1, ((3 * Math.sqrt(3)) / 2 / D) * Math.sqrt(1 - 1 / D)));
    const got = units.shadowRadiusStaticRad(g, rel.rel_static_rate(RS, D * RS));
    assert.ok(rel1(got, exact) < 1e-12, `static observer at ${D} r_s: ${got} vs ${exact}`);
  }
  // At 1.5 r_s the shadow fills half the sky; at 10 r_s its radius is 14.27° (15.06° thin lens).
  const g15 = { bcOverRs: BC, distanceRs: 1.5 };
  assert.ok(
    rel1(units.shadowRadiusStaticRad(g15, rel.rel_static_rate(RS, 1.5)), Math.PI / 2) < 1e-7,
  );
  const g10 = { bcOverRs: BC, distanceRs: 10 };
  const deg10 = (units.shadowRadiusStaticRad(g10, rel.rel_static_rate(RS, 10)) * 180) / Math.PI;
  assert.ok(Math.abs(deg10 - 14.27) < 0.005, `14.27° at 10 r_s, got ${deg10}`);
  assert.ok(Math.abs((units.shadowRadiusRad(g10) * 180) / Math.PI - 15.06) < 0.005);
  for (const [D, rate] of [
    [1.4, 0.5],
    [10, 0],
    [10, 1.5],
    [10, Number.NaN],
  ]) {
    const got = units.shadowRadiusStaticRad({ bcOverRs: BC, distanceRs: D }, rate);
    assert.ok(Number.isNaN(got), `NaN expected at D ${D}, rate ${rate}: ${got}`);
  }
});

test("alphaAt: table nodes, fresh traces between them, capture and the weak-field tail", () => {
  const n = raw.bOverBc.length;
  let node = 0;
  // The last node (q = 1e4) is served by the weak-field tail, checked below.
  for (let i = 0; i < n - 1; i += 1) {
    node = Math.max(node, rel1(units.alphaAt(table, raw.bOverBc[i], BC), raw.alphaRad[i]));
  }
  // ln α is stored as float32: one rounding of ln α (|ln α| ≤ 9.5) gives ≤ 5.7e-7 relative.
  assert.ok(node < 1e-6, `at the nodes: ${node}`);
  let mid = 0;
  for (let i = 0; i + 1 < n; i += 7) {
    const u = 0.5 * (Math.log(raw.bOverBc[i] - 1) + Math.log(raw.bOverBc[i + 1] - 1));
    const q = 1 + Math.exp(u);
    mid = Math.max(mid, rel1(units.alphaAt(table, q, BC), rel.rel_deflection(RS, q * BC * RS)));
  }
  // RELATIVITY.md "Deflection table": ln α linear in u, measured 4.1e-5 at 512 samples.
  assert.ok(mid < 1e-4, `between nodes: ${mid}`);
  assert.equal(units.alphaAt(table, 1 + 0.5e-6, BC), Number.POSITIVE_INFINITY);
  assert.equal(units.alphaAt(table, 0.5, BC), Number.POSITIVE_INFINITY);
  for (const q of [1e4, 2e4, 1e6]) {
    const got = units.alphaAt(table, q, BC);
    const truth = rel.rel_deflection(RS, q * BC * RS);
    assert.ok(rel1(got, truth) < 1e-4, `weak-field tail at q = ${q}: ${got} vs ${truth}`);
  }
  if (REPORT) console.log(`alphaAt: nodes ${node}, midpoints ${mid}`);
});

/**
 * Independent far-field ring: θ = α₂(D sin θ) with the second-order weak-field deflection
 * α₂ = 2 r_s/b + (15π/16)(r_s/b)² (Schwarzschild, r_s = 2M), by bisection.
 */
function ringSecondOrder(D) {
  const f = (t) => {
    const b = D * Math.sin(t);
    return 2 / b + (15 * Math.PI) / 16 / (b * b) - t;
  };
  let lo = 1e-9;
  let hi = 1;
  for (let k = 0; k < 200; k += 1) {
    const mid = 0.5 * (lo + hi);
    if (f(mid) > 0) lo = mid;
    else hi = mid;
  }
  return 0.5 * (lo + hi);
}

test("einsteinRadiusRad: θ = α(D sin θ / b_c), and the second-order weak field far away", () => {
  for (const D of [10, 50, 100, 1000, 1e4]) {
    const g = { bcOverRs: BC, distanceRs: D };
    const theta = units.einsteinRadiusRad(table, g);
    assert.ok(Number.isFinite(theta) && theta > units.shadowRadiusRad(g), `ring at ${D} r_s`);
    const alpha = units.alphaAt(table, (D * Math.sin(theta)) / BC, BC);
    assert.ok(rel1(alpha, theta) < 1e-9, `ring condition at ${D} r_s: α ${alpha}, θ ${theta}`);
    const weak = ringSecondOrder(D);
    if (REPORT) console.log(`D ${D}: ring ${theta} rad, second-order weak field ${weak}`);
    if (D >= 1000)
      assert.ok(rel1(theta, weak) < 1e-3, `weak field at ${D} r_s: ${theta} vs ${weak}`);
  }
});

test("halfFov: 6 shadows or 1.8 Einstein radii, capped at 60°", () => {
  assert.equal(units.halfFov(0.01, 0.05), 1.8 * 0.05);
  assert.equal(units.halfFov(0.01, 0.02), 6 * 0.01);
  assert.equal(units.halfFov(0.01, Number.NaN), 6 * 0.01);
  assert.equal(units.halfFov(0.5, 1), Math.PI / 3);
});

test("describeShadow: an unchanged height reads 'the same height as' (TASK-0104, WALKTHROUGH-0100 L1)", () => {
  const r = 3 * Math.sqrt(3); // the non-spinning shadow radius in GM/c²
  // 6.9% narrower, same height, centred: the a* = 0.9 face-on-ish case from the walkthrough.
  const words = units.describeShadow({ left: -r * 0.931, right: r * 0.931, top: r, bottom: -r }, r);
  assert.match(words, /6\.9% narrower and the same height as the non-spinning shadow/);
  assert.doesNotMatch(words, /same height than/);
  // A changed height keeps "than".
  const taller = units.describeShadow({ left: -r, right: r, top: 1.1 * r, bottom: -1.1 * r }, r);
  assert.match(taller, /10% taller than the non-spinning shadow/);
});
