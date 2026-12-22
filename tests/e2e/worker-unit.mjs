// Worker runtime check without a browser or lab.wasm. Drives the real createRuntime (worker.ts)
// and abi.ts wrapper against a small JavaScript stand-in that implements the wasm-v1 ABI, with a
// fake clock and manual ticks. Run: node tests/e2e/worker-unit.mjs
import "./ts-hooks.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";

const { createRuntime } = await import("../../apps/web/src/sim/worker.ts");
const { planTick, TICK_MS, TICK_STEP_CEILING, MAX_TICK_GAP_MS, createLab, asLabExports } =
  await import("../../apps/web/src/sim/abi.ts");

const STEP_S = 3600;
const EARTH = 5.972e24;
const AU = 1.495978707e11;
const SEED = [
  ["Sun", 1.989e30, 6.957e8, 0],
  ["Mercury", 3.301e23, 2.44e6, 0.387 * AU],
  ["Venus", 4.867e24, 6.052e6, 0.723 * AU],
  ["Earth", EARTH, 6.371e6, AU],
  ["Mars", 6.417e23, 3.39e6, 1.524 * AU],
];

const EPOCH_2026 = 2461041.5; // 2026-01-01 00:00 TDB
/** Mock presets: 0 idealized (no epoch), 1 an epoch preset with a different body set. */
const PRESETS = [
  { name: "Inner Solar System (idealized)", epoch: Number.NaN, seed: SEED },
  {
    name: "Solar System (JPL Horizons)",
    epoch: EPOCH_2026,
    seed: [...SEED, ["Jupiter", 1.898e27, 6.9911e7, 5.2 * AU], ["Moon", 7.342e22, 1.7374e6, AU]],
  },
];

/** JS stand-in for lab.wasm. Physics is a placeholder; only the ABI behaviour matters here. */
function mockLab({ maxStepsPerCall = 20_000, encounterAfter = Infinity, trapOnStep = false } = {}) {
  const memory = new WebAssembly.Memory({ initial: 1 });
  const names = new Map();
  let cursor = 0;
  const intern = (name) => {
    if (!names.has(name)) {
      const bytes = new TextEncoder().encode(name);
      new Uint8Array(memory.buffer, cursor, bytes.length).set(bytes);
      names.set(name, [cursor, bytes.length]);
      cursor += bytes.length;
    }
    return names.get(name);
  };
  let bodies = null;
  let elapsed = 0;
  let total = 0;
  let taken = 0;
  const build = (config) =>
    config.map(([name, mass, radius, orbit, catalog]) => ({
      name,
      mass,
      radius,
      orbit,
      catalog,
      pos: [orbit, 0, 0],
      vel: [0, orbit === 0 ? 0 : 30_000, 0],
    }));
  const config = () => bodies.map((b) => [b.name, b.mass, b.radius, b.orbit, b.catalog]);
  const rebuild = (cfg) => {
    bodies = build(cfg);
    elapsed = 0;
    if (knobs.corruptAfterRebuild) knobs.energy = Number.NaN;
    return 0;
  };
  const calls = { step: [], body: 0, loadPreset: [] };
  let current = 0;
  /** Fault injection: override count, energy drift or one catalog mass after the fact. */
  const knobs = { count: null, energy: null, catalog: null, corruptAfterRebuild: false };
  const exports = {
    memory,
    lab_reset: () => rebuild(PRESETS[current].seed.map(([n, m, r, o]) => [n, m, r, o, m])),
    lab_preset_count: () => PRESETS.length,
    lab_preset_name_ptr: (id) => (PRESETS[id] ? intern(PRESETS[id].name)[0] : 0),
    lab_preset_name_len: (id) => (PRESETS[id] ? intern(PRESETS[id].name)[1] : 0),
    lab_load_preset: (id) => {
      calls.loadPreset.push(id);
      if (!PRESETS[id]) return 1;
      current = id;
      return exports.lab_reset();
    },
    lab_epoch_jd_tdb: () => (bodies ? PRESETS[current].epoch : Number.NaN),
    lab_set_mass: (i, m) => {
      if (!bodies) return 4;
      const b = bodies[i];
      if (!b) return 1;
      const ok = Number.isNaN(b.catalog)
        ? m >= 0.01 * EARTH && m <= 10 * EARTH
        : m >= 0.1 * b.catalog && m <= 10 * b.catalog;
      if (!ok) return 1;
      const cfg = config();
      cfg[i][1] = m;
      return rebuild(cfg);
    },
    lab_add_planet: (orbit, mass) => {
      if (!bodies) return 4;
      if (bodies.some((b) => b.name === "Nova")) return 1;
      if (orbit < 0.3 * AU || orbit > 2 * AU || mass < 0.01 * EARTH || mass > 10 * EARTH) return 1;
      return rebuild([...config(), ["Nova", mass, 6e6, orbit, Number.NaN]]);
    },
    lab_remove_body: (i) => {
      if (!bodies) return 4;
      if (i < 1 || i >= bodies.length || bodies.length <= 2) return 1;
      return rebuild(config().filter((_, k) => k !== i));
    },
    lab_step: (count) => {
      calls.step.push(count);
      if (trapOnStep) throw new WebAssembly.RuntimeError("unreachable");
      if (!bodies) return 4;
      if (count > maxStepsPerCall) return 1;
      taken = 0;
      for (let k = 0; k < count; k++) {
        if (total >= encounterAfter) return 2;
        for (const b of bodies) for (let d = 0; d < 3; d++) b.pos[d] += b.vel[d] * STEP_S;
        elapsed += STEP_S;
        total += 1;
        taken += 1;
      }
      return 0;
    },
    lab_steps_taken: () => taken,
    lab_body_count: () => knobs.count ?? (bodies ? bodies.length : 0),
    lab_body: (i, f) => {
      calls.body += 1;
      if (f === 9 && knobs.catalog !== null && i === 1) return knobs.catalog;
      const b = bodies?.[i];
      if (!b) return Number.NaN;
      return [b.mass, b.radius, ...b.pos, ...b.vel, b.orbit, b.catalog][f] ?? Number.NaN;
    },
    lab_name_ptr: (i) => (bodies?.[i] ? intern(bodies[i].name)[0] : 0),
    lab_name_len: (i) => (bodies?.[i] ? intern(bodies[i].name)[1] : 0),
    lab_elapsed_s: () => elapsed,
    lab_energy_drift: () => knobs.energy ?? 0,
    lab_momentum_drift: () => 0,
    lab_angular_drift: () => 0,
    lab_limit: (k) =>
      [0.1, 10, 0.3 * AU, 2 * AU, 0.01 * EARTH, 10 * EARTH, STEP_S, maxStepsPerCall][k] ??
      Number.NaN,
  };
  return { exports, calls, knobs };
}

