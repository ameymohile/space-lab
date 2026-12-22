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

const { asKerrExports, asLabExports, createLab, Status, isValidSnapshot } = await import(
  "../../apps/web/src/sim/abi.ts"
);
const { createRuntime } = await import("../../apps/web/src/sim/worker.ts");

const load = async () => {
  const { instance } = await WebAssembly.instantiate(readFileSync(wasmPath), {});
  const raw = asLabExports(instance.exports);
  return { raw, lab: createLab(raw) };
};

test("Kerr observables work before reset and reject invalid scalar selectors", async () => {
  const { instance } = await WebAssembly.instantiate(readFileSync(wasmPath), {});
  const k = asKerrExports(instance.exports);
  const c = 299_792_458;
  const gm = c * c;
  const equator = Math.PI / 2;
  const near = (x, expected) => assert.ok(Math.abs(x - expected) < 1e-13, `${x} vs ${expected}`);
  // Bardeen, Press & Teukolsky (1972), eqs. 2.5–7, 2.12, 2.16, 2.18 and 2.20.
  near(k.kerr_outer_horizon(gm, 0.6), 1.8);
  near(k.kerr_inner_horizon(gm, 0.6), 0.2);
  near(k.kerr_ergosphere(gm, 0.6, equator), 2);
  near(k.kerr_photon_orbit(gm, 0.5, 1), 2.3472963553338606);
  near(k.kerr_isco(gm, 0.5, -1), 7.554584714512358);
  near(k.kerr_efficiency(0.5, 1), 0.0821179933392242);
  near(k.kerr_orbital_omega(gm, 0.5, 4, -1) / c, -1 / 7.5);
  near(k.kerr_frame_dragging(gm, 0.5, 2, equator) / c, 1 / 9);
  near(k.kerr_shadow(gm, 0, 0, 4, 1, 1), Math.sqrt(27));
  // Equatorial light rings have signed impact parameter 1/Ω in c = 1 units.
  for (const [sign, index] of [
    [1, 32],
    [-1, 0],
  ]) {
    const r = k.kerr_photon_orbit(gm, 0.9, sign);
    near(
      k.kerr_shadow(gm, 0.9, equator, 64, index, 0),
      -c / k.kerr_orbital_omega(gm, 0.9, r, sign),
    );
    near(k.kerr_shadow(gm, 0.9, equator, 64, index, 1), 0);
  }
  for (const bad of [0, 0.5, 2, NaN, Infinity]) {
    assert.ok(Number.isNaN(k.kerr_isco(gm, 0.5, bad)));
    assert.ok(Number.isNaN(k.kerr_efficiency(0.5, bad)));
  }
  for (const [n, index, axis] of [
    [3.5, 0, 0],
    [16385, 0, 0],
    [4, -1, 0],
    [4, 1.5, 0],
    [4, 4, 0],
    [4, NaN, 1],
    [4, 2 ** 32, 1],
    [4, 0, 2],
  ]) {
    assert.ok(Number.isNaN(k.kerr_shadow(gm, 0.5, equator, n, index, axis)));
  }
  assert.ok(Number.isNaN(k.kerr_outer_horizon(gm, 1)));
  assert.ok(Number.isNaN(k.kerr_frame_dragging(gm, 0, 2, 0)));
  assert.equal(instance.exports.lab_step(1), Status.notReady);
});

