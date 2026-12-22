// Drives the real apps/web/public/lab.wasm through the abi.ts wrapper in Node, no browser.
// Prints "SKIPPED: ..." and exits 0 if lab.wasm has not been built (npm run build:wasm).
// Run: node tests/e2e/abi-wasm.mjs
import "./ts-hooks.mjs";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const wasmPath = fileURLToPath(new URL("../../apps/web/public/lab.wasm", import.meta.url));

if (!existsSync(wasmPath)) {
  console.log(`SKIPPED: ${wasmPath} not found. Run npm run build:wasm (TASK-0005) first.`);
  process.exit(0);
}

const { asLabExports, createLab, Status, isValidSnapshot } = await import(
  "../../apps/web/src/sim/abi.ts"
);

const load = async () => {
  const { instance } = await WebAssembly.instantiate(readFileSync(wasmPath), {});
  const raw = asLabExports(instance.exports);
  return { raw, lab: createLab(raw) };
};

test("before reset the lab is NOT_READY", async () => {
  const { raw } = await load();
  assert.equal(raw.lab_body_count(), 0);
  assert.equal(raw.lab_step(1), Status.notReady);
  // Clarification v1.1 #4: f64 getters NaN, edits NOT_READY, limits still work.
  assert.ok(Number.isNaN(raw.lab_elapsed_s()));
  const { lab } = await load();
  assert.equal(lab.setMass(1, 1e23).code, "notReady");
  assert.equal(lab.limits().stepS, 3600);
});

test("step 0 is OK; an invalid count reports zero steps taken (v1.1 #5)", async () => {
  const { lab } = await load();
  lab.reset();
  assert.deepEqual(lab.step(0), { outcome: { ok: true }, taken: 0 });
  assert.equal(lab.step(20_001).taken, 0);
});

test("limits match the wasm-v1 contract", async () => {
  const { lab } = await load();
  assert.deepEqual(lab.reset(), { ok: true });
  const l = lab.limits();
  assert.equal(l.massScaleMin, 0.1);
  assert.equal(l.massScaleMax, 10);
  assert.equal(l.stepS, 3600);
  assert.equal(l.maxStepsPerCall, 20_000);
  assert.ok(l.addOrbitMinM < l.addOrbitMaxM);
  assert.ok(l.addMassMinKg < l.addMassMaxKg);
});

test("reset gives the default system at t = 0", async () => {
  const { lab } = await load();
  lab.reset();
  const s = lab.snapshot();
  assert.ok(isValidSnapshot(s));
  assert.equal(s.elapsedS, 0);
  assert.deepEqual(
    s.bodies.map((b) => b.name),
    ["Sun", "Mercury", "Venus", "Earth", "Mars"],
  );
  for (const b of s.bodies) {
    assert.equal(b.generated, false);
    assert.equal(b.catalogMassKg, b.massKg);
  }
});

test("step 24 advances one simulated day", async () => {
  const { lab } = await load();
  lab.reset();
  const before = lab.snapshot();
  const { outcome, taken } = lab.step(24);
  assert.deepEqual(outcome, { ok: true });
  assert.equal(taken, 24);
  const after = lab.snapshot();
  assert.equal(after.elapsedS, 86_400);
  assert.notDeepEqual(after.bodies[3].positionM, before.bodies[3].positionM);
  assert.ok(Math.abs(after.energyDrift) < 1e-5, `energy drift ${after.energyDrift}`);
});

test("an invalid mass is rejected and the state is unchanged", async () => {
  const { lab } = await load();
  lab.reset();
  lab.step(24);
  const before = lab.snapshot();
  const mercury = before.bodies[1];
  const result = lab.setMass(1, mercury.catalogMassKg * 1000);
  assert.equal(result.ok, false);
  assert.equal(result.code, "invalid");
  assert.deepEqual(lab.snapshot(), before);
  assert.equal(lab.setMass(99, 1e24).code, "invalid");
  assert.deepEqual(lab.snapshot(), before);
});

test("a valid mass rebuilds from t = 0", async () => {
  const { lab } = await load();
  lab.reset();
  lab.step(24);
  const earth = lab.snapshot().bodies[3];
  assert.deepEqual(lab.setMass(3, earth.catalogMassKg * 2), { ok: true });
  const s = lab.snapshot();
  assert.equal(s.elapsedS, 0);
  assert.equal(s.bodies[3].massKg, earth.catalogMassKg * 2);
  assert.equal(s.bodies[3].catalogMassKg, earth.catalogMassKg);
});