/** Builds a runtime with a fake clock, a recorded event list and a manual interval. */
function harness(options = {}, load) {
  const lab = mockLab(options);
  const events = [];
  const clock = { t: 1000 };
  const timers = new Set();
  const runtime = createRuntime({
    load: load ?? (async () => lab.exports),
    post: (e) => events.push(structuredClone(e)),
    now: () => clock.t,
    setInterval: (fn, ms) => {
      assert.equal(ms, TICK_MS);
      const h = { fn };
      timers.add(h);
      return h;
    },
    clearInterval: (h) => timers.delete(h),
  });
  /** Advances the fake clock by `ms` per tick and fires every live interval once per tick. */
  const run = (ticks, ms = TICK_MS) => {
    for (let i = 0; i < ticks; i++) {
      clock.t += ms;
      for (const h of [...timers]) h.fn();
    }
  };
  const last = (type) => events.filter((e) => e.type === type).at(-1);
  return { runtime, events, run, last, lab, timers, clock };
}

test("init sends ready with ABI limits, then a paused snapshot", async () => {
  const h = harness();
  await h.runtime.handle({ type: "init" });
  assert.deepEqual(
    h.events.map((e) => e.type),
    ["ready", "snapshot"],
  );
  assert.equal(h.events[0].limits.stepS, STEP_S);
  assert.equal(h.events[0].limits.maxStepsPerCall, 20_000);
  const s = h.events[1];
  assert.equal(s.running, false);
  assert.equal(s.snapshot.elapsedS, 0);
  assert.deepEqual(
    s.snapshot.bodies.map((b) => b.name),
    ["Sun", "Mercury", "Venus", "Earth", "Mars"],
  );
  const earth = s.snapshot.bodies[3];
  assert.equal(earth.catalogMassKg, EARTH);
  assert.equal(earth.generated, false);
  assert.equal(earth.positionM.length, 3);
});