test("kerr_ray (wasm-v1.15) traces before reset and rejects invalid input", async () => {
  const { instance } = await WebAssembly.instantiate(readFileSync(wasmPath), {});
  const k = asKerrExports(instance.exports);
  const c = 299_792_458;
  const gm = c * c; // 1 m per GM/c²
  const ray = (spin, inc, a, b, dIn, dOut) =>
    [0, 1, 2, 3, 4, 5].map((f) => k.kerr_ray(gm, spin, inc, a, b, dIn, dOut, f));
  // Centre of the shadow: captured, sky and disk fields NaN.
  const cap = ray(0.9, 1, 0, 0, 0, 0);
  assert.equal(cap[0], 1);
  for (const f of [1, 2, 3, 4]) assert.ok(Number.isNaN(cap[f]));
  // Spin 0, equatorial, b = 10: phi = pi + rel_deflection (wasm-v1.8).
  const esc = ray(0, Math.PI / 2, 10, 0, 0, 0);
  assert.equal(esc[0], 0);
  assert.ok(Math.abs(esc[1] - Math.PI / 2) < 1e-12);
  const delta = instance.exports.rel_deflection(2, 10);
  assert.ok(Math.abs(esc[2] - (Math.PI + delta)) < 1e-6, `${esc[2]} vs ${Math.PI + delta}`);
  assert.equal(esc[5], 0);
  // Capture boundary straddles kerr_shadow (here spin 0.9, edge-on, prograde side).
  const edge = k.kerr_shadow(gm, 0.9, Math.PI / 2, 64, 32, 0);
  assert.equal(k.kerr_ray(gm, 0.9, Math.PI / 2, edge * 0.999, 0, 0, 0, 0), 1);
  assert.equal(k.kerr_ray(gm, 0.9, Math.PI / 2, edge * 1.001, 0, 0, 0, 0), 0);
  // Face-on disk hit: g = sqrt(1 - 3/r) at spin 0.
  const hit = ray(0, 0, 0, 12, 6, 30);
  assert.equal(hit[0], 2);
  assert.ok(Math.abs(hit[4] - Math.sqrt(1 - 3 / hit[3])) < 1e-12);
  assert.ok(Number.isNaN(hit[1]) && Number.isNaN(hit[2]));
  assert.equal(hit[5], 0);
  // Approaching (left, alpha < 0) side is blueshifted relative to the receding side.
  const left = k.kerr_ray(gm, 0.5, 1.3, -8, -1, 6, 30, 4);
  const right = k.kerr_ray(gm, 0.5, 1.3, 8, -1, 6, 30, 4);
  assert.ok(left > right, `${left} vs ${right}`);
  for (const args of [
    [gm, 1, 1, 5, 5, 0, 0, 0],
    [gm, 0.5, -0.1, 5, 5, 0, 0, 0],
    [gm, 0.5, 1, 1001, 5, 0, 0, 0],
    [gm, 0.5, 1, 5, Number.NaN, 0, 0, 0],
    [gm, 0.5, 1, 5, 5, 1.5, 30, 0],
    [gm, 0.5, 1, 5, 5, 30, 30, 0],
    [gm, 0.5, 1, 5, 5, Number.NaN, 0, 0],
    [gm, 0.5, 1, 5, 5, 0, 0, 6],
    [gm, 0.5, 1, 5, 5, 0, 0, 0.5],
    [0, 0.5, 1, 5, 5, 0, 0, 0],
  ]) {
    assert.ok(Number.isNaN(k.kerr_ray(...args)), JSON.stringify(args));
  }
});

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
  assert.deepEqual(lab.step(0), { outcome: { ok: true }, taken: 0, merges: [] });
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

// ---- wasm-v1.3 to v1.5 builder, derived values, merges (worker-v1.3, TASK-0027) ---------------

const AU = 1.495978707e11;
const DAY = 86_400;
const EMPTY = 2;
const near = (actual, expected, rel, what) =>
  assert.ok(Math.abs(actual / expected - 1) <= rel, `${what}: ${actual} vs ${expected}`);

/** A loaded lab with presets and builder options listed, as the worker does at init. */
const ready = async () => {
  const { lab, raw } = await load();
  lab.reset();
  const presets = lab.listPresets();
  const builder = lab.listBuilder();
  return { lab, raw, presets, builder };
};