test("more than maxStepsPerCall is INVALID and takes no steps", async () => {
  const { lab } = await load();
  lab.reset();
  const r = lab.step(20_001);
  assert.equal(r.outcome.ok, false);
  assert.equal(r.outcome.code, "invalid");
  assert.equal(lab.snapshot().elapsedS, 0);
});

test("Nova is generated, limited to one, and removable", async () => {
  const { lab } = await load();
  lab.reset();
  const l = lab.limits();
  assert.deepEqual(lab.addPlanet((l.addOrbitMinM + l.addOrbitMaxM) / 2, l.addMassMinKg * 100), {
    ok: true,
  });
  const nova = lab.snapshot().bodies.at(-1);
  assert.equal(nova.name, "Nova");
  assert.equal(nova.generated, true);
  assert.equal(nova.catalogMassKg, null);
  assert.equal(lab.addPlanet(l.addOrbitMinM, l.addMassMinKg).code, "invalid");
  assert.equal(lab.removeBody(0).code, "invalid");
  assert.deepEqual(lab.removeBody(5), { ok: true });
  assert.equal(lab.snapshot().bodies.length, 5);
  // v1.1 #2: one Nova at a time; a new one may follow a removal.
  assert.deepEqual(lab.addPlanet(l.addOrbitMinM, l.addMassMinKg), { ok: true });
});

// ---- wasm-v1.2 presets ---------------------------------------------------------------------

const HORIZONS = [
  "Sun",
  "Mercury",
  "Venus",
  "Earth",
  "Mars",
  "Jupiter",
  "Saturn",
  "Uranus",
  "Neptune",
  "Moon",
  "Pluto",
];

test("v1.2: presets are listed with epochs and init ends on preset 0", async () => {
  const { lab } = await load();
  lab.reset();
  const presets = lab.listPresets();
  assert.ok(presets.length >= 2);
  assert.equal(presets[0].id, 0);
  assert.equal(presets[0].epochJdTdb, null);
  assert.equal(presets[1].name, "Solar System (JPL Horizons)");
  assert.equal(presets[1].epochJdTdb, 2461041.5); // 2026-01-01 00:00 TDB
  const s = lab.snapshot();
  assert.equal(s.preset, 0);
  assert.equal(s.epochJdTdb, null);
  assert.equal(s.bodies.length, 5);
});

test("v1.2: loading the Horizons preset builds it at t = 0 with its epoch", async () => {
  const { lab } = await load();
  lab.reset();
  lab.step(48);
  assert.deepEqual(lab.loadPreset(1), { ok: true });
  const s = lab.snapshot();
  assert.ok(isValidSnapshot(s));
  assert.equal(s.preset, 1);
  assert.equal(s.epochJdTdb, 2461041.5);
  assert.equal(s.elapsedS, 0);
  assert.deepEqual(
    s.bodies.map((b) => b.name),
    HORIZONS,
  );
  for (const b of s.bodies) {
    assert.equal(b.generated, false);
    assert.ok(b.catalogMassKg > 0, `${b.name} catalog mass`);
  }
  assert.deepEqual(lab.step(24).outcome, { ok: true });
  assert.equal(lab.snapshot().epochJdTdb, 2461041.5, "epoch is fixed at t = 0");
});

test("v1.2: switching is atomic: an unknown preset leaves the run unchanged", async () => {
  const { lab, raw } = await load();
  lab.reset();
  lab.loadPreset(1);
  lab.step(24);
  const before = lab.snapshot();
  assert.equal(lab.loadPreset(raw.lab_preset_count()).code, "invalid");
  assert.equal(lab.loadPreset(99).code, "invalid");
  assert.deepEqual(lab.snapshot(), before);
});

test("v1.2: reset restores the current preset", async () => {
  const { lab } = await load();
  lab.reset();
  lab.loadPreset(1);
  const fresh = lab.snapshot();
  assert.deepEqual(lab.removeBody(10), { ok: true }); // Pluto
  lab.step(24);
  assert.deepEqual(lab.reset(), { ok: true });
  assert.deepEqual(lab.snapshot(), fresh);
  assert.deepEqual(lab.loadPreset(0), { ok: true });
  assert.equal(lab.snapshot().epochJdTdb, null);
  assert.equal(lab.snapshot().bodies.length, 5);
});