test("a second init re-announces state without reloading", async () => {
  let loads = 0;
  const lab = mockLab();
  const h = harness({}, async () => {
    loads += 1;
    return lab.exports;
  });
  await h.runtime.handle({ type: "init" });
  await h.runtime.handle({ type: "init" });
  assert.equal(loads, 1);
  assert.deepEqual(
    h.events.map((e) => e.type),
    ["ready", "snapshot", "ready", "snapshot"],
  );
});

test("fractional steps accumulate at a fixed step size", async () => {
  const h = harness();
  await h.runtime.handle({ type: "init" });
  await h.runtime.handle({ type: "play" });
  assert.equal(h.timers.size, 1);
  h.run(100); // 3.3 s at 1 day/s = 79.2 steps of 3600 s
  const steps = h.lab.calls.step.reduce((a, b) => a + b, 0);
  assert.equal(steps, 79);
  assert.ok(h.lab.calls.step.every((n) => Number.isInteger(n) && n >= 0 && n <= 2));
  assert.equal(h.last("snapshot").snapshot.elapsedS, 79 * STEP_S);
  assert.equal(h.last("snapshot").running, true);
});

test("a higher rate takes more steps, never longer ones", async () => {
  const h = harness();
  await h.runtime.handle({ type: "init" });
  await h.runtime.handle({ type: "setRate", daysPerS: 60 });
  await h.runtime.handle({ type: "play" });
  h.run(30); // 0.99 s at 60 days/s = 1425.6 steps
  assert.equal(
    h.lab.calls.step.reduce((a, b) => a + b, 0),
    1425,
  );
  assert.equal(h.last("snapshot").snapshot.elapsedS, 1425 * STEP_S);
  assert.equal(h.last("snapshot").rate, 60);
});

test("each tick is capped and the backlog is dropped, not caught up", async () => {
  const h = harness({ maxStepsPerCall: 10 });
  await h.runtime.handle({ type: "init" });
  await h.runtime.handle({ type: "setRate", daysPerS: 60 });
  await h.runtime.handle({ type: "play" });
  h.run(5);
  assert.deepEqual(h.lab.calls.step, [10, 10, 10, 10, 10]);
  // A stalled tab: one huge gap still runs at most the cap.
  h.run(1, 60_000);
  assert.equal(h.lab.calls.step.at(-1), 10);
});

test("planTick bounds: gap clamp, ceiling, invalid input", () => {
  assert.deepEqual(planTick(0, 1, 3600, 10_000, 20_000), {
    steps: Math.floor((86_400 / 3600) * (MAX_TICK_GAP_MS / 1000)),
    carry: 0,
  });
  assert.equal(planTick(0, 60, 3600, MAX_TICK_GAP_MS, 1e9).steps <= TICK_STEP_CEILING, true);
  assert.deepEqual(planTick(0, 1, 3600, -5, 20_000), { steps: 0, carry: 0 });
  assert.deepEqual(planTick(Number.NaN, 1, 3600, 33, 20_000), { steps: 0, carry: 0 });
  const r = planTick(0.5, 1, 3600, 33, 20_000);
  assert.equal(r.steps, 1);
  assert.ok(Math.abs(r.carry - 0.292) < 1e-12);
});

test("pause stops the clock and the timer", async () => {
  const h = harness();
  await h.runtime.handle({ type: "init" });
  await h.runtime.handle({ type: "play" });
  h.run(50);
  const n = h.events.length;
  await h.runtime.handle({ type: "pause" });
  assert.deepEqual(
    h.events.slice(n).map((e) => [e.type, e.running]),
    [["snapshot", false]],
  );
  const paused = h.last("snapshot");
  assert.equal(paused.running, false);
  assert.equal(h.timers.size, 0);
  const calls = h.lab.calls.step.length;
  h.run(50);
  assert.equal(h.lab.calls.step.length, calls);
  assert.equal(h.last("snapshot").snapshot.elapsedS, paused.snapshot.elapsedS);
});

test("edits are refused while running and leave the run unchanged", async () => {
  const h = harness();
  await h.runtime.handle({ type: "init" });
  await h.runtime.handle({ type: "play" });
  h.run(40);
  const before = h.last("snapshot").snapshot.elapsedS;
  await h.runtime.handle({ type: "setMass", id: 7, index: 3, massKg: 2 * EARTH });
  assert.deepEqual(h.last("edit"), {
    type: "edit",
    id: 7,
    ok: false,
    code: "invalid",
    message: "Pause before editing.",
  });
  assert.equal(h.last("snapshot").snapshot.elapsedS, before);
  assert.equal(h.last("snapshot").snapshot.bodies[3].massKg, EARTH);
});

