// Worker runtime check without a browser or lab.wasm. Drives the real createRuntime (worker.ts)
// and abi.ts wrapper against a small JavaScript stand-in that implements the wasm-v1 ABI, with a
// fake clock and manual ticks. Run: node tests/e2e/worker-unit.mjs
import "./ts-hooks.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";

const { createRuntime } = await import("../../apps/web/src/sim/worker.ts");
const { planTick, TICK_MS, TICK_STEP_CEILING, MAX_TICK_GAP_MS, createLab, asLabExports } =
  await import("../../apps/web/src/sim/abi.ts");
const pace = await import("../../apps/web/src/sim/pace.ts");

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
/** Mock presets: 0 idealized (no epoch), 1 an epoch preset with a different body set, 2 empty. */
const PRESETS = [
  { name: "Inner Solar System (idealized)", epoch: Number.NaN, seed: SEED },
  {
    name: "Solar System (JPL Horizons)",
    epoch: EPOCH_2026,
    seed: [...SEED, ["Jupiter", 1.898e27, 6.9911e7, 5.2 * AU], ["Moon", 7.342e22, 1.7374e6, AU]],
  },
  { name: "Empty space", epoch: Number.NaN, seed: [] },
];
const EMPTY = 2;
const SUN = 1.989e30;
/** Mock templates and star kinds: [name, default kg]. Limits are 0.5x to 2x the default. */
const TEMPLATES = [
  ["Earth", EARTH],
  ["Super-Earth", 3.24 * EARTH],
];
const STARS = [
  ["Sun-like star", SUN],
  ["Black hole", 10 * SUN],
];
const KIND = { star: 0, planet: 1, moon: 2, small: 3, blackHole: 4 };

/**
 * JS stand-in for lab.wasm. Physics is a placeholder; only the ABI behaviour matters here.
 * `budget` caps steps per call (returning OK with fewer, like the work budget), `mergeAt` merges
 * the last body into body 0 at that total step count, `onStep` runs after every committed step.
 */
