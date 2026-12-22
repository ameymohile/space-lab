// galaxy-unit gate (TASK-0057, galaxy-v1). Loads the real apps/web/public/lab.wasm in Node and
// drives apps/web/src/galaxy/worker.ts: the gal_* exports, the GALAXY_LIMITS edges, snapshots
// (copied, transferred, disk 1 first) and the worker request handler.
// Prints "SKIPPED: ..." and exits 0 if lab.wasm has not been built (npm run build:wasm).
// Run: node tests/e2e/galaxy-unit.mjs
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

const worker = await import("../../apps/web/src/galaxy/worker.ts");
const { asGalaxyExports, createGalaxyRuntime, GALAXY_LIMITS, reset, step } = worker;

const loadExports = async () =>
  (await WebAssembly.instantiate(readFileSync(wasmPath), {})).instance.exports;

const BASE = {
  m1: 1e11,
  m2: 1e11,
  rPeriKpc: 25,
  e: 1,
  incl1Deg: 0,
  incl2Deg: 0,
  nPerDisk: 200,
  diskRKpc: 15,
  softeningKpc: 0,
  seed: 7,
};

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

test("exports answer NOT_READY / NaN / 0 before gal_reset", async () => {
  const gal = asGalaxyExports(await loadExports());
  assert.equal(gal.gal_step(1, 1), 4);
  assert.ok(Number.isNaN(gal.gal_time_myr()));
  assert.equal(gal.gal_count(), 0);
  assert.equal(gal.gal_positions_ptr(), 0);
  assert.ok(Number.isNaN(gal.gal_energy_drift()));
  assert.throws(() => step(gal, 1, 1), /Reset it first\./);
});

test("GALAXY_LIMITS match lab.wasm at every edge", async () => {
  const gal = asGalaxyExports(await loadExports());
  const L = GALAXY_LIMITS;
  const call = (p) =>
    gal.gal_reset(
      p.m1,
      p.m2,
      p.rPeriKpc,
      p.e,
      p.incl1Deg,
      p.incl2Deg,
      p.nPerDisk,
      p.diskRKpc,
      p.softeningKpc,
      p.seed,
    );
  const small = { ...BASE, nPerDisk: 3 };
  const edges = [
    ["m1", L.massMsun],
    ["m2", L.massMsun],
    ["rPeriKpc", L.rPeriKpc],
    ["e", L.e],
    ["incl1Deg", L.inclDeg],
    ["incl2Deg", L.inclDeg],
    ["nPerDisk", L.nPerDisk],
    ["diskRKpc", L.diskRKpc],
    ["softeningKpc", L.softeningKpc],
  ];
  for (const [key, { min, max }] of edges) {
    const integer = key === "nPerDisk";
    for (const v of [min, max]) assert.equal(call({ ...small, [key]: v }), 0, `${key} = ${v}`);
    const below = integer ? min - 1 : min - Math.max(Math.abs(min) * 1e-6, 1e-9);
    const above = integer ? max + 1 : max * (1 + 1e-6) + 1e-9;
    for (const v of [below, above, Number.NaN]) {
      if (integer && v < 0) continue; // u32 argument: -1 wraps, not a meaningful probe
      assert.equal(call({ ...small, [key]: v }), 1, `${key} = ${v}`);
      assert.throws(() => reset(gal, { ...small, [key]: v }), /^Error: Choose .*\.$/);
    }
  }
  assert.equal(call(small), 0);
  assert.equal(gal.gal_step(L.stepsPerCall.max + 1, 1), 1);
  assert.equal(gal.gal_step(1, 0), 1);
  assert.equal(gal.gal_step(1, L.dtMyr.max), 0);
  assert.equal(gal.gal_step(1, L.dtMyr.max * (1 + 1e-9)), 1);
});

test("reset and step return copied snapshots, disk 1 first, around the right centres", async () => {
  const gal = asGalaxyExports(await loadExports());
  const s0 = reset(gal, BASE);
  assert.equal(s0.timeMyr, 0);
  assert.equal(s0.positions.length, 3 * 2 * BASE.nPerDisk);
  assert.ok(s0.positions.buffer !== gal.memory.buffer, "a copy, not a view");
  for (let i = 0; i < 2 * BASE.nPerDisk; i += 1) {
    const p = [s0.positions[3 * i], s0.positions[3 * i + 1], s0.positions[3 * i + 2]];
    const own = s0.centres[i < BASE.nPerDisk ? 0 : 1];
    const r = dist(p, own);
    assert.ok(r >= 0.2 * BASE.diskRKpc - 1e-3 && r <= BASE.diskRKpc + 1e-3, `particle ${i}: ${r}`);
  }
  // Barycentre of equal masses at the origin.
  for (let k = 0; k < 3; k += 1) {
    assert.ok(Math.abs(s0.centres[0][k] + s0.centres[1][k]) < 1e-9);
  }
  const s1 = step(gal, 100, 2);
  assert.ok(Math.abs(s1.timeMyr - 200) < 1e-9);
  assert.ok(Math.abs(s1.drift) < 1e-6, `drift ${s1.drift}`);
  assert.notDeepEqual(s1.positions, s0.positions);
  assert.equal(s0.positions.length, 3 * 2 * BASE.nPerDisk, "earlier snapshot untouched");
  assert.throws(() => step(gal, 1.5, 1), /whole number of steps/);
  assert.throws(() => step(gal, 1, -1), /time step/);
});