test("a valid edit replies ok, then a fresh snapshot at t = 0", async () => {
  const h = harness();
  await h.runtime.handle({ type: "init" });
  await h.runtime.handle({ type: "play" });
  h.run(40);
  await h.runtime.handle({ type: "pause" });
  const n = h.events.length;
  await h.runtime.handle({ type: "setMass", id: 1, index: 3, massKg: 2 * EARTH });
  assert.deepEqual(
    h.events.slice(n).map((e) => e.type),
    ["edit", "snapshot"],
  );
  assert.deepEqual(h.events[n], { type: "edit", id: 1, ok: true });
  const s = h.events[n + 1];
  assert.equal(s.running, false);
  assert.equal(s.snapshot.elapsedS, 0);
  assert.equal(s.snapshot.bodies[3].massKg, 2 * EARTH);
  assert.equal(s.snapshot.bodies[3].catalogMassKg, EARTH);
});

test("an out-of-range mass is rejected and nothing changes", async () => {
  const h = harness();
  await h.runtime.handle({ type: "init" });
  const n = h.events.length;
  await h.runtime.handle({ type: "setMass", id: 2, index: 3, massKg: 1000 * EARTH });
  assert.equal(h.events.length, n + 1);
  const e = h.events[n];
  assert.equal(e.ok, false);
  assert.equal(e.code, "invalid");
  assert.match(e.message, /outside the allowed range/);
  await h.runtime.handle({ type: "setMass", id: 3, index: 1.5, massKg: EARTH });
  assert.equal(h.last("edit").code, "invalid");
  await h.runtime.handle({ type: "setMass", id: 4, index: 3, massKg: Number.NaN });
  assert.equal(h.last("edit").code, "invalid");
  await h.runtime.handle({ type: "pause" });
  assert.equal(h.last("snapshot").snapshot.bodies[3].massKg, EARTH);
});

test("Nova is generated with a null catalog mass; a second add is refused", async () => {
  const h = harness();
  await h.runtime.handle({ type: "init" });
  await h.runtime.handle({ type: "addPlanet", id: 1, orbitM: 1.2 * AU, massKg: EARTH });
  assert.equal(h.last("edit").ok, true);
  const nova = h.last("snapshot").snapshot.bodies.at(-1);
  assert.equal(nova.name, "Nova");
  assert.equal(nova.generated, true);
  assert.equal(nova.catalogMassKg, null);
  await h.runtime.handle({ type: "addPlanet", id: 2, orbitM: 1.5 * AU, massKg: EARTH });
  assert.equal(h.last("edit").ok, false);
  assert.match(h.last("edit").message, /no planet has been added already/);
  await h.runtime.handle({ type: "removeBody", id: 3, index: 0 });
  assert.equal(h.last("edit").ok, false);
});

test("snapshots are fresh objects", async () => {
  const h = harness();
  await h.runtime.handle({ type: "init" });
  const a = h.lab.exports;
  const lab = createLab(asLabExports(a));
  const s1 = lab.snapshot();
  const s2 = lab.snapshot();
  assert.notEqual(s1, s2);
  assert.notEqual(s1.bodies, s2.bodies);
  assert.notEqual(s1.bodies[1].positionM, s2.bodies[1].positionM);
  assert.deepEqual(s1, s2);
});

test("an encounter pauses at the last valid state, then halts; reset recovers", async () => {
  const h = harness({ encounterAfter: 30 });
  await h.runtime.handle({ type: "init" });
  await h.runtime.handle({ type: "setRate", daysPerS: 5 });
  await h.runtime.handle({ type: "play" });
  h.run(20);
  const tail = h.events.slice(-2);
  assert.equal(tail[0].type, "snapshot");
  assert.equal(tail[0].running, false);
  assert.equal(tail[0].snapshot.elapsedS, 30 * STEP_S);
  assert.equal(tail[1].type, "halted");
  assert.equal(tail[1].code, "encounter");
  assert.match(tail[1].message, /Reset/);
  assert.equal(h.timers.size, 0);
  // Play is refused until an edit succeeds.
  await h.runtime.handle({ type: "play" });
  assert.equal(h.events.at(-1).type, "halted");
  assert.equal(h.timers.size, 0);
  // A halted run counts as paused: edits are accepted and clear the halt.
  await h.runtime.handle({ type: "setMass", id: 8, index: 3, massKg: 2 * EARTH });
  assert.deepEqual(h.last("edit"), { type: "edit", id: 8, ok: true });
  assert.equal(h.last("snapshot").snapshot.elapsedS, 0);
  await h.runtime.handle({ type: "reset", id: 9 });
  assert.deepEqual(h.last("edit"), { type: "edit", id: 9, ok: true });
  await h.runtime.handle({ type: "play" });
  assert.equal(h.timers.size, 1);
});