function mockLab({
  maxStepsPerCall = 20_000,
  encounterAfter = Infinity,
  trapOnStep = false,
  budget = Infinity,
  mergeAt = Infinity,
  onStep = () => {},
  // worker-v1.7: a predicate (total, h) => true that fails the step with ENCOUNTER, and the
  // substeps core would take per interval of h.
  encounterIf = () => false,
  substepsAt = () => 1,
} = {}) {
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
  let merges = [];
  /** wasm-v1.10: external step h, and the work of the last step call. */
  let h = STEP_S;
  let work = 0;
  const setSteps = [];
  /** wasm-v1.7 lab_star_age_clamped: set by every committed edit or step. */
  let clamped = 0;
  const YEAR = 365.25 * 86_400;
  /** Placeholder t_MS (10 Gyr at 1 Msun, M^-2.5); NaN above 100 Msun like the real model. */
  const lifetime = (b) =>
    b.kind === KIND.star && b.builder && b.mass <= 100 * SUN && !knobs.outOfRange
      ? 1e10 * YEAR * (b.mass / SUN) ** -2.5
      : Number.NaN;
  const ageable = (b) => b?.kind === KIND.star && b.builder;
  const seedBody = ([name, mass, radius, orbit], catalog = mass) => ({
    name,
    mass,
    radius,
    orbit,
    catalog,
    kind: orbit === 0 ? KIND.star : name === "Moon" ? KIND.moon : KIND.planet,
    builder: false,
    pos: [orbit, 0, 0],
    vel: [0, orbit === 0 ? 0 : 30_000, 0],
  });
  const copy = (b) => ({ ...b, pos: [...b.pos], vel: [...b.vel] });
  /** Rebuilds from t = 0. Catalog bodies restart from their orbit; builder bodies keep their state. */
  const rebuild = (list, code = 0) => {
    clamped = code;
    bodies = list.map((b) =>
      b.builder ? copy(b) : seedBody([b.name, b.mass, b.radius, b.orbit], b.catalog),
    );
    elapsed = 0;
    h = STEP_S;
    if (knobs.corruptAfterRebuild) knobs.energy = Number.NaN;
    return 0;
  };
  const label = (base) => {
    for (let n = 1; ; n++)
      if (!bodies.some((b) => b.name === `${base} ${n}`)) return `${base} ${n}`;
  };
  const calls = { step: [], body: 0, loadPreset: [], lagrange: new Set() };
  let current = 0;
  /** Fault injection: override count, drifts, one catalog mass, kind or host after the fact. */
  const knobs = {
    count: null,
    energy: null,
    momentum: null,
    catalog: null,
    kind: null,
    host: null,
    corruptAfterRebuild: false,
    // Overlay faults: a NaN HZ edge for every star, a NaN Roche limit or Lagrange axis for one
    // satellite / secondary index.
    albedo: null,
    hzNaN: false,
    rocheNaN: null,
    lagrangeNaN: null,
    // wasm-v1.7: the clamp code a merge reports, and an override for body 0's end state.
    mergeClamp: 0,
    endState: null,
    outOfRange: false,
  };
  const pair = (p, s) => (p !== s ? [bodies?.[p], bodies?.[s]] : []);
  const runnable = () => bodies !== null && bodies.length >= 2;
  const drift = (knob) => (runnable() ? (knob ?? 0) : Number.NaN);
  const exports = {
    memory,
    lab_reset: () => rebuild(PRESETS[current].seed.map((row) => seedBody(row))),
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
      const next = { ...b, mass: m };
      let code = 0;
      if (ageable(b) && b.age > 0) {
        const t = lifetime(next);
        if (!Number.isFinite(t)) [next.age, code] = [0, 2];
        else if (b.age > t) [next.age, code] = [t, 1];
      }
      return rebuild(
        bodies.map((x, k) => (k === i ? next : x)),
        code,
      );
    },
    lab_add_planet: (orbit, mass) => {
      if (!bodies) return 4;
      if (bodies.some((b) => b.name === "Nova")) return 1;
      if (orbit < 0.3 * AU || orbit > 2 * AU || mass < 0.01 * EARTH || mass > 10 * EARTH) return 1;
      return rebuild([...bodies, seedBody(["Nova", mass, 6e6, orbit], Number.NaN)]);
    },
    lab_remove_body: (i) => {
      if (!bodies) return 4;
      if (i < 1 || i >= bodies.length || bodies.length <= 2) return 1;
      return rebuild(bodies.filter((_, k) => k !== i));
    },
    lab_step: (count) => {
      calls.step.push(count);
      if (trapOnStep) throw new WebAssembly.RuntimeError("unreachable");
      taken = 0;
      merges = [];
      clamped = 0;
      work = 0;
      if (!bodies) return 4;
      if (count > maxStepsPerCall) return 1;
      if (!runnable()) return 4;
      for (let k = 0; k < count && taken < budget && runnable(); k++) {
        if (total >= encounterAfter) return 2;
        if (encounterIf(total, h)) return 2;
        for (const b of bodies) for (let d = 0; d < 3; d++) b.pos[d] += b.vel[d] * h;
        const n = bodies.length;
        work += ((n * (n - 1)) / 2) * (4 * substepsAt(h) - 2);
        elapsed += h;
        total += 1;
        taken += 1;
        if (total === mergeAt) {
          const gone = bodies.pop();
          bodies[0].mass += gone.mass;
          merges.push({ survivor: 0, time: elapsed, name: gone.name, slot: bodies.length });
          clamped = knobs.mergeClamp;
        }
        onStep(h);
      }
      return 0;
    },
    lab_steps_taken: () => taken,
    lab_body_count: () => knobs.count ?? (bodies ? bodies.length : 0),
    lab_body: (i, f) => {
      calls.body += 1;
      if (f === 9 && knobs.catalog !== null && i === 1) return knobs.catalog;
      if (f === 10 && knobs.kind !== null && i === 1) return knobs.kind;
      const b = bodies?.[i];
      if (!b) return Number.NaN;
      return (
        [
          ...[b.mass, b.radius, ...b.pos, ...b.vel, b.orbit, b.catalog, b.kind],
          b.origin ?? Number.NaN,
          b.builder || b.name === "Nova" ? 1 : 0,
          ageable(b) ? (b.age ?? 0) : Number.NaN,
          lifetime(b),
        ][f] ?? Number.NaN
      );
    },
    lab_name_ptr: (i) => (bodies?.[i] ? intern(bodies[i].name)[0] : 0),
    lab_name_len: (i) => (bodies?.[i] ? intern(bodies[i].name)[1] : 0),
    lab_elapsed_s: () => elapsed,
    lab_energy_drift: () => drift(knobs.energy),
    lab_momentum_drift: () => drift(knobs.momentum),
    lab_angular_drift: () => drift(null),
    lab_limit: (k) =>
      [0.1, 10, 0.3 * AU, 2 * AU, 0.01 * EARTH, 10 * EARTH, STEP_S, maxStepsPerCall][k] ??
      Number.NaN,
    // wasm-v1.3
    lab_runnable: () => (runnable() ? 1 : 0),
    lab_add_star: (kind, x, y, vx, vy) => {
      if (!bodies) return 4;
      const star = STARS[kind];
      if (!star || bodies.length >= 16 || ![x, y, vx, vy].every(Number.isFinite)) return 1;
      const [, mass] = star;
      return rebuild([
        ...bodies,
        {
          name: label("Star"),
          mass,
          radius: 7e8,
          orbit: Math.hypot(x, y),
          catalog: mass,
          kind: kind === 1 ? KIND.blackHole : KIND.star,
          origin: kind,
          builder: true,
          pos: [x, y, 0],
          vel: [vx, vy, 0],
        },
      ]);
    },
    lab_add_companion: (kind, host, sep) => {
      if (!bodies) return 4;
      const h = bodies[host];
      if (!h?.builder || h.kind !== KIND.star || !(sep > 0)) return 1;
      return exports.lab_add_star(kind, h.pos[0] + sep, h.pos[1], h.vel[0], h.vel[1] + 1e4);
    },
    lab_add_body: (t, host, orbit, mass) => {
      if (!bodies) return 4;
      const template = TEMPLATES[t];
      const h = bodies[host];
      if (!template || !h || bodies.length >= 16 || !(orbit > 0)) return 1;
      const [base, def] = template;
      const m = Number.isNaN(mass) ? def : mass;
      if (!(m >= 0.5 * def && m <= 2 * def)) return 1;
      return rebuild([
        ...bodies,
        {
          name: label(base),
          mass: m,
          radius: 6e6,
          orbit,
          catalog: def,
          kind: KIND.planet,
          origin: t,
          builder: true,
          pos: [h.pos[0] + orbit, h.pos[1], 0],
          vel: [h.vel[0], h.vel[1] + 30_000, 0],
        },
      ]);
    },
    lab_set_state: (i, x, y, z, vx, vy, vz) => {
      if (!bodies) return 4;
      const b = bodies[i];
      if (current === 1 || !b?.builder) return 1;
      return rebuild(
        bodies.map((o, k) => (k === i ? { ...o, pos: [x, y, z], vel: [vx, vy, vz] } : o)),
      );
    },
    lab_template_count: () => TEMPLATES.length,
    lab_template_name_ptr: (t) => (TEMPLATES[t] ? intern(TEMPLATES[t][0])[0] : 0),
    lab_template_name_len: (t) => (TEMPLATES[t] ? intern(TEMPLATES[t][0])[1] : 0),
    lab_template_limit: (t, w) => (TEMPLATES[t] ? [0.5, 2][w] * TEMPLATES[t][1] : Number.NaN),
    lab_star_kind_count: () => STARS.length,
    lab_star_kind_name_ptr: (k) => (STARS[k] ? intern(STARS[k][0])[0] : 0),
    lab_star_kind_name_len: (k) => (STARS[k] ? intern(STARS[k][0])[1] : 0),
    lab_star_kind_limit: (k, w) => (STARS[k] ? [0.5, 2][w] * STARS[k][1] : Number.NaN),
    lab_derived: (i, f) => {
      const b = bodies?.[i];
      if (!b) return Number.NaN;
      const star = b.kind === KIND.star || b.kind === KIND.blackHole;
      const lit = b.kind === KIND.star;
      if (f === 0 && knobs.host !== null && i === 1) return knobs.host;
      switch (f) {
        case 0:
          return i === 0 ? Number.NaN : b.kind === KIND.moon ? 3 : 0;
        case 1:
          return i === 0 ? Number.NaN : b.orbit;
        case 2:
          return i === 0 ? Number.NaN : 0;
        case 3:
          return i === 0 ? Number.NaN : 3.15e7;
        case 4:
          return star ? Number.NaN : 255;
        case 5:
          return star ? Number.NaN : b.orbit > 2 * AU ? 1 : 0;
        case 6:
          return lit ? 3.828e26 : Number.NaN;
        case 7:
          return lit ? 5772 : Number.NaN;
        case 8:
          return lit ? (b.builder ? (b.age > 0 ? 2 : 1) : 0) : Number.NaN;
        case 9:
          return star ? Number.NaN : (knobs.albedo ?? 0.3);
        default:
          return Number.NaN;
      }
    },
    // wasm-v1.4
    lab_merge_count: () => merges.length,
    lab_merge: (i, f) => {
      const m = merges[i];
      return m ? ([m.survivor, m.time, m.slot][f] ?? Number.NaN) : Number.NaN;
    },
    lab_merge_name_ptr: (i) => (merges[i] ? intern(merges[i].name)[0] : 0),
    lab_merge_name_len: (i) => (merges[i] ? intern(merges[i].name)[1] : 0),
    lab_last_substeps: () => (taken > 0 ? substepsAt(h) : 0),
    lab_last_min_substep_s: () => (taken > 0 ? h / substepsAt(h) : Number.NaN),
    // wasm-v1.10 fast time
    lab_set_step_s: (value) => {
      setSteps.push(value);
      if (!bodies) return 4;
      if (!(value >= 60 && value <= 2_592_000)) return 1;
      h = value;
      return 0;
    },
    lab_step_s: () => h,
    lab_last_work: () => work,
    // wasm-v1.6 (placeholder values; only pairing, dropping and the cap matter here)
    lab_template_default: (t) => TEMPLATES[t]?.[1] ?? Number.NaN,
    lab_star_kind_default: (k) => STARS[k]?.[1] ?? Number.NaN,
    lab_hz_edges: (i, edge) => {
      const b = bodies?.[i];
      if (!b || b.kind !== KIND.star || knobs.hzNaN) return Number.NaN;
      return [0.95 * AU, 1.68 * AU][edge] ?? Number.NaN;
    },
    lab_roche_limit: (p, s, rigid) => {
      const [h, b] = pair(p, s);
      if (!h || !b || s === knobs.rocheNaN) return Number.NaN;
      return [2.44, 1.26][rigid] * h.radius;
    },
    lab_lagrange: (p, s, point, axis) => {
      calls.lagrange.add(`${p}:${s}`);
      const [h, b] = pair(p, s);
      if (!h || !b || point < 1 || point > 5) return Number.NaN;
      if (s === knobs.lagrangeNaN && point === 4 && axis === 1) return Number.NaN;
      return b.pos[axis] + point * 1e6;
    },
    // wasm-v1.7 (placeholder lifetimes and end-state boundaries; only the ABI matters here)
    lab_set_star_age: (i, age) => {
      if (!bodies) return 4;
      const b = bodies[i];
      if (!ageable(b) || !Number.isFinite(age) || age < 0) return 1;
      const t = lifetime(b);
      if (!(age <= t)) return 1;
      return rebuild(bodies.map((x, k) => (k === i ? { ...x, age: age + 0 } : x)));
    },
    lab_star_age_clamped: () => clamped,
    lab_end_state: (i) => {
      if (i === 0 && knobs.endState !== null) return knobs.endState;
      const b = bodies?.[i];
      if (b?.kind !== KIND.star) return 0;
      const m = b.mass / SUN;
      return m < 8 ? 1 : m < 10 ? 2 : m < 20 ? 3 : 4;
    },
    // wasm-v1.9: same mass and state, the new kind's limits; kind 1 here is the black hole.
    lab_replace_star: (i, kind) => {
      if (!bodies) return 4;
      const b = bodies[i];
      const star = STARS[kind];
      if (!b || !star || (b.kind !== KIND.star && b.kind !== KIND.blackHole)) return 1;
      if (!(b.mass >= 0.5 * star[1] && b.mass <= 2 * star[1])) return 1;
      const hole = kind === 1;
      const name = hole ? `${b.name} (black hole)` : b.name;
      if (hole && bodies.some((x) => x.name === name)) return 1;
      const kindOf = hole ? KIND.blackHole : KIND.star;
      return rebuild(
        bodies.map((x, k) =>
          k === i
            ? { ...copy(x), name, kind: kindOf, origin: kind, builder: true, catalog: star[1] }
            : x,
        ),
      );
    },
    lab_lagrange_stable: (p, s) => {
      const [h, b] = pair(p, s);
      return h && b && b.mass / (h.mass + b.mass) < 0.03852 ? 1 : 0;
    },
  };
  return { exports, calls, knobs, setSteps };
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