test("worker runtime answers every galaxy-v1 request and rejects bad input readably", async () => {
  const replies = [];
  const handle = createGalaxyRuntime({
    load: loadExports,
    post: (reply, transfer) => replies.push({ reply, transfer }),
  });
  const last = () => replies.at(-1);

  await handle({ id: 1, op: "step", n: 1, dtMyr: 1 });
  assert.equal(last().reply.ok, false, "requests before init are refused");

  await handle({ id: 2, op: "init" });
  assert.deepEqual(last().reply, { id: 2, ok: true, value: null });

  await handle({ id: 3, op: "step", n: 1, dtMyr: 1 });
  assert.equal(last().reply.ok, false);
  assert.match(last().reply.message, /Reset it first\./);

  await handle({ id: 4, op: "reset", params: BASE });
  assert.equal(last().reply.ok, true);
  assert.equal(last().reply.value.positions.length, 3 * 2 * BASE.nPerDisk);
  assert.equal(last().transfer.length, 1);
  assert.equal(last().transfer[0], last().reply.value.positions.buffer);

  await handle({ id: 5, op: "step", n: 50, dtMyr: 1 });
  const v = last().reply.value;
  assert.equal(last().reply.ok, true);
  assert.ok(Math.abs(v.timeMyr - 50) < 1e-9);
  assert.equal(v.centres.length, 2);
  assert.ok(Number.isFinite(v.drift));

  for (const [id, req] of [
    [6, { op: "reset", params: { ...BASE, nPerDisk: 0 } }],
    [7, { op: "reset", params: { ...BASE, e: -1 } }],
    [8, { op: "reset", params: { ...BASE, seed: -1 } }],
    [9, { op: "step", n: 10_001, dtMyr: 1 }],
    [10, { op: "step", n: 1, dtMyr: 0 }],
  ]) {
    await handle({ id, ...req });
    assert.equal(last().reply.ok, false, `${req.op} should reject`);
    assert.equal(last().reply.id, id);
    assert.match(last().reply.message, /^[A-Z].*\.$/, "a readable sentence");
  }
  // A rejected reset keeps the running encounter.
  await handle({ id: 11, op: "step", n: 1, dtMyr: 1 });
  assert.ok(Math.abs(last().reply.value.timeMyr - 51) < 1e-9);
});

test("a lab.wasm without the galaxy-v1 exports is refused by name", async () => {
  const replies = [];
  const handle = createGalaxyRuntime({
    load: async () => ({ memory: new WebAssembly.Memory({ initial: 1 }) }),
    post: (reply) => replies.push(reply),
  });
  await handle({ id: 1, op: "init" });
  assert.equal(replies[0].ok, false);
  assert.match(replies[0].message, /gal_reset/);
});

// TASK-0104 (WALKTHROUGH-0100 M5): playback rate and the following camera are presentation only.
test("playback rate: speed factor, slow motion within ±200 Myr of the first pericentre", async () => {
  const { cameraFitKpc, PLAY_SECONDS, playbackRate, SLOW_FACTOR, SLOW_WINDOW_MYR, SPEEDS } =
    await import("../../apps/web/src/galaxy/playback.ts");
  assert.equal(SLOW_WINDOW_MYR, 200);
  assert.deepEqual(
    SPEEDS.map((s) => [s.id, s.factor]),
    [
      ["slow", 0.25],
      ["normal", 1],
      ["fast", 2],
    ],
  );
  const base = 1700 / PLAY_SECONDS;
  // Far from pericentre: the speed factor alone.
  for (const { factor } of SPEEDS) {
    const r = playbackRate({ endMyr: 1700, factor, slowNear: true, tMyr: 1000, periMyr: 200 });
    assert.equal(r.slowed, false);
    assert.equal(r.myrPerS, base * factor);
  }
  // Inside the window (both edges included), slowed; with the option off, not.
  for (const t of [0, 200, 400]) {
    const r = playbackRate({ endMyr: 1700, factor: 1, slowNear: true, tMyr: t, periMyr: 200 });
    assert.equal(r.slowed, true, `t = ${t}`);
    assert.equal(r.myrPerS, base * SLOW_FACTOR);
  }
  const off = playbackRate({ endMyr: 1700, factor: 1, slowNear: false, tMyr: 200, periMyr: 200 });
  assert.deepEqual(off, { myrPerS: base, slowed: false });
  // Camera fit: both disks at small separation, 1.6 × separation once they are far apart.
  assert.equal(cameraFitKpc(15, 10), 120);
  assert.equal(cameraFitKpc(15, 500), 800);
});