test("load failure halts with code load; Retry (init) recovers", async () => {
  const lab = mockLab();
  let fail = true;
  const h = harness({}, async () => {
    if (fail) throw new Error("The file lab.wasm could not be downloaded (HTTP 404).");
    return lab.exports;
  });
  await h.runtime.handle({ type: "init" });
  assert.equal(h.events.length, 1);
  assert.equal(h.events[0].type, "halted");
  assert.equal(h.events[0].code, "load");
  assert.match(h.events[0].message, /HTTP 404.*Retry/);
  await h.runtime.handle({ type: "setMass", id: 1, index: 1, massKg: 1 });
  assert.equal(h.last("edit").code, "notReady");
  fail = false;
  await h.runtime.handle({ type: "init" });
  assert.equal(h.last("ready").type, "ready");
});

test("an engine missing exports is reported by name", async () => {
  const lab = mockLab();
  const { lab_step: _drop, ...partial } = lab.exports;
  const h = harness({}, async () => partial);
  await h.runtime.handle({ type: "init" });
  assert.equal(h.events[0].code, "load");
  assert.match(h.events[0].message, /lab_step/);
});

test("a Wasm trap drops the instance and offers Retry", async () => {
  const h = harness({ trapOnStep: true });
  await h.runtime.handle({ type: "init" });
  await h.runtime.handle({ type: "play" });
  h.run(5);
  assert.equal(h.events.at(-1).type, "halted");
  assert.equal(h.events.at(-1).code, "load");
  assert.equal(h.timers.size, 0);
  await h.runtime.handle({ type: "reset", id: 1 });
  assert.equal(h.last("edit").code, "notReady");
});

// ---- Review M1a finding 9: snapshot validation ----------------------------------------------

test("M1a-9: out-of-range body counts are rejected before any body is read", async () => {
  const m = mockLab();
  const lab = createLab(asLabExports(m.exports));
  lab.reset();
  for (const count of [0, 1, 17, 100_000, 0xffff_ffff]) {
    m.knobs.count = count;
    const before = m.calls.body;
    assert.equal(lab.snapshot(), null, `count ${count}`);
    assert.equal(m.calls.body, before, `count ${count} read bodies`);
  }
  m.knobs.count = null;
  assert.notEqual(lab.snapshot(), null);
});

test("M1a-9: non-finite drifts and catalog masses invalidate the snapshot; null catalog is fine", async () => {
  const m = mockLab();
  const lab = createLab(asLabExports(m.exports));
  lab.reset();
  m.knobs.energy = Number.NaN;
  assert.equal(lab.snapshot(), null);
  m.knobs.energy = Number.POSITIVE_INFINITY;
  assert.equal(lab.snapshot(), null);
  m.knobs.energy = null;
  m.knobs.catalog = Number.POSITIVE_INFINITY;
  assert.equal(lab.snapshot(), null);
  m.knobs.catalog = -1;
  assert.equal(lab.snapshot(), null);
  m.knobs.catalog = Number.NaN; // NaN means "no catalog value": allowed, maps to null
  const s = lab.snapshot();
  assert.equal(s.bodies[1].catalogMassKg, null);
  assert.equal(s.bodies[1].generated, true);
});

test("M1a-9: an invalid state while running halts and re-sends the last good snapshot", async () => {
  const h = harness();
  await h.runtime.handle({ type: "init" });
  await h.runtime.handle({ type: "play" });
  h.run(40);
  const good = h.last("snapshot").snapshot;
  h.lab.knobs.energy = Number.NaN;
  h.run(5);
  const tail = h.events.slice(-2);
  assert.equal(tail[0].type, "snapshot");
  assert.equal(tail[0].running, false);
  assert.deepEqual(tail[0].snapshot, good);
  assert.equal(tail[1].type, "halted");
  assert.equal(tail[1].code, "numerical");
  assert.equal(h.timers.size, 0);
});