test("v1.7: steps are called in chunks of maxStepsPerCall; a stalled tab's gap is clamped", async () => {
  const h = harness({ maxStepsPerCall: 10 });
  await h.runtime.handle({ type: "init" });
  await h.runtime.handle({ type: "setRate", daysPerS: 60 });
  await h.runtime.handle({ type: "play" });
  h.run(1); // 47.52 due
  assert.deepEqual(h.lab.calls.step, [10, 10, 10, 10, 7]);
  // A stalled tab: one huge gap accounts for at most MAX_TICK_GAP_MS (360 steps), not 60 s.
  const before = h.lab.calls.step.length;
  h.run(1, 60_000);
  const sum = h.lab.calls.step.slice(before).reduce((a, b) => a + b, 0);
  assert.equal(sum, 360);
  assert.ok(h.lab.calls.step.every((n) => n <= 10));
});

test("planTick bounds: gap clamp, ceiling, invalid input", () => {
  assert.deepEqual(planTick(0, 1, 3600, 10_000), {
    steps: Math.floor((86_400 / 3600) * (MAX_TICK_GAP_MS / 1000)),
    carry: 0,
  });
  assert.equal(planTick(0, 365_250_000, 60, MAX_TICK_GAP_MS).steps, TICK_STEP_CEILING);
  assert.deepEqual(planTick(0, 1, 3600, -5), { steps: 0, carry: 0 });
  assert.deepEqual(planTick(Number.NaN, 1, 3600, 33), { steps: 0, carry: 0 });
  const r = planTick(0.5, 1, 3600, 33);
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
  // generated is body field 12 (worker-v1.4), not inferred from a missing catalog mass.
  assert.equal(s.bodies[1].generated, false);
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
  // worker-v1.7: a stopped clock has no achieved rate; everything else is the last good state.
  assert.ok(good.achievedDaysPerS > 0);
  assert.deepEqual(tail[0].snapshot, { ...good, achievedDaysPerS: null, limit: null });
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
    { id: 2, name: "Empty space", epochJdTdb: null },
  ]);
  const loads = [...h.lab.calls.loadPreset];
  // Presets 0..2, back to 0. Builder defaults have their own exports (worker-v1.4): no probing.
  assert.deepEqual(loads, [0, 1, 2, 0]);
  const s = h.events[1].snapshot;
  assert.equal(s.preset, 0);
  assert.equal(s.epochJdTdb, null);
  assert.equal(s.bodies.length, 5);
  assert.equal(s.elapsedS, 0);
  // A repeated init re-announces the same list without rebuilding.
  await h.runtime.handle({ type: "init" });
  assert.deepEqual(h.last("ready").presets, h.events[0].presets);
  assert.deepEqual(h.last("ready").templates, h.events[0].templates);
  assert.deepEqual(h.lab.calls.loadPreset, loads);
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

// ---- worker-v1.3 builder, derived values, merges (TASK-0027) ---------------------------------

const ZERO = [0, 0, 0];
/** Init, then load the empty preset and add stars/bodies as given. Returns the harness. */
async function builder(options = {}, edits = []) {
  const h = harness(options);
  await h.runtime.handle({ type: "init" });
  await h.runtime.handle({ type: "loadPreset", id: 100, preset: EMPTY });
  let id = 101;
  for (const e of edits) await h.runtime.handle({ id: id++, ...e });
  return h;
}
const STAR = { type: "addStar", kind: 0, positionM: ZERO, velocityMS: ZERO };
const PLANET = { type: "addBody", template: 0, host: 0, orbitM: AU, massKg: null };

test("v1.3: ready lists templates and star kinds with limits and defaults from the engine", async () => {
  const h = harness();
  await h.runtime.handle({ type: "init" });
  const ready = h.events[0];
  assert.deepEqual(ready.templates, [
    { id: 0, name: "Earth", minKg: 0.5 * EARTH, maxKg: 2 * EARTH, defaultKg: EARTH },
    {
      id: 1,
      name: "Super-Earth",
      minKg: 0.5 * 3.24 * EARTH,
      maxKg: 2 * 3.24 * EARTH,
      defaultKg: 3.24 * EARTH,
    },
  ]);
  assert.deepEqual(ready.starKinds, [
    { id: 0, name: "Sun-like star", minKg: 0.5 * SUN, maxKg: 2 * SUN, defaultKg: SUN },
    { id: 1, name: "Black hole", minKg: 5 * SUN, maxKg: 20 * SUN, defaultKg: 10 * SUN },
  ]);
  // Defaults come from lab_template_default / lab_star_kind_default (worker-v1.4): no probing,
  // so the only preset loads are listPresets' walk, ending on the startup preset at t = 0.
  assert.deepEqual(h.lab.calls.loadPreset, [0, 1, 2, 0]);
  const s = h.events[1].snapshot;
  assert.equal(s.preset, 0);
  assert.equal(s.runnable, true);
  assert.equal(s.bodies.length, 5);
});

test("v1.3: an engine with invalid template limits is a load failure", async () => {
  const lab = mockLab();
  const broken = { ...lab.exports, lab_template_limit: () => Number.NaN };
  const h = harness({}, async () => broken);
  await h.runtime.handle({ type: "init" });
  assert.deepEqual(
    h.events.map((e) => [e.type, e.code]),
    [["halted", "load"]],
  );
  assert.match(h.events[0].message, /invalid masses for body template 0/);
});

test("v1.3: every body carries kind, stellar values and derived values (NaN becomes null)", async () => {
  const h = harness();
  await h.runtime.handle({ type: "init" });
  await h.runtime.handle({ type: "loadPreset", id: 1, preset: 1 });
  const { bodies } = h.last("snapshot").snapshot;
  const [sun, , , earth] = bodies;
  assert.equal(sun.kind, "star");
  assert.equal(sun.teffK, 5772);
  assert.equal(sun.luminosityW, 3.828e26);
  assert.equal(sun.stellarProvenance, "observed");
  assert.deepEqual(sun.derived, {
    host: null,
    pair: null, // wasm-v1.16: no pair host
    semiMajorAxisM: null,
    eccentricity: null,
    periodS: null,
    equilibriumK: null,
    habitable: null,
    albedo: null,
  });
  assert.equal(earth.kind, "planet");
  assert.equal(earth.teffK, null);
  assert.equal(earth.luminosityW, null);
  assert.equal(earth.stellarProvenance, null);
  assert.deepEqual(earth.derived, {
    host: 0,
    pair: null,
    semiMajorAxisM: AU,
    eccentricity: 0,
    periodS: 3.15e7,
    equilibriumK: 255,
    habitable: 0,
    albedo: 0.3,
  });
  const moon = bodies.at(-1);
  assert.equal(moon.kind, "moon");
  assert.equal(moon.derived.host, 3);
});