test("v1.3: Empty space is listed; templates and star kinds carry limits and defaults", async () => {
  const { lab, presets, builder } = await ready();
  assert.deepEqual(presets[EMPTY], { id: EMPTY, name: "Empty space", epochJdTdb: null });
  assert.equal(lab.snapshot().preset, 0, "builder probing ends on preset 0");
  assert.equal(lab.snapshot().bodies.length, 5);
  assert.equal(builder.templates.length, 18);
  assert.equal(builder.starKinds.length, 6);
  for (const o of [...builder.templates, ...builder.starKinds]) {
    assert.ok(o.minKg > 0 && o.minKg <= o.defaultKg && o.defaultKg <= o.maxKg, o.name);
  }
  const earth = builder.templates[2];
  assert.equal(earth.name, "Earth");
  assert.equal(earth.defaultKg, lab.snapshot().bodies[3].catalogMassKg);
  const superEarth = builder.templates[10];
  assert.equal(superEarth.name, "Super-Earth");
  near(superEarth.defaultKg, 3.24 * earth.defaultKg, 1e-9, "super-Earth default");
  const blackHole = builder.starKinds[5];
  assert.equal(blackHole.name, "Black hole");
  near(blackHole.defaultKg, 10 * 1.98841e30, 1e-3, "black hole default");
});

test("v1.3: an empty preset is a valid, non-runnable snapshot and refuses steps", async () => {
  const { lab } = await ready();
  assert.deepEqual(lab.loadPreset(EMPTY), { ok: true });
  const s = lab.snapshot();
  assert.ok(isValidSnapshot(s));
  assert.equal(s.runnable, false);
  assert.equal(s.bodies.length, 0);
  assert.equal(lab.runnable(), false);
  assert.equal(lab.step(1).outcome.code, "notReady");
  // One star: still not runnable, but readable.
  assert.deepEqual(lab.addStar(1, [0, 0, 0], [0, 0, 0]), { ok: true });
  const one = lab.snapshot();
  assert.equal(one.runnable, false);
  assert.equal(one.bodies[0].kind, "star");
  assert.equal(one.bodies[0].name, "Star 1");
  assert.equal(one.bodies[0].generated, true);
});

test("v1.3: a Sun-like star plus a super-Earth is runnable with plausible derived values", async () => {
  const { lab } = await ready();
  lab.loadPreset(EMPTY);
  assert.deepEqual(lab.addStar(1, [0, 0, 0], [0, 0, 0]), { ok: true });
  assert.deepEqual(lab.addBody(10, 0, AU, null), { ok: true });
  const s = lab.snapshot();
  assert.ok(isValidSnapshot(s));
  assert.equal(s.runnable, true);
  const [star, planet] = s.bodies;
  assert.equal(star.kind, "star");
  assert.ok(star.teffK > 5000 && star.teffK < 6500, `T_eff ${star.teffK}`);
  assert.ok(star.luminosityW > 1e26, `L ${star.luminosityW}`);
  assert.equal(star.stellarProvenance, "zeroAgeFit");
  assert.equal(star.derived.host, null);
  assert.equal(star.derived.equilibriumK, null);
  assert.equal(planet.kind, "planet");
  assert.equal(planet.name, "Super-Earth 1");
  assert.equal(planet.generated, true);
  assert.equal(planet.teffK, null);
  assert.equal(planet.stellarProvenance, null);
  assert.equal(planet.derived.host, 0);
  near(planet.derived.semiMajorAxisM, AU, 1e-6, "a");
  assert.ok(planet.derived.eccentricity < 1e-6, `e ${planet.derived.eccentricity}`);
  assert.ok(planet.derived.periodS > 300 * DAY && planet.derived.periodS < 450 * DAY);
  assert.ok(planet.derived.equilibriumK > 200 && planet.derived.equilibriumK < 320);
  assert.ok([-1, 0, 1].includes(planet.derived.habitable));
  assert.deepEqual(lab.step(24).outcome, { ok: true });
});