test("M1a-9: an edit whose rebuilt state is invalid is not reported as success", async () => {
  const h = harness();
  await h.runtime.handle({ type: "init" });
  const good = h.last("snapshot");
  h.lab.knobs.corruptAfterRebuild = true;
  const n = h.events.length;
  await h.runtime.handle({ type: "setMass", id: 5, index: 3, massKg: 2 * EARTH });
  const sent = h.events.slice(n);
  assert.deepEqual(
    sent.map((e) => e.type),
    ["edit", "halted"],
  );
  assert.equal(sent[0].ok, false);
  assert.equal(sent[0].code, "numerical");
  assert.equal(sent[1].code, "numerical");
  assert.equal(h.last("snapshot"), good); // no snapshot of the invalid state was sent
  await h.runtime.handle({ type: "play" });
  assert.equal(h.timers.size, 0);
  assert.equal(h.events.at(-1).type, "halted");
  // Reset recovers once the state is valid again.
  h.lab.knobs.corruptAfterRebuild = false;
  h.lab.knobs.energy = null;
  await h.runtime.handle({ type: "reset", id: 6 });
  assert.deepEqual(h.last("edit"), { type: "edit", id: 6, ok: true });
});

// ---- Review M1a finding 10: rate changes and snapshot coalescing ----------------------------

test("M1a-10: a mid-tick rate change applies the old rate up to the command time", async () => {
  const h = harness();
  await h.runtime.handle({ type: "init" });
  await h.runtime.handle({ type: "play" }); // 1 day/s
  h.clock.t += 32;
  await h.runtime.handle({ type: "setRate", daysPerS: 60 });
  h.run(1, 1); // the tick lands at 33 ms
  // 32 ms at 24 steps/s + 1 ms at 1440 steps/s = 0.768 + 1.44 = 2.208 -> 2 steps, not 47.
  assert.deepEqual(h.lab.calls.step, [2]);
  assert.equal(h.last("snapshot").rate, 60);
  h.run(1); // 0.208 + 47.52 = 47.728 -> 47
  assert.deepEqual(h.lab.calls.step, [2, 47]);
});

test("M1a-10: running rate changes are coalesced into the next tick's single snapshot", async () => {
  const h = harness();
  await h.runtime.handle({ type: "init" });
  await h.runtime.handle({ type: "play" });
  const n = h.events.length;
  await h.runtime.handle({ type: "setRate", daysPerS: 5 });
  await h.runtime.handle({ type: "setRate", daysPerS: 20 });
  await h.runtime.handle({ type: "setRate", daysPerS: 20 });
  assert.equal(h.events.length, n, "no snapshot until the next tick");
  h.run(1);
  const sent = h.events.slice(n);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].rate, 20);
  // A tick with zero due steps sends nothing.
  await h.runtime.handle({ type: "pause" });
  await h.runtime.handle({ type: "setRate", daysPerS: 1 });
  await h.runtime.handle({ type: "play" });
  const m = h.events.length;
  h.run(1, 1); // 1 ms at 1 day/s is 0.024 steps
  assert.equal(h.events.length, m);
});

test("M1a-10: a paused rate change is acknowledged at once, even for the current rate", async () => {
  const h = harness();
  await h.runtime.handle({ type: "init" });
  const n = h.events.length;
  await h.runtime.handle({ type: "setRate", daysPerS: 1 });
  await h.runtime.handle({ type: "setRate", daysPerS: 60 });
  assert.deepEqual(
    h.events.slice(n).map((e) => [e.type, e.running, e.rate]),
    [
      ["snapshot", false, 1],
      ["snapshot", false, 60],
    ],
  );
});

// ---- Review M1a finding 3: client failure handling ------------------------------------------

/** A stand-in for the browser Worker. `FakeWorker.throwOnCreate` makes the constructor throw. */
class FakeWorker {
  static instances = [];
  static throwOnCreate = false;
  constructor(url, options) {
    if (FakeWorker.throwOnCreate) throw new Error("SecurityError");
    assert.equal(options.type, "module");
    assert.match(String(url), /worker\.ts$/);
    this.posted = [];
    this.terminated = false;
    this.onmessage = null;
    this.onerror = null;
    this.onmessageerror = null;
    FakeWorker.instances.push(this);
  }
  postMessage(cmd) {
    this.posted.push(cmd);
  }
  terminate() {
    this.terminated = true;
  }
  emit(data) {
    this.onmessage?.({ data });
  }
  crash() {
    let prevented = false;
    this.onerror?.({ preventDefault: () => (prevented = true) });
    return prevented;
  }
}
globalThis.Worker = FakeWorker;
const { createSimClient } = await import("../../apps/web/src/sim/client.ts");
const flush = () => new Promise((r) => setTimeout(r, 0));
const freshClient = () => {
  FakeWorker.instances = [];
  FakeWorker.throwOnCreate = false;
  const events = [];
  const client = createSimClient((e) => events.push(e));
  return { client, events };
};
const READY = { type: "ready", limits: {} };