test("v1.3: an unknown kind or an out-of-range host invalidates the snapshot", async () => {
  const m = mockLab();
  const lab = createLab(asLabExports(m.exports));
  lab.reset();
  m.knobs.kind = 9;
  assert.equal(lab.snapshot(), null);
  m.knobs.kind = null;
  for (const host of [5, -1, 0.5, Number.POSITIVE_INFINITY]) {
    m.knobs.host = host;
    assert.equal(lab.snapshot(), null, `host ${host}`);
  }
  m.knobs.host = null;
  assert.notEqual(lab.snapshot(), null);
});

test("v1.3: an undefined momentum ratio is shown as NaN; energy stays strict while runnable", async () => {
  const m = mockLab();
  const lab = createLab(asLabExports(m.exports));
  lab.reset();
  m.knobs.momentum = Number.POSITIVE_INFINITY; // |P - P0| over a zero baseline
  const s = lab.snapshot();
  assert.ok(Number.isNaN(s.momentumDrift));
  assert.equal(s.runnable, true);
  m.knobs.energy = Number.NaN;
  assert.equal(lab.snapshot(), null);
});

test("v1.3: the empty preset is a valid paused snapshot; play is refused until runnable", async () => {
  const h = await builder();
  const s = h.last("snapshot");
  assert.equal(s.running, false);
  assert.equal(s.snapshot.preset, EMPTY);
  assert.equal(s.snapshot.runnable, false);
  assert.deepEqual(s.snapshot.bodies, []);
  assert.ok(Number.isNaN(s.snapshot.energyDrift));
  await h.runtime.handle({ type: "play" });
  assert.deepEqual(h.events.at(-1), {
    type: "halted",
    code: "notReady",
    message: "Add at least two bodies to run.",
  });
  assert.equal(h.timers.size, 0);
  assert.deepEqual(h.lab.calls.step, []);
  // One star is still not runnable.
  await h.runtime.handle({ id: 1, ...STAR });
  assert.equal(h.last("snapshot").snapshot.runnable, false);
  await h.runtime.handle({ type: "play" });
  assert.equal(h.events.at(-1).code, "notReady");
  // Edits after a refusal are accepted (no halt is latched); a planet makes it runnable.
  await h.runtime.handle({ id: 2, ...PLANET });
  assert.deepEqual(h.last("edit"), { type: "edit", id: 2, ok: true });
  assert.equal(h.last("snapshot").snapshot.runnable, true);
  await h.runtime.handle({ type: "play" });
  assert.equal(h.timers.size, 1);
});

test("v1.3: addStar and addCompanion are edits: ok, then a t = 0 snapshot", async () => {
  const h = await builder();
  const n = h.events.length;
  await h.runtime.handle({
    type: "addStar",
    id: 1,
    kind: 0,
    positionM: [AU, 2 * AU, 99],
    velocityMS: [1, 2, 99],
  });
  assert.deepEqual(
    h.events.slice(n).map((e) => e.type),
    ["edit", "snapshot"],
  );
  assert.deepEqual(h.events[n], { type: "edit", id: 1, ok: true });
  const star = h.events[n + 1].snapshot.bodies[0];
  assert.equal(star.name, "Star 1");
  assert.equal(star.kind, "star");
  assert.equal(star.generated, true);
  assert.equal(star.stellarProvenance, "zeroAgeFit");
  assert.deepEqual(star.positionM, [AU, 2 * AU, 0], "z is ignored");
  assert.deepEqual(star.velocityMS, [1, 2, 0]);
  await h.runtime.handle({ type: "addCompanion", id: 2, kind: 1, host: 0, separationM: 0.1 * AU });
  assert.deepEqual(h.last("edit"), { type: "edit", id: 2, ok: true });
  const s = h.last("snapshot").snapshot;
  assert.deepEqual(
    s.bodies.map((b) => [b.name, b.kind]),
    [
      ["Star 1", "star"],
      ["Star 2", "blackHole"],
    ],
  );
  assert.equal(s.runnable, true);
  assert.equal(s.elapsedS, 0);
  // Rejections carry a readable reason and change nothing.
  for (const [id, cmd, pattern] of [
    [3, { type: "addStar", kind: 7, positionM: ZERO, velocityMS: ZERO }, /star could not be added/],
    [
      4,
      { type: "addStar", kind: 0, positionM: [Number.NaN, 0, 0], velocityMS: ZERO },
      /Enter a number/,
    ],
    [5, { type: "addCompanion", kind: 0, host: 5, separationM: AU }, /companion star could not/],
    [
      6,
      { type: "addCompanion", kind: 0, host: 0, separationM: Number.POSITIVE_INFINITY },
      /Enter a number/,
    ],
    [7, { type: "addCompanion", kind: 0.5, host: 0, separationM: AU }, /companion star could not/],
  ]) {
    const before = h.events.length;
    await h.runtime.handle({ id, ...cmd });
    assert.equal(h.events.length, before + 1, `edit ${id}`);
    assert.equal(h.events.at(-1).ok, false);
    assert.equal(h.events.at(-1).code, "invalid");
    assert.match(h.events.at(-1).message, pattern);
  }
  assert.equal(h.last("snapshot").snapshot.bodies.length, 2);
});

test("v1.3: addBody uses the template default for a null mass and enforces its limits", async () => {
  const h = await builder({}, [STAR]);
  await h.runtime.handle({ id: 1, ...PLANET });
  assert.deepEqual(h.last("edit"), { type: "edit", id: 1, ok: true });
  let planet = h.last("snapshot").snapshot.bodies[1];
  assert.equal(planet.name, "Earth 1");
  assert.equal(planet.massKg, EARTH);
  assert.equal(planet.generated, true);
  await h.runtime.handle({ ...PLANET, id: 2, template: 1, massKg: 4 * EARTH });
  planet = h.last("snapshot").snapshot.bodies[2];
  assert.equal(planet.name, "Super-Earth 1");
  assert.equal(planet.massKg, 4 * EARTH);
  await h.runtime.handle({ ...PLANET, id: 3, template: 1, massKg: 100 * EARTH });
  assert.equal(h.last("edit").code, "invalid");
  assert.match(h.last("edit").message, /mass is within the stated range/);
  await h.runtime.handle({ ...PLANET, id: 4, massKg: Number.NaN });
  assert.match(h.last("edit").message, /Enter a number/);
  await h.runtime.handle({ ...PLANET, id: 5, template: 9 });
  assert.equal(h.last("edit").code, "invalid");
  await h.runtime.handle({ ...PLANET, id: 6, host: -1 });
  assert.equal(h.last("edit").code, "invalid");
  assert.equal(h.last("snapshot").snapshot.bodies.length, 3);
});

test("v1.3: setState moves a builder body and restarts at t = 0; catalog bodies refuse", async () => {
  const h = await builder({}, [STAR, PLANET]);
  await h.runtime.handle({ type: "play" });
  h.run(30);
  await h.runtime.handle({ type: "pause" });
  await h.runtime.handle({
    type: "setState",
    id: 1,
    index: 1,
    positionM: [2 * AU, 0, 1e9],
    velocityMS: [0, 2e4, 5],
  });
  assert.deepEqual(h.last("edit"), { type: "edit", id: 1, ok: true });
  const s = h.last("snapshot").snapshot;
  assert.equal(s.elapsedS, 0);
  assert.deepEqual(s.bodies[1].positionM, [2 * AU, 0, 1e9]);
  assert.deepEqual(s.bodies[1].velocityMS, [0, 2e4, 5]);
  await h.runtime.handle({
    type: "setState",
    id: 2,
    index: 1,
    positionM: [0, 0],
    velocityMS: ZERO,
  });
  assert.match(h.last("edit").message, /Enter a number/);
  await h.runtime.handle({
    type: "setState",
    id: 3,
    index: 1.5,
    positionM: ZERO,
    velocityMS: ZERO,
  });
  assert.match(h.last("edit").message, /does not exist/);
  await h.runtime.handle({ type: "loadPreset", id: 4, preset: 1 });
  await h.runtime.handle({ type: "setState", id: 5, index: 3, positionM: ZERO, velocityMS: ZERO });
  assert.equal(h.last("edit").code, "invalid");
  assert.match(h.last("edit").message, /Only bodies you added can be moved/);
});