test("v1.16: a circumbinary planet reports the pair as host; an older reader fails safe", async () => {
  const { lab, raw } = await ready();
  lab.loadPreset(EMPTY);
  assert.deepEqual(lab.addStar(1, [0, 0, 0], [0, 0, 0]), { ok: true });
  assert.deepEqual(lab.addCompanion(1, 0, AU), { ok: true });
  assert.deepEqual(lab.addBody(10, 0, 0.3 * AU, null), { ok: true });
  // TASK-0103's placeCircumbinary, by hand: 4 au from the barycentre, circular about M1 + M2 + m.
  const [s0, s1, p] = lab.snapshot().bodies;
  const m = s0.massKg + s1.massKg;
  const mean = (k, key) => (s0.massKg * s0[key][k] + s1.massKg * s1[key][k]) / m;
  const [dx, dy] = [s1.positionM[0] - s0.positionM[0], s1.positionM[1] - s0.positionM[1]];
  const n = Math.hypot(dx, dy);
  const sense = Math.sign(
    dx * (s1.velocityMS[1] - s0.velocityMS[1]) - dy * (s1.velocityMS[0] - s0.velocityMS[0]),
  );
  const [ux, uy] = [(-sense * dy) / n, (sense * dx) / n];
  const r = 4 * AU;
  const v = Math.sqrt((6.6743e-11 * (m + p.massKg)) / r);
  const placed = lab.setState(
    2,
    [mean(0, "positionM") + r * ux, mean(1, "positionM") + r * uy, mean(2, "positionM")],
    [
      mean(0, "velocityMS") - sense * v * uy,
      mean(1, "velocityMS") + sense * v * ux,
      mean(2, "velocityMS"),
    ],
  );
  assert.deepEqual(placed, { ok: true });
  const s = lab.snapshot();
  assert.ok(isValidSnapshot(s));
  const planet = s.bodies[2];
  assert.equal(planet.derived.host, null);
  assert.deepEqual(planet.derived.pair, [0, 1]);
  near(planet.derived.semiMajorAxisM, r, 1e-9, "a about the barycentre");
  const period = 2 * Math.PI * Math.sqrt(r ** 3 / (6.6743e-11 * (m + planet.massKg)));
  near(planet.derived.periodS, period, 1e-4, "period from the combined mass");
  assert.equal(s.bodies[0].derived.pair, null);
  assert.equal(s.bodies[1].derived.host, 0);
  // The raw encoding: field 0 is the sentinel −1, fields 10 and 11 the stars.
  assert.equal(raw.lab_derived(2, 0), -1);
  assert.deepEqual([raw.lab_derived(2, 10), raw.lab_derived(2, 11)], [0, 1]);
  // A pre-v1.16 reader maps field 0 as `NaN ? null : value` and has no `pair`: host −1 is outside
  // [0, n), so its validator rejects the snapshot instead of naming one star as the host.
  const { pair: _ignored, ...old } = planet.derived;
  const olderReader = {
    ...s,
    bodies: s.bodies.map((b, i) => (i === 2 ? { ...b, derived: { ...old, host: -1 } } : b)),
  };
  assert.equal(isValidSnapshot(olderReader), false);
  // A pair must name two distinct stars, with no single host alongside it.
  const bad = (derived) => ({
    ...s,
    bodies: s.bodies.map((b, i) => (i === 2 ? { ...b, derived } : b)),
  });
  assert.equal(isValidSnapshot(bad({ ...planet.derived, pair: [0, 2] })), false);
  assert.equal(isValidSnapshot(bad({ ...planet.derived, pair: [1, 0] })), false);
  assert.equal(isValidSnapshot(bad({ ...planet.derived, host: 0 })), false);
});

test("v1.3: derived values for Earth and the Moon in the Horizons preset are plausible", async () => {
  const { lab } = await ready();
  lab.loadPreset(1);
  const s = lab.snapshot();
  assert.ok(isValidSnapshot(s));
  const [sun, , , earth] = s.bodies;
  const moon = s.bodies[9];
  assert.equal(sun.kind, "star");
  assert.equal(sun.stellarProvenance, "observed");
  assert.equal(sun.teffK, 5772);
  assert.equal(sun.luminosityW, 3.828e26);
  assert.equal(earth.kind, "planet");
  assert.equal(earth.generated, false);
  assert.equal(earth.derived.host, 0);
  near(earth.derived.semiMajorAxisM, AU, 0.02, "Earth a");
  assert.ok(earth.derived.eccentricity < 0.03, `Earth e ${earth.derived.eccentricity}`);
  near(earth.derived.periodS, 365.256 * DAY, 0.02, "Earth period");
  assert.ok(earth.derived.equilibriumK > 245 && earth.derived.equilibriumK < 265);
  assert.equal(earth.derived.habitable, 0);
  assert.equal(moon.name, "Moon");
  assert.equal(moon.kind, "moon");
  assert.equal(moon.derived.host, 3, "wasm-v1.5 Hill rule: the Moon orbits Earth");
  near(moon.derived.periodS, 27.3 * DAY, 0.05, "Moon sidereal period");
});