test("M1a-3: a synchronous Worker construction failure is reported as halted/load", async () => {
  FakeWorker.instances = [];
  FakeWorker.throwOnCreate = true;
  const events = [];
  const client = createSimClient((e) => events.push(e));
  assert.equal(events.length, 0, "never reported during construction");
  client.send({ type: "init" });
  client.send({ type: "reset", id: 1 });
  await flush();
  assert.deepEqual(
    events.map((e) => [e.type, e.code, e.id]),
    [
      ["edit", "load", 1],
      ["halted", "load", undefined],
    ],
  );
  FakeWorker.throwOnCreate = false;
  client.send({ type: "init" });
  assert.equal(FakeWorker.instances.length, 1);
  assert.deepEqual(FakeWorker.instances[0].posted, [{ type: "init" }]);
});

test("M1a-3: a fatal error after startup halts once, settles edits and ignores the dead worker", async () => {
  const { client, events } = freshClient();
  client.send({ type: "init" });
  const first = FakeWorker.instances[0];
  first.emit(READY);
  client.send({ type: "setMass", id: 7, index: 1, massKg: 1 });
  client.send({ type: "reset", id: 8 });
  first.emit({ type: "edit", id: 7, ok: true });
  assert.equal(first.crash(), true, "default error handling is prevented");
  first.crash();
  assert.equal(first.terminated, true);
  const tail = events.slice(2);
  assert.deepEqual(
    tail.map((e) => [e.type, e.code, e.id]),
    [
      ["edit", "load", 8],
      ["halted", "load", undefined],
    ],
  );
  // Late events from the failed instance are ignored.
  first.emit({ type: "snapshot", snapshot: {}, running: true, rate: 1 });
  assert.equal(events.length, 4);
  // Commands before Retry do not reach a dead worker; edits are settled.
  client.send({ type: "play" });
  client.send({ type: "reset", id: 9 });
  await flush();
  assert.deepEqual(events.at(-1), {
    type: "edit",
    id: 9,
    ok: false,
    code: "load",
    message: events.at(-1).message,
  });
  assert.equal(first.posted.length, 3);
  // Retry: init creates a fresh worker.
  client.send({ type: "init" });
  assert.equal(FakeWorker.instances.length, 2);
  const second = FakeWorker.instances[1];
  assert.deepEqual(second.posted, [{ type: "init" }]);
  second.emit(READY);
  assert.equal(events.at(-1), READY);
});

test("M1a-3: messageerror is fatal too", async () => {
  const { client, events } = freshClient();
  client.send({ type: "init" });
  FakeWorker.instances[0].onmessageerror?.({});
  assert.deepEqual(
    events.map((e) => [e.type, e.code]),
    [["halted", "load"]],
  );
});

test("M1a-3: a disposed client emits nothing and terminates its worker", async () => {
  const { client, events } = freshClient();
  client.send({ type: "init" });
  const w = FakeWorker.instances[0];
  client.dispose();
  assert.equal(w.terminated, true);
  w.emit(READY);
  w.crash();
  client.send({ type: "reset", id: 1 });
  await flush();
  assert.equal(events.length, 0);
  assert.equal(w.posted.length, 1);
});

// ---- worker-v1.2 presets ---------------------------------------------------------------------

test("v1.2: ready lists presets with epochs, and the run starts on preset 0", async () => {
  const h = harness();
  await h.runtime.handle({ type: "init" });
  assert.deepEqual(h.events[0].presets, [
    { id: 0, name: "Inner Solar System (idealized)", epochJdTdb: null },
    { id: 1, name: "Solar System (JPL Horizons)", epochJdTdb: EPOCH_2026 },
  ]);
  assert.deepEqual(h.lab.calls.loadPreset, [0, 1, 0]);
  const s = h.events[1].snapshot;
  assert.equal(s.preset, 0);
  assert.equal(s.epochJdTdb, null);
  assert.equal(s.bodies.length, 5);
  assert.equal(s.elapsedS, 0);
  // A repeated init re-announces the same list without rebuilding.
  await h.runtime.handle({ type: "init" });
  assert.deepEqual(h.last("ready").presets, h.events[0].presets);
  assert.deepEqual(h.lab.calls.loadPreset, [0, 1, 0]);
});