test("v1.3: every builder edit is refused while running", async () => {
  const h = await builder({}, [STAR, PLANET]);
  await h.runtime.handle({ type: "play" });
  h.run(5);
  const before = h.last("snapshot").snapshot;
  for (const [id, cmd] of [
    [1, STAR],
    [2, { type: "addCompanion", kind: 0, host: 0, separationM: AU }],
    [3, PLANET],
    [4, { type: "setState", index: 1, positionM: ZERO, velocityMS: ZERO }],
  ]) {
    await h.runtime.handle({ id, ...cmd });
    assert.deepEqual(h.last("edit"), {
      type: "edit",
      id,
      ok: false,
      code: "invalid",
      message: "Pause before editing.",
    });
  }
  assert.equal(h.last("snapshot").snapshot.bodies.length, before.bodies.length);
  assert.equal(h.timers.size, 1);
});

test("v1.3: a merge is announced before the snapshot that first shows it", async () => {
  const h = await builder({ mergeAt: 3 }, [STAR, PLANET, { ...PLANET, template: 1 }]);
  await h.runtime.handle({ type: "play" });
  const n = h.events.length;
  h.run(5); // 1 day/s: 0.792 steps per tick, so the third step lands on the fourth tick
  const sent = h.events.slice(n);
  const at = sent.findIndex((e) => e.type === "merged");
  assert.ok(at >= 0);
  assert.deepEqual(sent[at], {
    type: "merged",
    merges: [{ survivor: "Star 1", absorbed: "Super-Earth 1", timeS: 3 * STEP_S }],
  });
  assert.equal(sent[at + 1].type, "snapshot");
  assert.equal(sent[at + 1].running, true, "two bodies remain, so the run continues");
  assert.deepEqual(
    sent[at + 1].snapshot.bodies.map((b) => b.name),
    ["Star 1", "Earth 1"],
  );
  assert.equal(sent.filter((e) => e.type === "merged").length, 1);
  const prior = sent.slice(0, at).filter((e) => e.type === "snapshot");
  assert.ok(prior.every((e) => e.snapshot.bodies.length === 3));
});

test("v1.3: a merge down to one body stops the run with a notice; play is then refused", async () => {
  const h = await builder({ mergeAt: 2 }, [STAR, PLANET]);
  await h.runtime.handle({ type: "setRate", daysPerS: 5 });
  await h.runtime.handle({ type: "play" });
  const n = h.events.length;
  h.run(3);
  const sent = h.events.slice(n);
  assert.deepEqual(
    sent.map((e) => e.type),
    ["merged", "snapshot", "halted"],
  );
  assert.equal(sent[0].merges[0].absorbed, "Earth 1");
  assert.equal(sent[1].running, false);
  assert.equal(sent[1].snapshot.runnable, false);
  assert.equal(sent[1].snapshot.bodies.length, 1);
  assert.equal(sent[2].code, "notReady");
  assert.match(sent[2].message, /Only one body is left/);
  assert.equal(h.timers.size, 0);
  assert.equal(h.lab.calls.step.length, 1, "no step after the system stopped being runnable");
  await h.runtime.handle({ type: "play" });
  assert.equal(h.events.at(-1).message, "Add at least two bodies to run.");
  // An edit makes it runnable again.
  await h.runtime.handle({ id: 9, ...PLANET });
  assert.deepEqual(h.last("edit"), { type: "edit", id: 9, ok: true });
  await h.runtime.handle({ type: "play" });
  assert.equal(h.timers.size, 1);
});

test("v1.3: the worker loops lab_step when the engine's work budget returns early", async () => {
  const h = harness({ budget: 10 });
  await h.runtime.handle({ type: "init" });
  await h.runtime.handle({ type: "setRate", daysPerS: 60 });
  await h.runtime.handle({ type: "play" });
  h.run(1); // 47 steps due
  assert.deepEqual(h.lab.calls.step, [47, 37, 27, 17, 7]);
  assert.equal(h.last("snapshot").snapshot.elapsedS, 47 * STEP_S);
  assert.equal(h.last("snapshot").running, true);
  assert.equal(
    h.events.filter((e) => e.type === "snapshot" && e.running).length,
    2,
    "one snapshot for play, one for the tick: derived values are read only when sent",
  );
  assert.ok(!h.events.some((e) => e.type === "halted"));
});

test("v1.3: the steps-taken loop stops at the tick's time budget and drops the rest", async () => {
  let h;
  h = harness({ budget: 10, onStep: () => (h.clock.t += 1) }); // 1 ms of wall clock per step
  await h.runtime.handle({ type: "init" });
  await h.runtime.handle({ type: "setRate", daysPerS: 60 });
  await h.runtime.handle({ type: "play" });
  h.run(1); // 47 due; each call of 10 steps costs 10 ms
  assert.deepEqual(h.lab.calls.step, [47, 37, 27]);
  assert.equal(h.last("snapshot").snapshot.elapsedS, 30 * STEP_S);
  assert.ok(!h.events.some((e) => e.type === "halted"));
  // The next tick plans from wall clock only (63 ms since the last tick began, plus the 0.52
  // fractional carry = 91.24); the 17 dropped steps are not carried over.
  h.run(1);
  assert.equal(h.lab.calls.step[3], 91);
});

test("v1.3: a failure inside the loop keeps earlier merges and halts at the last valid state", async () => {
  const h = await builder({ budget: 2, mergeAt: 1, encounterAfter: 2 }, [
    STAR,
    PLANET,
    { ...PLANET, template: 1 },
  ]);
  await h.runtime.handle({ type: "setRate", daysPerS: 5 });
  await h.runtime.handle({ type: "play" });
  const n = h.events.length;
  h.run(1); // 3 steps due: [3 -> 2 taken, one merge], [1 -> encounter before any step]
  const sent = h.events.slice(n);
  assert.deepEqual(
    sent.map((e) => e.type),
    ["merged", "snapshot", "halted"],
  );
  assert.equal(sent[1].running, false);
  assert.deepEqual(h.lab.calls.step, [3, 1]);
  assert.equal(sent[1].snapshot.elapsedS, 2 * STEP_S);
  assert.equal(sent[1].snapshot.bodies.length, 2);
  assert.equal(sent[2].code, "encounter");
});

// ---- worker-v1.4 science overlays and builder metadata (TASK-0033) ---------------------------

test("v1.4: generated comes from body field 12, not from names", async () => {
  const m = mockLab();
  const lab = createLab(asLabExports(m.exports));
  lab.loadPreset(EMPTY);
  lab.addStar(0, ZERO, ZERO);
  lab.addBody(0, 0, AU, null);
  assert.deepEqual(
    lab.snapshot().bodies.map((b) => [b.name, b.generated]),
    [
      ["Star 1", true],
      ["Earth 1", true],
    ],
  );
  // A catalog body whose name ends in a digit is still catalog data when field 12 says so.
  const renamed = { ...m.exports, lab_body: (i, f) => (f === 12 ? 0 : m.exports.lab_body(i, f)) };
  assert.ok(
    createLab(asLabExports(renamed))
      .snapshot()
      .bodies.every((b) => !b.generated),
  );
});

test("v1.4: overlays pair every body with its derived host", async () => {
  const h = harness();
  await h.runtime.handle({ type: "init" });
  // The first snapshot already carries overlays.
  assert.deepEqual(h.events[1].snapshot.overlays.hz, [
    { star: 0, innerM: 0.95 * AU, outerM: 1.68 * AU },
  ]);
  await h.runtime.handle({ type: "loadPreset", id: 1, preset: 1 });
  const { bodies, overlays } = h.last("snapshot").snapshot;
  assert.deepEqual(overlays.hz, [{ star: 0, innerM: 0.95 * AU, outerM: 1.68 * AU }]);
  // Roche: one entry per (host, non-stellar body) pair, in body order; the Moon's host is Earth.
  assert.deepEqual(
    overlays.roche.map((r) => [r.primary, r.satellite]),
    [
      [0, 1],
      [0, 2],
      [0, 3],
      [0, 4],
      [0, 5],
      [3, 6],
    ],
  );
  const moon = overlays.roche.at(-1);
  assert.equal(moon.fluidM, 2.44 * bodies[3].radiusM);
  assert.equal(moon.rigidM, 1.26 * bodies[3].radiusM);
  // Lagrange: largest secondaries first (Jupiter, Earth, Venus, Mars, Mercury, Moon).
  assert.deepEqual(
    overlays.lagrange.map((l) => [l.primary, l.secondary]),
    [
      [0, 5],
      [0, 3],
      [0, 2],
      [0, 4],
      [0, 1],
      [3, 6],
    ],
  );
  for (const l of overlays.lagrange) {
    assert.equal(l.points.length, 5);
    assert.ok(l.points.every((p) => p.length === 3 && p.every(Number.isFinite)));
    assert.equal(l.stable, true);
  }
  assert.deepEqual(overlays.lagrange[0].points[0], [
    bodies[5].positionM[0] + 1e6,
    bodies[5].positionM[1] + 1e6,
    bodies[5].positionM[2] + 1e6,
  ]);
});