test("v1.4: the work budget makes a call return early; looping completes the request", async () => {
  const { lab } = await ready();
  lab.loadPreset(1);
  const first = lab.step(20_000);
  assert.deepEqual(first.outcome, { ok: true });
  assert.ok(first.taken > 0 && first.taken < 20_000, `taken ${first.taken}`);
  let total = first.taken;
  for (let calls = 0; total < 40_000 && calls < 10; calls++) {
    const r = lab.step(40_000 - total > 20_000 ? 20_000 : 40_000 - total);
    assert.deepEqual(r.outcome, { ok: true });
    total += r.taken;
  }
  assert.equal(total, 40_000);
  assert.equal(lab.snapshot().elapsedS, 40_000 * 3600);
});

/** Two Sun-like stars 0.2 au apart, closing at 200 km/s, offset by 1e8 m (well inside contact). */
const headOn = (lab) => {
  lab.loadPreset(EMPTY);
  assert.deepEqual(lab.addStar(1, [-0.1 * AU, 0, 0], [1e5, 0, 0]), { ok: true });
  assert.deepEqual(lab.addStar(1, [0.1 * AU, 1e8, 0], [-1e5, 0, 0]), { ok: true });
};

test("v1.4: a head-on builder pair merges into one non-runnable body", async () => {
  const { lab } = await ready();
  headOn(lab);
  assert.equal(lab.snapshot().runnable, true);
  const r = lab.step(200);
  assert.deepEqual(r.outcome, { ok: true });
  assert.equal(r.merges.length, 1);
  const [m] = r.merges;
  assert.deepEqual(new Set([m.survivor, m.absorbed]), new Set(["Star 1", "Star 2"]));
  assert.ok(m.timeS > 0 && m.timeS <= r.taken * 3600, `merge time ${m.timeS}`);
  const s = lab.snapshot();
  assert.ok(isValidSnapshot(s));
  assert.equal(s.runnable, false);
  assert.deepEqual(
    s.bodies.map((b) => b.name),
    [m.survivor],
  );
  assert.equal(lab.step(1).outcome.code, "notReady");
});

test("CODEX-0068 M2: cascade reports the same interval ends across call boundaries", async () => {
  const { mergeText } = await import("../../apps/web/src/ui/useSim.ts");
  const { lab } = await load();
  const cascade = (h, counts) => {
    assert.ok(lab.loadPreset(2).ok);
    assert.ok(lab.addStar(1, [0, 0, 0], [0, 0, 0]).ok);
    assert.ok(lab.addStar(1, [1.24e9, 0, 0], [-2e5, 0, 0]).ok);
    assert.ok(lab.addStar(5, [-1.45e9, 0, 0], [3e6, 0, 0]).ok);
    assert.ok(lab.setStepS(h).ok);
    return counts.flatMap((count) => {
      const result = lab.step(count);
      assert.ok(result.outcome.ok);
      assert.equal(result.taken, count);
      return result.merges;
    });
  };
  const split = cascade(120, [1, 1]);
  const batch = cascade(120, [2]);
  assert.deepEqual(
    split.map((m) => m.survivor),
    ["Star 1", "Star 3"],
  );
  assert.deepEqual(
    batch.map((m) => m.survivor),
    ["Star 3", "Star 3"],
  );
  // The interval ends match across call boundaries (the notice text now rounds them to days).
  assert.deepEqual(
    batch.map((m) => m.timeS),
    [120, 240],
  );
  assert.deepEqual(
    split.map((m) => m.timeS),
    [120, 240],
  );
  // TASK-0102: notices name the survivor and give the step end in days, rounded up (never down).
  assert.deepEqual(batch.map(mergeText), [
    "By day 0.1: Star 2 hit Star 3 and merged into it.",
    "By day 0.1: Star 1 hit Star 3 and merged into it.",
  ]);
  assert.deepEqual(split.map(mergeText), [
    "By day 0.1: Star 2 hit Star 1 and merged into it.",
    "By day 0.1: Star 1 hit Star 3 and merged into it.",
  ]);
  assert.deepEqual(
    cascade(240, [1]).map((m) => m.timeS),
    [240, 240],
  );
});