test("v1.2: loadPreset is an edit: ok, then a t = 0 snapshot with preset and epoch", async () => {
  const h = harness();
  await h.runtime.handle({ type: "init" });
  await h.runtime.handle({ type: "play" });
  h.run(30);
  await h.runtime.handle({ type: "loadPreset", id: 1, preset: 1 });
  assert.deepEqual(h.last("edit"), {
    type: "edit",
    id: 1,
    ok: false,
    code: "invalid",
    message: "Pause before editing.",
  });
  await h.runtime.handle({ type: "pause" });
  const n = h.events.length;
  await h.runtime.handle({ type: "loadPreset", id: 2, preset: 1 });
  assert.deepEqual(
    h.events.slice(n).map((e) => e.type),
    ["edit", "snapshot"],
  );
  assert.deepEqual(h.events[n], { type: "edit", id: 2, ok: true });
  const s = h.events[n + 1].snapshot;
  assert.equal(h.events[n + 1].running, false);
  assert.equal(s.preset, 1);
  assert.equal(s.epochJdTdb, EPOCH_2026);
  assert.equal(s.elapsedS, 0);
  assert.deepEqual(
    s.bodies.map((b) => b.name),
    ["Sun", "Mercury", "Venus", "Earth", "Mars", "Jupiter", "Moon"],
  );
});

test("v1.2: an unknown preset is rejected atomically", async () => {
  const h = harness();
  await h.runtime.handle({ type: "init" });
  await h.runtime.handle({ type: "play" });
  h.run(30);
  await h.runtime.handle({ type: "pause" });
  const before = h.last("snapshot");
  for (const [id, preset] of [
    [3, 9],
    [4, 1.5],
    [5, -1],
  ]) {
    const n = h.events.length;
    await h.runtime.handle({ type: "loadPreset", id, preset });
    assert.equal(h.events.length, n + 1, `preset ${preset}`);
    assert.equal(h.events[n].ok, false);
    assert.equal(h.events[n].code, "invalid");
    assert.match(h.events[n].message, /does not exist/);
  }
  await h.runtime.handle({ type: "pause" });
  assert.deepEqual(h.last("snapshot").snapshot, before.snapshot);
});

test("v1.2: reset restores the current preset, not preset 0", async () => {
  const h = harness();
  await h.runtime.handle({ type: "init" });
  await h.runtime.handle({ type: "loadPreset", id: 1, preset: 1 });
  await h.runtime.handle({ type: "removeBody", id: 2, index: 6 });
  assert.equal(h.last("snapshot").snapshot.bodies.length, 6);
  await h.runtime.handle({ type: "play" });
  h.run(30);
  await h.runtime.handle({ type: "pause" });
  await h.runtime.handle({ type: "reset", id: 3 });
  const s = h.last("snapshot").snapshot;
  assert.equal(s.preset, 1);
  assert.equal(s.epochJdTdb, EPOCH_2026);
  assert.equal(s.bodies.length, 7);
  assert.equal(s.elapsedS, 0);
});

test("v1.2: loadPreset is accepted after a halt and clears it", async () => {
  const h = harness({ encounterAfter: 10 });
  await h.runtime.handle({ type: "init" });
  await h.runtime.handle({ type: "setRate", daysPerS: 5 });
  await h.runtime.handle({ type: "play" });
  h.run(10);
  assert.equal(h.events.at(-1).type, "halted");
  await h.runtime.handle({ type: "loadPreset", id: 1, preset: 1 });
  assert.deepEqual(h.last("edit"), { type: "edit", id: 1, ok: true });
  assert.equal(h.last("snapshot").snapshot.preset, 1);
});

test("v1.2: a preset that fails to build at init is a load failure", async () => {
  const lab = mockLab();
  const broken = { ...lab.exports, lab_load_preset: (id) => (id === 1 ? 3 : 0) };
  const h = harness({}, async () => broken);
  await h.runtime.handle({ type: "init" });
  assert.equal(h.events.length, 1);
  assert.equal(h.events[0].type, "halted");
  assert.equal(h.events[0].code, "load");
  assert.match(h.events[0].message, /Starting system 1 could not be built/);
});