test("v1.4: stars and black holes get no Roche limit; comparable masses get no Lagrange points", async () => {
  const BLACK_HOLE = { ...STAR, kind: 1, positionM: [10 * AU, 0, 0], velocityMS: [0, 1e4, 0] };
  const h = await builder({}, [STAR, BLACK_HOLE, PLANET]);
  const { bodies, overlays } = h.last("snapshot").snapshot;
  assert.deepEqual(
    bodies.map((b) => b.kind),
    ["star", "blackHole", "planet"],
  );
  assert.deepEqual(
    overlays.hz.map((z) => z.star),
    [0],
  );
  assert.deepEqual(
    overlays.roche.map((r) => [r.primary, r.satellite]),
    [[0, 2]],
  );
  // The black hole (10 solar masses about a 1 solar mass host) is far above the 0.1 ratio.
  assert.deepEqual(
    overlays.lagrange.map((l) => [l.primary, l.secondary]),
    [[0, 2]],
  );
});

test("v1.4: overlay entries with any NaN are dropped, never sent", async () => {
  const h = harness();
  await h.runtime.handle({ type: "init" });
  Object.assign(h.lab.knobs, { hzNaN: true, rocheNaN: 2, lagrangeNaN: 3 });
  await h.runtime.handle({ type: "setRate", daysPerS: 5 });
  const { overlays } = h.last("snapshot").snapshot;
  assert.deepEqual(overlays.hz, []);
  assert.deepEqual(
    overlays.roche.map((r) => r.satellite),
    [1, 3, 4],
  );
  assert.deepEqual(
    overlays.lagrange.map((l) => l.secondary),
    [2, 4, 1],
  );
  const all = [
    ...overlays.hz.flatMap((z) => [z.innerM, z.outerM]),
    ...overlays.roche.flatMap((r) => [r.fluidM, r.rigidM]),
    ...overlays.lagrange.flatMap((l) => l.points.flat()),
  ];
  assert.ok(all.every(Number.isFinite));
  // The empty system has empty arrays, not a missing field.
  await h.runtime.handle({ type: "loadPreset", id: 9, preset: EMPTY });
  assert.deepEqual(h.last("snapshot").snapshot.overlays, { hz: [], roche: [], lagrange: [] });
});

test("v1.4: at most 8 Lagrange pairs are computed, largest secondaries first", async () => {
  const planets = Array.from({ length: 10 }, (_, k) => ({
    ...PLANET,
    orbitM: (1 + k) * AU,
    massKg: (0.6 + 0.1 * k) * EARTH,
  }));
  const h = await builder({}, [STAR, ...planets]);
  h.lab.calls.lagrange.clear();
  await h.runtime.handle({ type: "setRate", daysPerS: 5 });
  const { overlays } = h.last("snapshot").snapshot;
  assert.equal(overlays.roche.length, 10);
  // Bodies 1..10 have increasing masses: the 8 heaviest are 10 down to 3.
  assert.deepEqual(
    overlays.lagrange.map((l) => l.secondary),
    [10, 9, 8, 7, 6, 5, 4, 3],
  );
  // The cap bounds the work too: the two lightest pairs are never queried.
  assert.equal(h.lab.calls.lagrange.size, 8);
  assert.ok(!h.lab.calls.lagrange.has("0:1") && !h.lab.calls.lagrange.has("0:2"));
});

test("v1.4: an invalid state computes no overlays", async () => {
  const m = mockLab();
  const lab = createLab(asLabExports(m.exports));
  m.knobs.host = 99;
  m.exports.lab_reset();
  m.calls.lagrange.clear();
  assert.equal(lab.snapshot(), null);
  assert.equal(m.calls.lagrange.size, 0);
});

test("originId reads field 11 (template or star-kind id, NaN is null); albedo is optional", async () => {
  const m = mockLab();
  const lab = createLab(asLabExports(m.exports));
  lab.loadPreset(EMPTY);
  lab.addStar(1, ZERO, ZERO);
  lab.addBody(1, 0, AU, null);
  let s = lab.snapshot();
  assert.deepEqual(
    s.bodies.map((b) => [b.kind, b.originId, b.derived.albedo]),
    [
      ["blackHole", 1, null],
      ["planet", 1, 0.3],
    ],
  );
  lab.loadPreset(0);
  assert.ok(lab.snapshot().bodies.every((b) => b.originId === null));
  // An engine without field 9 (NaN) or with an out-of-range albedo gives null, not a failure.
  for (const bad of [Number.NaN, 1.5, -0.1, Number.POSITIVE_INFINITY]) {
    m.knobs.albedo = bad;
    s = lab.snapshot();
    assert.ok(s !== null);
    assert.ok(s.bodies.every((b) => b.derived.albedo === null));
  }
});

// ---------- worker-v1.5 star age (TASK-0038) ----------
const GYR = 1e9 * 365.25 * 86_400;

test("v1.5: setStarAge ages a generated star: ok, then a t = 0 snapshot with the new values", async () => {
  const h = await builder({}, [STAR, PLANET]);
  const fresh = h.last("snapshot").snapshot.bodies[0];
  assert.equal(fresh.ageS, 0, "a new builder star has age 0");
  assert.ok(Math.abs(fresh.msLifetimeS / GYR - 10) < 1e-9, "t_MS from field 14");
  assert.equal(fresh.endState, "whiteDwarf");
  assert.equal(fresh.stellarProvenance, "zeroAgeFit");
  const planet = h.last("snapshot").snapshot.bodies[1];
  assert.deepEqual([planet.ageS, planet.msLifetimeS, planet.endState], [null, null, null]);
  await h.runtime.handle({ type: "play" });
  h.run(10);
  await h.runtime.handle({ type: "pause" });
  const n = h.events.length;
  await h.runtime.handle({ type: "setStarAge", id: 9, index: 0, ageS: 4.57 * GYR });
  assert.deepEqual(
    h.events.slice(n).map((e) => e.type),
    ["edit", "snapshot"],
  );
  assert.deepEqual(h.events[n], { type: "edit", id: 9, ok: true }, "no ageClamped when kept");
  const s = h.events[n + 1].snapshot;
  assert.equal(s.elapsedS, 0, "an age change rebuilds from t = 0");
  assert.equal(s.bodies[0].ageS, 4.57 * GYR);
  assert.equal(s.bodies[0].stellarProvenance, "evolved");
  // t_MS itself is accepted (tau = 1).
  await h.runtime.handle({ type: "setStarAge", id: 10, index: 0, ageS: fresh.msLifetimeS });
  assert.equal(h.last("edit").ok, true);
});