test("worker-v1.3 on the real engine: merged event, then a paused snapshot and a notice", async () => {
  const events = [];
  const clock = { t: 0 };
  let timer = null;
  const runtime = createRuntime({
    load: async () => (await WebAssembly.instantiate(readFileSync(wasmPath), {})).instance.exports,
    post: (e) => events.push(structuredClone(e)),
    now: () => clock.t,
    setInterval: (fn) => (timer = fn),
    clearInterval: () => (timer = null),
  });
  await runtime.handle({ type: "init" });
  const ready = events[0];
  assert.equal(ready.type, "ready");
  assert.equal(ready.templates.length, 18);
  assert.equal(ready.starKinds.length, 6);
  await runtime.handle({ type: "loadPreset", id: 1, preset: EMPTY });
  await runtime.handle({ type: "play" });
  assert.deepEqual(events.at(-1), {
    type: "halted",
    code: "notReady",
    message: "Add at least two bodies to run.",
  });
  await runtime.handle({
    type: "addStar",
    id: 2,
    kind: 1,
    positionM: [-0.1 * AU, 0, 0],
    velocityMS: [1e5, 0, 0],
  });
  await runtime.handle({
    type: "addStar",
    id: 3,
    kind: 1,
    positionM: [0.1 * AU, 1e8, 0],
    velocityMS: [-1e5, 0, 0],
  });
  assert.deepEqual(
    events
      .filter((e) => e.type === "edit")
      .slice(-2)
      .map((e) => e.ok),
    [true, true],
  );
  assert.equal(events.at(-1).snapshot.runnable, true);
  await runtime.handle({ type: "setRate", daysPerS: 20 });
  await runtime.handle({ type: "play" });
  for (let i = 0; i < 100 && timer; i++) {
    clock.t += 33;
    timer();
  }
  const types = events.map((e) => e.type);
  const at = types.indexOf("merged");
  assert.ok(at > 0, "a merged event was sent");
  assert.equal(events[at].merges.length, 1);
  assert.equal(types[at + 1], "snapshot");
  assert.equal(events[at + 1].running, false);
  assert.equal(events[at + 1].snapshot.bodies.length, 1);
  assert.equal(events[at + 1].snapshot.runnable, false);
  assert.equal(events[at + 2].type, "halted");
  assert.equal(events[at + 2].code, "notReady");
  assert.equal(timer, null);
  // setState on a builder body, then the run is runnable again after adding a body.
  await runtime.handle({ type: "addBody", id: 4, template: 2, host: 0, orbitM: AU, massKg: null });
  assert.equal(events.at(-1).snapshot.runnable, true);
  await runtime.handle({
    type: "setState",
    id: 5,
    index: 1,
    positionM: [1.1 * AU, 0, 0],
    velocityMS: [0, 2.9e4, 0],
  });
  const edit = events.filter((e) => e.type === "edit").at(-1);
  assert.deepEqual(edit, { type: "edit", id: 5, ok: true });
  const moved = events.at(-1).snapshot;
  assert.equal(moved.elapsedS, 0);
  assert.equal(moved.bodies[1].velocityMS[1] > 0, true);
});

test("v1.5 on the real engine: a Sun-like star aged 4.57 Gyr matches wasm-v1.7", async () => {
  const GYR = 1e9 * 365.25 * DAY;
  const { lab } = await ready();
  lab.loadPreset(EMPTY);
  assert.deepEqual(lab.addStar(1, [0, 0, 0], [0, 0, 0]), { ok: true });
  assert.deepEqual(lab.addBody(10, 0, AU, null), { ok: true });
  const young = lab.snapshot().bodies[0];
  assert.equal(young.ageS, 0);
  assert.equal(young.endState, "whiteDwarf");
  near(young.msLifetimeS / GYR, 11.0031, 1e-4, "t_MS");
  assert.deepEqual(lab.setStarAge(0, 4.57 * GYR), { ok: true });
  const s = lab.snapshot();
  assert.ok(isValidSnapshot(s));
  const star = s.bodies[0];
  assert.equal(star.stellarProvenance, "evolved");
  near(star.luminosityW / 3.828e26, 0.955962, 1e-5, "L");
  assert.ok(star.luminosityW > young.luminosityW, "an aged star is brighter");
  assert.equal(s.elapsedS, 0);
  const late = lab.setStarAge(0, 12 * GYR);
  assert.equal(late.ok, false);
  assert.match(late.message, /Older than this star's main-sequence lifetime \(11 Gyr\)/);
  const planet = lab.setStarAge(1, GYR);
  assert.match(planet.message, /Only generated main-sequence stars/);
  // 2 Msun: the age clamps to t_MS(2 Msun) and the mass edit reports it.
  assert.deepEqual(lab.setMass(0, 2 * 1.988_409_870_7e30), { ok: true });
  assert.equal(lab.ageClamped(), "clamped");
  lab.loadPreset(0);
  assert.equal(lab.snapshot().bodies[0].endState, "whiteDwarf", "present-day Sun");
  assert.equal(lab.snapshot().bodies[0].ageS, null);
  assert.match(lab.setStarAge(0, GYR).message, /present-day Sun uses observed values/);
});

// ---------- TASK-0044 "What if?" experiments on the real engine ----------
/** Steps `count` hours, looping over the engine's work budget. Throws on a halting outcome. */
const advance = (lab, count) => {
  let left = count;
  while (left > 0) {
    const { outcome, taken } = lab.step(Math.min(left, 20_000));
    assert.ok(outcome.ok, outcome.message);
    left -= taken;
  }
};
const named = (s, name) => s.bodies.find((b) => b.name === name);

test("TASK-0044 black hole: same orbits a year later, no luminous star, no T_eq", async () => {
  const runs = await Promise.all([load(), load()]);
  for (const { lab } of runs) {
    assert.deepEqual(lab.reset(), { ok: true });
    assert.deepEqual(lab.loadPreset(1), { ok: true });
  }
  const [swapped, plain] = runs.map((r) => r.lab);
  const sun = swapped.snapshot().bodies[0];
  assert.deepEqual(swapped.replaceStar(0, 5), { ok: true });
  let s = swapped.snapshot();
  const hole = s.bodies[0];
  assert.equal(hole.name, "Sun (black hole)");
  assert.equal(hole.kind, "blackHole");
  assert.equal(hole.massKg, sun.massKg);
  assert.equal(hole.luminosityW, null);
  assert.equal(named(s, "Earth").derived.equilibriumK, null);
  advance(swapped, 8766);
  advance(plain, 8766);
  s = swapped.snapshot();
  const p = plain.snapshot();
  const a = named(s, "Earth").derived.semiMajorAxisM;
  const a0 = named(p, "Earth").derived.semiMajorAxisM;
  assert.ok(Math.abs(a / a0 - 1) < 1e-12, `Earth a ${a} vs ${a0}`);
  assert.equal(named(s, "Earth").derived.equilibriumK, null);
  // A planet cannot be replaced; the reason names it.
  assert.match(swapped.replaceStar(3, 5).message, /Earth is not one/);
});

test("TASK-0044 double and remove Jupiter are accepted in the Horizons preset", async () => {
  const { lab } = await load();
  lab.reset();
  lab.loadPreset(1);
  const s = lab.snapshot();
  const j = s.bodies.findIndex((b) => b.name === "Jupiter");
  assert.deepEqual(lab.setMass(j, 2 * s.bodies[j].massKg), { ok: true });
  assert.equal(lab.snapshot().bodies[j].massKg, 2 * s.bodies[j].massKg);
  advance(lab, 24 * 365);
  lab.loadPreset(1);
  assert.deepEqual(lab.removeBody(j), { ok: true });
  assert.equal(named(lab.snapshot(), "Jupiter"), undefined);
  advance(lab, 24 * 365);
});

test("TASK-0044 rogue planet: unbound, passes ~1.4 au from the Sun and leaves", async () => {
  const { lab } = await load();
  lab.reset();
  lab.loadPreset(0);
  assert.deepEqual(lab.addBody(4, 0, 5.2 * AU, null), { ok: true });
  let s = lab.snapshot();
  const i = s.bodies.length - 1;
  assert.equal(s.bodies[i].name, "Jupiter 1");
  const sun = s.bodies[0];
  const pos = [sun.positionM[0] - 5 * AU, sun.positionM[1] + 2 * AU, 0];
  const vel = [sun.velocityMS[0] + 30_000, sun.velocityMS[1], 0];
  assert.deepEqual(lab.setState(i, pos, vel), { ok: true });
  const G = 6.6743e-11;
  let closest = Number.POSITIVE_INFINITY;
  for (let day = 0; day < 800; day += 5) {
    advance(lab, 120);
    s = lab.snapshot();
    const [r, v] = [s.bodies[i], s.bodies[0]];
    const d = Math.hypot(...r.positionM.map((x, k) => x - v.positionM[k]));
    const speed = Math.hypot(...r.velocityMS.map((x, k) => x - v.velocityMS[k]));
    assert.ok(speed > Math.sqrt((2 * G * (r.massKg + v.massKg)) / d), `bound at day ${day}`);
    closest = Math.min(closest, d);
  }
  assert.equal(s.bodies.length, 6, "no merge");
  assert.ok(closest > 1.2 * AU && closest < 1.6 * AU, `closest approach ${closest / AU} au`);
  console.log(
    `  rogue closest approach ${(closest / AU).toFixed(3)} au; Earth a now ${(named(s, "Earth").derived.semiMajorAxisM / AU).toFixed(5)} au`,
  );
});

// ---------- wasm-v1.10 / worker-v1.7 fast time (TASK-0047) ----------

test("wasm-v1.10: setStepS changes h without a reset; edits restore 3600 s", async () => {
  const { lab } = await load();
  lab.reset();
  assert.equal(lab.stepS(), 3600);
  assert.equal(lab.setStepS(10).code, "invalid");
  assert.equal(lab.setStepS(Number.NaN).code, "invalid");
  lab.step(2);
  assert.deepEqual(lab.setStepS(86_400), { ok: true });
  assert.equal(lab.elapsedS(), 7200);
  lab.step(3);
  assert.equal(lab.elapsedS(), 7200 + 3 * 86_400);
  assert.equal(lab.lastWork(), 3 * 10 * 2, "five bodies, ten pairs, two sweeps per step");
  assert.equal(lab.snapshot().stepS, 86_400);
  lab.reset();
  assert.equal(lab.stepS(), 3600);
});

test("worker-v1.7: at 1 Myr/s on the real engine the worker climbs above 3600 s and says why", async () => {
  const { raw } = await load();
  const events = [];
  let timer = null;
  const runtime = createRuntime({
    load: async () => raw,
    post: (e) => events.push(e),
    now: () => performance.now(),
    setInterval: (fn) => {
      timer = fn;
      return 1;
    },
    clearInterval: () => {
      timer = null;
    },
  });
  await runtime.handle({ type: "init" });
  await runtime.handle({ type: "setRate", daysPerS: 365_250_000 });
  await runtime.handle({ type: "play" });
  const end = performance.now() + 2500;
  while (performance.now() < end && timer) {
    timer();
    await new Promise((r) => setTimeout(r, 33));
  }
  await runtime.handle({ type: "pause" });
  const running = events.filter((e) => e.type === "snapshot" && e.running);
  const last = running.at(-1).snapshot;
  console.log(
    `  real engine, preset 0 at 1 Myr/s: h = ${last.stepS} s, achieved ${last.achievedDaysPerS?.toFixed(0)} d/s, limit ${last.limit}`,
  );
  assert.ok(last.stepS > 3600, `h stayed at ${last.stepS}`);
  assert.ok(last.achievedDaysPerS > 0 && last.achievedDaysPerS < 365_250_000);
  assert.equal(last.limit, "budget");
  assert.ok(!events.some((e) => e.type === "halted"));
});