test("v1.5: setStarAge refusals give a readable reason and change nothing", async () => {
  const h = await builder({}, [STAR, PLANET, { ...STAR, kind: 1, positionM: [9 * AU, 0, 0] }]);
  const before = h.last("snapshot").snapshot;
  for (const [id, index, ageS, pattern] of [
    [1, 1, GYR, /Only generated main-sequence stars can be aged/],
    [2, 2, GYR, /Only generated main-sequence stars can be aged/],
    [3, 0, 11 * GYR, /Older than this star's main-sequence lifetime \(10 Gyr\)/],
    [4, 0, -1, /Enter an age of 0 or more/],
    [5, 0, Number.NaN, /Enter a number/],
    [6, 7, GYR, /does not exist/],
    [7, 0.5, GYR, /does not exist/],
  ]) {
    const n = h.events.length;
    await h.runtime.handle({ type: "setStarAge", id, index, ageS });
    assert.equal(h.events.length, n + 1, `edit ${id}`);
    const e = h.events.at(-1);
    assert.equal(e.ok, false);
    assert.equal(e.code, "invalid");
    assert.match(e.message, pattern);
    assert.match(e.message, /The run is unchanged\./);
  }
  assert.deepEqual(h.last("snapshot").snapshot, before);
  // The catalog Sun of preset 0 is not a builder star.
  await h.runtime.handle({ type: "loadPreset", id: 20, preset: 0 });
  await h.runtime.handle({ type: "setStarAge", id: 21, index: 0, ageS: GYR });
  assert.match(h.last("edit").message, /present-day Sun uses observed values/);
  // Refused while running, like every edit.
  await h.runtime.handle({ type: "loadPreset", id: 22, preset: EMPTY });
  for (const [k, e] of [STAR, PLANET].entries()) await h.runtime.handle({ id: 30 + k, ...e });
  await h.runtime.handle({ type: "play" });
  await h.runtime.handle({ type: "setStarAge", id: 40, index: 0, ageS: GYR });
  assert.equal(h.last("edit").message, "Pause before editing.");
});

test("v1.5: a star outside the model's mass range has no t_MS and refuses an age", async () => {
  const m = mockLab();
  const lab = createLab(asLabExports(m.exports));
  lab.loadPreset(EMPTY);
  lab.addStar(0, ZERO, ZERO);
  lab.addBody(0, 0, AU, null);
  assert.ok(lab.snapshot().bodies[0].msLifetimeS > 0);
  // As after a merger to 160 Msun: field 14 is NaN.
  m.knobs.outOfRange = true;
  const s = lab.snapshot();
  assert.ok(s !== null, "a star outside the range is still a valid snapshot");
  assert.equal(s.bodies[0].msLifetimeS, null);
  const r = lab.setStarAge(0, GYR);
  assert.equal(r.ok, false);
  assert.match(r.message, /outside the model's mass range/);
});

test("v1.5: a mass edit that clamps an aged star reports ageClamped on its edit result", async () => {
  const h = await builder({}, [STAR, PLANET]);
  await h.runtime.handle({ type: "setStarAge", id: 1, index: 0, ageS: 8 * GYR });
  // 2 Msun: t_MS = 10 Gyr / 2^2.5 = 1.77 Gyr, so the age clamps.
  await h.runtime.handle({ type: "setMass", id: 2, index: 0, massKg: 2 * SUN });
  assert.deepEqual(h.last("edit"), { type: "edit", id: 2, ok: true, ageClamped: "clamped" });
  const star = h.last("snapshot").snapshot.bodies[0];
  assert.equal(star.ageS, star.msLifetimeS);
  // A later edit that leaves the age alone omits the field again.
  await h.runtime.handle({ type: "setMass", id: 3, index: 1, massKg: EARTH });
  assert.deepEqual(h.last("edit"), { type: "edit", id: 3, ok: true });
});

test("v1.5: a merge that resets an aged star carries ageClamped on the merged event", async () => {
  const h = await builder({ mergeAt: 2 }, [STAR, PLANET, { ...PLANET, template: 1 }]);
  h.lab.knobs.mergeClamp = 2;
  await h.runtime.handle({ type: "setRate", daysPerS: 5 });
  await h.runtime.handle({ type: "play" });
  h.run(3);
  const merged = h.last("merged");
  assert.equal(merged.ageClamped, "reset");
  assert.equal(merged.merges.length, 1);
});

test("v1.5: ageClamped survives later step calls in the same tick (CODEX-APP-M1c #3)", async () => {
  // One step per engine call, so the merge's call is followed by more calls that reset the code.
  const h = await builder({ mergeAt: 2, maxStepsPerCall: 1 }, [
    STAR,
    PLANET,
    { ...PLANET, template: 1 },
  ]);
  h.lab.knobs.mergeClamp = 1;
  await h.runtime.handle({ type: "setRate", daysPerS: 60 });
  await h.runtime.handle({ type: "play" });
  h.run(3);
  const merged = h.last("merged");
  assert.ok(merged, "a merged event was posted");
  assert.equal(merged.ageClamped, "clamped");
});

test("v1.5: end-state codes 0-4 map to names; an unknown code invalidates the snapshot", async () => {
  const m = mockLab();
  const lab = createLab(asLabExports(m.exports));
  lab.loadPreset(EMPTY);
  lab.addStar(0, ZERO, ZERO);
  assert.ok(lab.snapshot() !== null);
  m.knobs.endState = 7;
  assert.equal(lab.snapshot(), null);
  for (const [code, name] of [
    [0, null],
    [1, "whiteDwarf"],
    [2, "whiteDwarfOrNeutronStar"],
    [3, "neutronStar"],
    [4, "neutronStarOrBlackHole"],
  ]) {
    m.knobs.endState = code;
    assert.equal(lab.snapshot().bodies[0].endState, name);
  }
});

// ---------- worker-v1.6 replaceStar (TASK-0044) ----------
test("v1.6: replaceStar keeps mass and state, then sends ok and a t = 0 snapshot", async () => {
  const h = harness();
  await h.runtime.handle({ type: "init" });
  const before = h.last("snapshot").snapshot.bodies[0];
  const n = h.events.length;
  await h.runtime.handle({ type: "replaceStar", id: 5, index: 0, kind: 0 });
  assert.deepEqual(
    h.events.slice(n).map((e) => e.type),
    ["edit", "snapshot"],
  );
  assert.deepEqual(h.events[n], { type: "edit", id: 5, ok: true });
  const after = h.events[n + 1].snapshot.bodies[0];
  assert.equal(h.events[n + 1].snapshot.elapsedS, 0);
  assert.equal(after.name, "Sun", "only kind 5 (here 1) renames");
  assert.equal(after.massKg, before.massKg);
  assert.deepEqual(after.positionM, before.positionM);
  assert.equal(after.generated, true, "the replaced star is a builder body");
});

test("v1.6: replaceStar to the black hole kind renames the star", async () => {
  const h = await builder({}, [{ ...STAR, kind: 1 }, PLANET]);
  await h.runtime.handle({ type: "replaceStar", id: 9, index: 0, kind: 1 });
  assert.equal(h.last("edit").ok, true);
  const hole = h.last("snapshot").snapshot.bodies[0];
  assert.equal(hole.name, "Star 1 (black hole)");
  assert.equal(hole.kind, "blackHole");
  assert.equal(hole.luminosityW, null);
});

test("v1.6: replaceStar refusals give a readable reason and change nothing", async () => {
  const h = harness();
  await h.runtime.handle({ type: "init" });
  const before = h.last("snapshot").snapshot;
  for (const [id, index, kind, pattern] of [
    [1, 3, 0, /Only a star can be replaced, and Earth is not one/],
    [2, 0, 1, /outside the Black hole's limits/],
    [3, 0, 9, /That star type does not exist/],
    [4, 9, 0, /does not exist/],
    [5, 0.5, 0, /does not exist/],
  ]) {
    const n = h.events.length;
    await h.runtime.handle({ type: "replaceStar", id, index, kind });
    assert.equal(h.events.length, n + 1, `edit ${id}`);
    const e = h.events.at(-1);
    assert.equal(e.ok, false);
    assert.equal(e.code, "invalid");
    assert.match(e.message, pattern);
    assert.match(e.message, /unchanged/);
  }
  assert.deepEqual(h.last("snapshot").snapshot, before);
  await h.runtime.handle({ type: "play" });
  await h.runtime.handle({ type: "replaceStar", id: 6, index: 0, kind: 0 });
  assert.equal(h.last("edit").message, "Pause before editing.");
});

// ---------- worker-v1.7 fast time (TASK-0047) ----------

const DAY = 86_400;
const YEAR_DAYS = 365.25;
const H30 = 2_592_000;

/** A harness whose fake clock advances `msPerTrial` per trial force sweep over 10 pairs. */
function costly(msPerStepAtOneSubstep, options = {}) {
  let h;
  const substepsAt = options.substepsAt ?? (() => 1);
  h = harness({
    ...options,
    onStep: (hS) => {
      h.clock.t += (msPerStepAtOneSubstep * (4 * substepsAt(hS) - 2)) / 2;
    },
  });
  return h;
}

test("v1.7: rates go from 1 day/s to 1 Myr/s", async () => {
  const { RATES_DAYS_PER_S } = await import("../../apps/web/src/sim/protocol.ts");
  assert.deepEqual(
    [...RATES_DAYS_PER_S],
    [1, 5, 20, 60, 365.25, 3652.5, 36525, 365250, 3652500, 36525000, 365250000],
  );
});

test("v1.7: low rates keep h = 3600 s and the engine is never asked to change it", async () => {
  const h = costly(0.001);
  await h.runtime.handle({ type: "init" });
  await h.runtime.handle({ type: "setRate", daysPerS: 60 });
  await h.runtime.handle({ type: "play" });
  h.run(60);
  assert.deepEqual(h.lab.setSteps, []);
  const s = h.last("snapshot").snapshot;
  assert.equal(s.stepS, 3600);
  assert.ok(Math.abs(s.achievedDaysPerS - 60) < 3, String(s.achievedDaysPerS));
  assert.equal(s.limit, null);
});

test("v1.7: a high rate climbs the ladder to the smallest h that fits the frame budget", async () => {
  // 0.002 ms per plain step. 100 yr/s is 36,525 d/s; per 33 ms frame that is 28,930 steps at
  // 1 h (58 ms), 4,822 at 6 h (9.6 ms) and 1,205 at 1 d (2.4 ms): 1 d is the smallest that fits.
  const h = costly(0.002);
  await h.runtime.handle({ type: "init" });
  await h.runtime.handle({ type: "setRate", daysPerS: 36_525 });
  await h.runtime.handle({ type: "play" });
  h.run(60);
  const s = h.last("snapshot").snapshot;
  assert.equal(s.stepS, DAY);
  assert.ok(Math.abs(s.achievedDaysPerS / 36_525 - 1) < 0.05, String(s.achievedDaysPerS));
  assert.equal(s.limit, null);
  assert.ok(Number.isInteger(s.elapsedS / 3600));
});

test("v1.7: compute-limited at 30 d the snapshot says budget and reports the real rate", async () => {
  // 0.05 ms per step: 1 Myr/s needs 12.2 M steps/s at 30 d, far beyond the 25 ms tick budget
  // (about 500 steps per tick). The achieved rate is reported as measured, never as 1 Myr/s.
  const h = costly(0.05);
  await h.runtime.handle({ type: "init" });
  await h.runtime.handle({ type: "setRate", daysPerS: 365_250_000 });
  await h.runtime.handle({ type: "play" });
  h.run(90);
  const s = h.last("snapshot").snapshot;
  assert.equal(s.stepS, H30);
  assert.equal(s.limit, "budget");
  assert.ok(s.achievedDaysPerS > 0 && s.achievedDaysPerS < 0.01 * 365_250_000);
  assert.ok(!h.events.some((e) => e.type === "halted"));
});

test("v1.7: an orbit that forces substeps makes large h no cheaper, so h stays small", async () => {
  // A Moon-like orbit: core accepts at most 36,000 s per substep (10 h). At h = 30 d each step
  // costs 128 substeps, so per simulated day 6 h steps are as cheap as 30 d ones.
  const substepsAt = (hS) => pace.substepsAt(hS, 36_000);
  const h = costly(0.01, { substepsAt });
  await h.runtime.handle({ type: "init" });
  await h.runtime.handle({ type: "setRate", daysPerS: 365_250 });
  await h.runtime.handle({ type: "play" });
  h.run(120);
  const s = h.last("snapshot").snapshot;
  // 1 kyr/s is over budget at every h, so the cheapest h per simulated day wins. 30 d with 128
  // substeps costs 510 trials per 30 d; 6 h costs 2 trials (or 6 if the guess says 2 substeps)
  // per quarter day: 6 h is cheaper and more accurate.
  assert.equal(s.limit, "budget");
  assert.equal(s.stepS, 21_600);
  assert.ok(s.achievedDaysPerS < 0.9 * 365_250);
});

test("v1.7: ENCOUNTER at a large h retries at the next lower h, holds it 10 s, then climbs", async () => {
  let fail = true;
  const h = costly(0.002, {
    encounterIf: (_total, hS) => fail && hS > 86_400,
  });
  await h.runtime.handle({ type: "init" });
  await h.runtime.handle({ type: "setRate", daysPerS: 36_525_000 });
  await h.runtime.handle({ type: "play" });
  h.run(30);
  assert.ok(!h.events.some((e) => e.type === "halted"), "no halt while a lower h works");
  let s = h.last("snapshot").snapshot;
  assert.ok(s.stepS <= 86_400, String(s.stepS));
  assert.equal(s.limit, "encounter");
  fail = false;
  h.run(Math.ceil(10_500 / TICK_MS));
  s = h.last("snapshot").snapshot;
  assert.ok(s.stepS > 86_400, `climbs again after the hold: ${s.stepS}`);
  assert.notEqual(s.limit, "encounter");
});

test("v1.7: ENCOUNTER at 3600 s still halts at the last valid state", async () => {
  const h = harness({ encounterIf: (total) => total >= 30 });
  await h.runtime.handle({ type: "init" });
  await h.runtime.handle({ type: "play" });
  h.run(100);
  assert.equal(h.last("halted").code, "encounter");
  assert.equal(h.last("snapshot").snapshot.elapsedS, 30 * 3600);
});

test("v1.7: an edit restarts at h = 3600 s and paused snapshots carry no achieved rate", async () => {
  const h = costly(0.002);
  await h.runtime.handle({ type: "init" });
  await h.runtime.handle({ type: "setRate", daysPerS: 36_525 });
  await h.runtime.handle({ type: "play" });
  h.run(30);
  assert.equal(h.last("snapshot").snapshot.stepS, DAY);
  await h.runtime.handle({ type: "pause" });
  const paused = h.last("snapshot").snapshot;
  assert.equal(paused.achievedDaysPerS, null);
  assert.equal(paused.limit, null);
  await h.runtime.handle({ type: "reset", id: 1 });
  assert.equal(h.last("snapshot").snapshot.stepS, 3600);
  await h.runtime.handle({ type: "play" });
  h.run(30);
  assert.equal(h.last("snapshot").snapshot.stepS, DAY, "climbs again from the measured speed");
});

test("v1.7: pace helpers predict substeps and frame cost", () => {
  assert.equal(pace.substepsAt(3600, Number.POSITIVE_INFINITY), 1);
  assert.equal(pace.substepsAt(3600, 36_000), 1);
  assert.equal(pace.substepsAt(H30, 36_000), 128);
  assert.equal(pace.substepsAt(H30, 1), 4096, "capped at depth 12");
  // 1 yr/s, 10 pairs, 1e-5 ms per pair evaluation, one 33 ms frame at h = 1 d: 12.05 steps.
  const cost = pace.frameCostMs(DAY, YEAR_DAYS, 10, 1e-5, Number.POSITIVE_INFINITY, 33);
  assert.ok(Math.abs(cost - 12.05325 * 20 * 1e-5) < 1e-9, String(cost));
  const p = pace.createPace();
  pace.observe(p, {
    nowMs: 0,
    ms: 0,
    work: 0,
    maxSubsteps: 0,
    minSubstepS: null,
    dropped: false,
    elapsedS: 0,
  });
  assert.equal(pace.achievedDaysPerS(p), null, "needs half a second of samples");
  pace.observe(p, {
    nowMs: 600,
    ms: 0,
    work: 0,
    maxSubsteps: 0,
    minSubstepS: null,
    dropped: false,
    elapsedS: 0.6 * DAY * 10,
  });
  assert.ok(Math.abs(pace.achievedDaysPerS(p) - 10) < 1e-12);
});
