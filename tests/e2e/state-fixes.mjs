// STATE-M1c regressions (TASK-0056) against the real engine, without a browser. Drives the real
// apps/web/public/lab.wasm, the real worker runtime (sim/worker.ts), the real reducer
// (ui/useSim.ts), replay.ts, recipeFromHistory/parseScenario and placeBody. Between them sits a
// copy of useSim's edit, waiter and latest-snapshot plumbing, with every worker message delivered
// as its own ordered macrotask, as postMessage does. Adapted from the reviewer's harness
// (docs/reviews/STATE-M1c.md, "Method").
// Prints "SKIPPED: ..." and exits 0 if lab.wasm has not been built (npm run build:wasm).
// Run: node tests/e2e/state-fixes.mjs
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
const wasm = readFileSync(wasmPath);
const { createRuntime } = await import("../../apps/web/src/sim/worker.ts");
const { reducer, initialState, MERGED_REASON, savedMerge, mergeCheckText } = await import(
  "../../apps/web/src/ui/useSim.ts"
);
const { recipeFromHistory, parseScenario } = await import(
  "../../apps/web/src/persistence/scenario.ts"
);
const { replay } = await import("../../apps/web/src/ui/replay.ts");
const { placeBody } = await import("../../apps/web/src/ui/builderFlow.ts");

/** A booted engine with the app's reducer and edit plumbing (useSim.ts `edit` and its waiters). */
async function boot() {
  let now = 0;
  let state = initialState;
  let latest = null;
  let nextId = 1;
  const waiters = new Map();
  const onEvent = (event) => {
    state = reducer(state, { type: "event", event });
    if (event.type === "snapshot") latest = event.snapshot;
    if (event.type === "edit") {
      const w = waiters.get(event.id);
      if (w && event.ok) w.acked = true;
      else if (w && !event.ok) {
        waiters.delete(event.id);
        w.resolve(event);
      }
    } else if (event.type === "snapshot") {
      for (const [id, w] of waiters)
        if (w.acked) {
          waiters.delete(id);
          w.resolve({ ok: true });
        }
    }
  };
  const rt = createRuntime({
    load: async () => (await WebAssembly.instantiate(wasm, {})).instance.exports,
    post: (e) => setImmediate(() => onEvent(structuredClone(e))),
    now: () => now,
    setInterval: () => 1,
    clearInterval: () => {},
  });
  const send = (cmd) => setImmediate(() => void rt.handle(structuredClone(cmd)));
  const flush = () => new Promise((r) => setTimeout(r, 20));
  const edit = (kind, subject, build, extra = {}) => {
    const id = nextId++;
    state = reducer(state, {
      type: "editStart",
      edit: { id, kind, subject, acked: false, ...extra },
    });
    return new Promise((resolve) => {
      waiters.set(id, { resolve, acked: false });
      send(build(id));
    });
  };
  const nameAt = (i) => latest?.bodies[i]?.name ?? null;
  const q = (quiet) => ({ quiet: typeof quiet === "object" ? !!quiet?.quiet : !!quiet });
  const sim = {
    latestSnapshot: () => latest,
    announce: () => {},
    reset: () => edit("reset", "", (id) => ({ type: "reset", id }), { record: { type: "reset" } }),
    loadPreset: (p, quiet) =>
      edit("loadPreset", p.name, (id) => ({ type: "loadPreset", id, preset: p.id }), {
        ...q(quiet),
        presetId: p.id,
        record: { type: "loadPreset", preset: p.id },
      }),
    setMass: (index, name, massKg, quiet) =>
      edit("setMass", name, (id) => ({ type: "setMass", id, index, massKg }), {
        ...q(quiet),
        record: { type: "setMass", name, massKg },
      }),
    addPlanet: (orbitM, massKg, quiet) =>
      edit("addPlanet", "Nova", (id) => ({ type: "addPlanet", id, orbitM, massKg }), {
        ...q(quiet),
        record: { type: "addPlanet", orbitM, massKg },
      }),
    removeBody: (index, name, quiet) =>
      edit("removeBody", name, (id) => ({ type: "removeBody", id, index }), {
        ...q(quiet),
        record: { type: "removeBody", name },
      }),
    addStar: (k, positionM, velocityMS, opts) =>
      edit(
        "addStar",
        k.name,
        (id) => ({ type: "addStar", id, kind: k.id, positionM, velocityMS }),
        {
          ...q(opts),
          record: { type: "addStar", kind: k.id, positionM, velocityMS },
        },
      ),
    addCompanion: (k, host, separationM, opts) =>
      edit(
        "addCompanion",
        k.name,
        (id) => ({ type: "addCompanion", id, kind: k.id, host, separationM }),
        {
          ...q(opts),
          record: { type: "addCompanion", kind: k.id, host: nameAt(host), separationM },
        },
      ),
    addBody: (t, host, orbitM, massKg, opts) =>
      edit(
        "addBody",
        t.name,
        (id) => ({ type: "addBody", id, template: t.id, host, orbitM, massKg }),
        {
          ...q(opts),
          record: { type: "addBody", template: t.id, host: nameAt(host), orbitM, massKg },
        },
      ),
    setState: (index, name, positionM, velocityMS, opts) =>
      edit("setState", name, (id) => ({ type: "setState", id, index, positionM, velocityMS }), {
        ...q(opts),
        record: { type: "setState", name, positionM, velocityMS },
      }),
    setStarAge: (index, name, ageS, quiet) =>
      edit("setStarAge", name, (id) => ({ type: "setStarAge", id, index, ageS }), {
        ...q(quiet),
        record: { type: "setStarAge", name, ageS },
      }),
    replaceStar: (index, name, kind, quiet) =>
      edit("replaceStar", name, (id) => ({ type: "replaceStar", id, index, kind }), {
        ...q(quiet),
        record: { type: "replaceStar", name, kind },
      }),
    play: () => {
      state = reducer(state, { type: "transport", action: "play" });
      send({ type: "play" });
    },
    pause: () => {
      state = reducer(state, { type: "transport", action: "pause" });
      send({ type: "pause" });
    },
    rate: (daysPerS) => send({ type: "setRate", daysPerS }),
  };
  send({ type: "init" });
  await flush();
  const tick = async (n = 1) => {
    for (let i = 0; i < n; i++) {
      now += 33;
      rt.tick();
    }
    await flush();
  };
  const header = (name = "probe") => ({
    name,
    createdAt: "2026-12-22T00:00:00.000Z",
    appVersion: "test",
    preset: state.recipe.preset,
  });
  const h = {
    sim,
    tick,
    flush,
    dispatch: (action) => {
      state = reducer(state, action);
    },
    get state() {
      return state;
    },
    index: (name) => latest.bodies.findIndex((b) => b.name === name),
    recipe: () => recipeFromHistory(header(), state.recipe.history),
    replayInto: (scenario) =>
      replay(
        scenario,
        { ...sim, presets: state.presets, templates: state.templates, starKinds: state.starKinds },
        () => {},
      ),
  };
  return h;
}

const fingerprint = (snapshot) =>
  snapshot.bodies.map((b) => [b.name, b.massKg, ...b.positionM, ...b.velocityMS]);
const preset = (h, name) => h.state.presets.find((p) => p.name === name);

test("#1 reducer: reset after loadPreset 1 starts a fresh log at preset 1", () => {
  const snapshot = (p) => ({
    type: "snapshot",
    snapshot: { preset: p, bodies: [], elapsedS: 0 },
    running: false,
    rate: 5,
  });
  let s = reducer(initialState, { type: "event", event: snapshot(0) });
  const run = (edit, p) => {
    s = reducer(s, { type: "editStart", edit: { acked: false, subject: "", ...edit } });
    s = reducer(s, { type: "event", event: { type: "edit", id: edit.id, ok: true } });
    s = reducer(s, { type: "event", event: snapshot(p) });
  };
  run({ id: 1, kind: "loadPreset", presetId: 1, record: { type: "loadPreset", preset: 1 } }, 1);
  assert.deepEqual([s.recipe.preset, s.recipe.history], [1, []]);
  run({ id: 2, kind: "setMass", record: { type: "setMass", name: "Earth", massKg: 1e25 } }, 1);
  run({ id: 3, kind: "reset", record: { type: "reset" } }, 1);
  assert.deepEqual([s.recipe.preset, s.recipe.history, s.recipe.rev], [1, [], 3]);
});

test("#1 engine: Solar System, Reset, edits save and replay as preset 1 (review t2)", async () => {
  const h = await boot();
  const solar = h.state.presets[1];
  assert.ok((await h.sim.loadPreset(solar)).ok);
  assert.ok((await h.sim.reset()).ok);
  assert.ok((await h.sim.setMass(h.index("Earth"), "Earth", 1.2e25)).ok);
  // Jupiter exists only in preset 1: before the fix the recipe failed to build here.
  assert.ok((await h.sim.setMass(h.index("Jupiter"), "Jupiter", 3e27)).ok);
  const r = h.recipe();
  assert.ok(r.ok, r.message);
  assert.equal(r.value.preset, solar.id);
  assert.equal(r.value.edits.length, 2);
  const h2 = await boot();
  const out = await h2.replayInto(r.value);
  assert.ok(out.ok, out.message);
  assert.deepEqual(fingerprint(h2.state.snapshot), fingerprint(h.state.snapshot));
});

test("CODEX-0068 M1: removal follows the remnant through a merge, edit and rename", async () => {
  const h = await boot();
  const hole = h.state.starKinds.find((k) => k.id === 5);
  const sun = hole.defaultKg / 10;
  const protectedNames = () =>
    h.state.snapshot.bodies.filter((b) => b.catalogAnchor).map((b) => b.name);
  assert.ok((await h.sim.setMass(0, "Sun", 2 * sun)).ok);
  assert.ok((await h.sim.addStar(hole, [7e8, 0, 0], [0, 0, 0])).ok);
  assert.ok((await h.sim.setMass(5, "Star 1", sun)).ok);
  h.sim.play();
  await h.flush();
  // At the default 1 day/s two 33 ms ticks cover one 3600 s interval.
  await h.tick(2);
  h.sim.pause();
  await h.flush();
  assert.equal(h.state.merges.list[0]?.absorbed, "Sun");
  assert.deepEqual(protectedNames(), ["Star 1"]);
  assert.ok((await h.sim.removeBody(3, "Mars")).ok);
  assert.deepEqual(protectedNames(), ["Star 1"]);
  assert.ok((await h.sim.replaceStar(3, "Star 1", 5)).ok);
  assert.deepEqual(protectedNames(), ["Star 1 (black hole)"]);
  assert.ok((await h.sim.reset()).ok);
  assert.deepEqual(protectedNames(), ["Sun"]);
  assert.ok((await h.sim.loadPreset(preset(h, "Empty space"))).ok);
  assert.ok((await h.sim.addStar(hole, [0, 0, 0], [0, 0, 0])).ok);
  assert.deepEqual(protectedNames(), []);
});

test("#2 engine: a merge marks the run unsaveable until Reset (review t3)", async () => {
  const h = await boot();
  const star = h.state.starKinds[0];
  const earth = h.state.templates.find((t) => t.id === 2);
  assert.ok((await h.sim.loadPreset(preset(h, "Empty space"))).ok);
  assert.ok((await h.sim.addStar(star, [0, 0, 0], [0, 0, 0])).ok);
  assert.ok((await h.sim.addStar(star, [3e9, 0, 0], [0, 0, 0])).ok);
  assert.ok((await h.sim.addBody(earth, 0, 1.5e11, null)).ok);
  assert.equal(h.state.recipe.merged, false);
  h.sim.play();
  await h.flush();
  for (let i = 0; i < 400 && h.state.merges.list.length === 0; i++) await h.tick(10);
  h.sim.pause();
  await h.flush();
  assert.equal(h.state.merges.list.length, 1, "the two stars did not merge");
  assert.equal(h.state.recipe.merged, true);
  // A later edit rebuilds from the merged configuration: the mark stays.
  assert.ok((await h.sim.addBody(earth, 0, 3e11, null)).ok);
  assert.equal(h.state.recipe.merged, true);
  assert.equal(h.state.snapshot.bodies.filter((b) => b.kind === "star").length, 1);
  assert.match(MERGED_REASON, /^This run includes a collision\./);
  // Reset (or a preset load) rebuilds a configuration the log can describe again.
  assert.ok((await h.sim.reset()).ok);
  assert.equal(h.state.recipe.merged, false);
  assert.deepEqual(h.state.recipe.history, []);
});

test("#2 reducer: merged sets the mark, loadPreset clears it, a ready engine starts clean", () => {
  const merges = [{ survivor: "Star 1", absorbed: "Star 2", timeS: 10 }];
  let s = reducer(initialState, { type: "event", event: { type: "merged", merges: [] } });
  assert.equal(s.recipe.merged, false, "an empty merge event marked the run");
  s = reducer(s, { type: "event", event: { type: "merged", merges } });
  assert.equal(s.recipe.merged, true);
  s = reducer(s, {
    type: "editStart",
    edit: { id: 9, kind: "loadPreset", subject: "x", acked: false, presetId: 2 },
  });
  s = reducer(s, { type: "event", event: { type: "edit", id: 9, ok: true } });
  s = reducer(s, {
    type: "event",
    event: {
      type: "snapshot",
      snapshot: { preset: 2, bodies: [], elapsedS: 0 },
      running: false,
      rate: 5,
    },
  });
  assert.deepEqual([s.recipe.merged, s.recipe.preset], [false, 2]);
});

test("#3 a placement resolved by host name lands on that host after a removal (review t4)", async () => {
  const h = await boot();
  const moon = h.state.templates.find((t) => t.id === 8);
  const before = h.state.snapshot.bodies;
  const earth = before[h.index("Earth")];
  const at = [earth.positionM[0] + 2e7, earth.positionM[1], 0];
  // The placement starts on Earth (index 3); Mercury is removed while it is open.
  assert.ok((await h.sim.removeBody(h.index("Mercury"), "Mercury")).ok);
  // App resolves the stored host name at commit time, as Placing.place receives it.
  const host = h.index("Earth");
  assert.notEqual(host, 3);
  const r = await placeBody(h.sim, { template: moon, host, massKg: null }, at, [0, 0, 0]);
  assert.ok(r.ok, r.message);
  const added = h.state.snapshot.bodies.at(-1);
  assert.equal(h.state.snapshot.bodies[added.derived.host]?.name, "Earth");
  assert.equal(h.state.recipe.history.at(-2).host, "Earth");
});

test("#6 black hole replaced by a black hole: parser and engine agree (review t5)", async () => {
  const h = await boot();
  assert.ok((await h.sim.loadPreset(h.state.presets[1])).ok);
  assert.ok((await h.sim.replaceStar(0, "Sun", 5)).ok);
  const bh = "Sun (black hole)";
  assert.ok((await h.sim.replaceStar(h.index(bh), bh, 5)).ok);
  assert.equal(h.state.snapshot.bodies[0].name, bh);
  assert.ok((await h.sim.setMass(h.index(bh), bh, 2.2e30)).ok);
  const r = h.recipe();
  assert.ok(r.ok, r.message);
  const h2 = await boot();
  const out = await h2.replayInto(r.value);
  assert.ok(out.ok, out.message);
  assert.deepEqual(fingerprint(h2.state.snapshot), fingerprint(h.state.snapshot));
  // A clash is still refused: "X (black hole)" may not be renamed onto an existing name.
  const clash = parseScenario({
    ...r.value,
    edits: [
      { type: "addStar", kind: 0, positionM: [1e12, 0, 0], velocityMS: [0, 0, 0] },
      { type: "replaceStar", name: "Star 1", kind: 5 },
      { type: "replaceStar", name: "Star 1 (black hole)", kind: 5 },
    ],
  });
  assert.ok(clash.ok, clash.message);
});

// TASK-0103 (WALKTHROUGH-0100 M2, M3): builder help for binaries and placement.
const flow = await import("../../apps/web/src/ui/builderFlow.ts");
const AU_M = 1.495978707e11;
const G = 6.6743e-11;
const historyOf = (h) => h.state.recipe.history.map((e) => e.type);
/** Runs at `daysPerS` until `until(snapshot)` or `days` simulated days; returns the elapsed days. */
async function runUntil(h, daysPerS, days, until) {
  h.sim.rate(daysPerS);
  h.sim.play();
  await h.flush();
  let elapsed = 0;
  for (let i = 0; i < 2000 && elapsed < days; i++) {
    await h.tick(5);
    elapsed = h.state.snapshot.elapsedS / 86400;
    if (until(h.state.snapshot)) break;
  }
  h.sim.pause();
  await h.flush();
  return elapsed;
}
async function binary(h) {
  assert.ok((await h.sim.loadPreset(preset(h, "Empty space"))).ok);
  const sunLike = h.state.starKinds.find((k) => k.id === 1);
  assert.ok((await h.sim.addStar(sunLike, [0, 0, 0], [0, 0, 0])).ok);
  assert.ok((await h.sim.addCompanion(sunLike, 0, AU_M)).ok);
  return h.state.templates.find((t) => t.id === 2); // Earth
}

function sameState(a, b) {
  assert.deepEqual(
    a.map((row) => row[0]),
    b.map((row) => row[0]),
  );
  for (const [i, row] of a.entries()) {
    for (const [k, v] of row.slice(1).entries()) {
      const w = b[i][k + 1];
      const scale = k < 1 ? Math.abs(w) : k < 4 ? AU_M : 3e4; // mass, position (m), velocity (m/s)
      assert.ok(Math.abs(v - w) <= 1e-12 * scale, `${row[0]}[${k + 1}]: ${v} vs ${w}`);
    }
  }
}

/** Empty space (where placed coordinates round-trip), a Sun-like star and Jupiter 1 at 0.8 au. */
async function soloStarJupiter(h) {
  assert.ok((await h.sim.loadPreset(preset(h, "Empty space"))).ok);
  const sunLike = h.state.starKinds.find((k) => k.id === 1);
  assert.ok((await h.sim.addStar(sunLike, [0, 0, 0], [0, 0, 0])).ok);
  const jupiter = h.state.templates.find((t) => t.id === 4);
  assert.ok((await h.sim.addBody(jupiter, 0, 0.8 * AU_M, null)).ok);
  return jupiter;
}

test("TASK-0103 M3: a point inside another body is refused before any edit", async () => {
  const h = await boot();
  const jupiter = await soloStarJupiter(h);
  const before = fingerprint(h.state.snapshot);
  const log = historyOf(h);
  const j1 = h.state.snapshot.bodies[h.index("Jupiter 1")];
  const at = [j1.positionM[0] + 0.5 * j1.radiusM, j1.positionM[1], 0];
  const r = await placeBody(h.sim, { template: jupiter, host: 0, massKg: null }, at, [0, 0, 0]);
  assert.equal(r.ok, false);
  assert.equal(r.message, "Not placed: that point is inside Jupiter 1. Pick a spot further away.");
  assert.equal(r.added, undefined);
  assert.deepEqual(fingerprint(h.state.snapshot), before);
  assert.deepEqual(historyOf(h), log);
});

test("TASK-0103 M3: touching once the new body's size is known leaves the system as it was", async () => {
  const h = await boot();
  const jupiter = await soloStarJupiter(h);
  const before = fingerprint(h.state.snapshot);
  const j1 = h.state.snapshot.bodies[h.index("Jupiter 1")];
  // Outside Jupiter 1, but closer than the sum of two Jupiter radii.
  const at = [j1.positionM[0] + 1.5 * j1.radiusM, j1.positionM[1], 0];
  const r = await placeBody(h.sim, { template: jupiter, host: 0, massKg: null }, at, [0, 0, 0]);
  assert.equal(r.ok, false);
  assert.match(
    r.message,
    /^Not placed: that point is too close to Jupiter 1\. Pick a spot further away\./,
  );
  assert.equal(r.added, undefined);
  // The same bodies in the same state, up to the rounding of two barycentre re-centrings.
  sameState(fingerprint(h.state.snapshot), before);
  // The log stays replayable and replays to the same system.
  const recipe = h.recipe();
  assert.ok(recipe.ok, recipe.message);
  const h2 = await boot();
  const out = await h2.replayInto(recipe.value);
  assert.ok(out.ok, out.message);
  sameState(fingerprint(h2.state.snapshot), before);
});

test("TASK-0103 M3: a placed body lands where it was placed relative to the others", async () => {
  const h = await boot();
  await soloStarJupiter(h);
  const earth = h.state.templates.find((t) => t.id === 2);
  const [star, j1] = h.state.snapshot.bodies;
  const at = [star.positionM[0] + 0.5 * AU_M, star.positionM[1], 0];
  const v = [star.velocityMS[0], star.velocityMS[1] + 3e4, 0];
  const r = await placeBody(h.sim, { template: earth, host: 0, massKg: null }, at, v);
  assert.ok(r.ok, r.message);
  const [s2, j2, e] = h.state.snapshot.bodies;
  for (const k of [0, 1]) {
    // Relative geometry and velocity as placed (the frame itself re-centres on the barycentre).
    assert.ok(
      Math.abs(e.positionM[k] - s2.positionM[k] - (at[k] - star.positionM[k])) < 1,
      `x${k}`,
    );
    assert.ok(
      Math.abs(j2.positionM[k] - s2.positionM[k] - (j1.positionM[k] - star.positionM[k])) < 1,
    );
    assert.ok(Math.abs(e.velocityMS[k] - s2.velocityMS[k] - (v[k] - star.velocityMS[k])) < 1e-6);
  }
});

test("TASK-0107: under preset 0 a canvas placement lands on the picked point relative to its host", async () => {
  const h = await boot();
  assert.ok((await h.sim.loadPreset(h.state.presets[0])).ok);
  assert.equal(h.state.snapshot.preset, 0);
  const jupiter = h.state.templates.find((t) => t.id === 4);
  const before = h.state.snapshot.bodies;
  const sun = before[0];
  const earthBefore = before[h.index("Earth")];
  const at = [sun.positionM[0] - 3 * AU_M, sun.positionM[1] + 4 * AU_M, 0];
  const v = [sun.velocityMS[0] + 1.04e4, sun.velocityMS[1] + 7.8e3, 0];
  const r = await placeBody(h.sim, { template: jupiter, host: 0, massKg: null }, at, v);
  assert.ok(r.ok, r.message);
  assert.deepEqual(historyOf(h).slice(-2), ["addBody", "setState"]);
  const after = h.state.snapshot.bodies;
  const [s2, j] = [after[0], after[h.index("Jupiter 1")]];
  const e2 = after[h.index("Earth")];
  for (const k of [0, 1, 2]) {
    // Before the fix: off by the barycentre shift of the heliocentric preset (~5e8 m).
    const dx = j.positionM[k] - s2.positionM[k] - (at[k] - sun.positionM[k]);
    assert.ok(Math.abs(dx) < 1, `Jupiter 1 x${k} off by ${dx} m`);
    const dv = j.velocityMS[k] - s2.velocityMS[k] - (v[k] - sun.velocityMS[k]);
    assert.ok(Math.abs(dv) < 1e-6, `Jupiter 1 v${k} off by ${dv} m/s`);
    // The rest of the system keeps its geometry.
    const de = e2.positionM[k] - s2.positionM[k] - (earthBefore.positionM[k] - sun.positionM[k]);
    assert.ok(Math.abs(de) < 1, `Earth x${k} moved by ${de} m`);
  }
  // The saved log replays to the same system.
  const recipe = h.recipe();
  assert.ok(recipe.ok, recipe.message);
  const h2 = await boot();
  const out = await h2.replayInto(recipe.value);
  assert.ok(out.ok, out.message);
  sameState(fingerprint(h2.state.snapshot), fingerprint(h.state.snapshot));
});

test("TASK-0103 M2: binary helpers, S-type warning and circumbinary advice", async () => {
  const h = await boot();
  await binary(h);
  const bodies = h.state.snapshot.bodies;
  assert.deepEqual(flow.binaryStars(bodies), [0, 1]);
  const warn = flow.sTypeWarning(bodies, 1, AU_M);
  assert.match(warn, /about a third/);
  assert.match(warn, /Holman & Wiegert 1999/);
  assert.match(warn, /rule of thumb/i);
  assert.equal(flow.sTypeWarning(bodies, 1, 0.2 * AU_M), null);
  const advice = flow.circumbinaryAdvice(bodies, [0, 1], 2 * AU_M);
  assert.ok(Math.abs(advice.suggestedM - 4 * AU_M) < 1e-6 * AU_M, String(advice.suggestedM));
  assert.match(advice.text, /Holman & Wiegert 1999/);
  assert.match(advice.text, /rule of thumb/i);
  assert.match(advice.warning ?? "", /3 times/);
  assert.equal(flow.circumbinaryAdvice(bodies, [0, 1], 4 * AU_M).warning, null);
  // A single star, or three, is not "both stars".
  assert.equal(flow.binaryStars(bodies.slice(0, 1)), null);
});

test("TASK-0103 M2: a circumbinary planet orbits the barycentre and stays bound; S-type at the separation does not", async () => {
  const h = await boot();
  const earth = await binary(h);
  const r = await flow.placeCircumbinary(
    h.sim,
    { template: earth, stars: [0, 1], massKg: null },
    4 * AU_M,
  );
  assert.ok(r.ok, r.message);
  assert.deepEqual(historyOf(h).slice(-2), ["addBody", "setState"]);
  const [s1, s2, p] = h.state.snapshot.bodies;
  assert.equal(p.name, "Earth 1");
  const M = s1.massKg + s2.massKg;
  const bary = [0, 1, 2].map(
    (k) => (s1.massKg * s1.positionM[k] + s2.massKg * s2.positionM[k]) / M,
  );
  const vb = [0, 1, 2].map(
    (k) => (s1.massKg * s1.velocityMS[k] + s2.massKg * s2.velocityMS[k]) / M,
  );
  const rel = p.positionM.map((x, k) => x - bary[k]);
  const vrel = p.velocityMS.map((v, k) => v - vb[k]);
  const rn = Math.hypot(...rel);
  assert.ok(Math.abs(rn - 4 * AU_M) < 1e-9 * rn, `r = ${rn / AU_M} au`);
  const vc = Math.sqrt((G * (M + p.massKg)) / rn);
  assert.ok(Math.abs(Math.hypot(...vrel) - vc) < 1e-9 * vc, "circular speed about the barycentre");
  assert.ok(Math.abs(rel[0] * vrel[0] + rel[1] * vrel[1]) < 1e-9 * rn * vc, "tangential");
  // Prograde with the binary.
  const lzBinary =
    (s2.positionM[0] - s1.positionM[0]) * (s2.velocityMS[1] - s1.velocityMS[1]) -
    (s2.positionM[1] - s1.positionM[1]) * (s2.velocityMS[0] - s1.velocityMS[0]);
  assert.ok(Math.sign(rel[0] * vrel[1] - rel[1] * vrel[0]) === Math.sign(lzBinary));
  assert.equal(flow.unboundFromEveryStar(h.state.snapshot.bodies, 2), false);
  const days = await runUntil(h, 365.25, 3000, (s) => flow.unboundFromEveryStar(s.bodies, 2));
  assert.ok(days >= 3000, `ran ${days} days`);
  assert.equal(h.state.snapshot.bodies.length, 3);
  assert.equal(flow.unboundFromEveryStar(h.state.snapshot.bodies, 2), false);

  // Earth on a 1 au orbit around Star 1 of a 1 au binary is thrown out for good: unbound from
  // each star and from the pair (found by a scan of the real engine; about 40 days).
  const h2 = await boot();
  await binary(h2);
  assert.ok((await h2.sim.addBody(earth, 0, AU_M, null)).ok);
  assert.equal(flow.unboundFromEveryStar(h2.state.snapshot.bodies, 2), false);
  const out = await runUntil(h2, 365.25, 3000, (s) =>
    s.bodies.length === 3 ? flow.unboundFromEveryStar(s.bodies, 2) : true,
  );
  assert.equal(h2.state.snapshot.bodies.length, 3, "Earth 1 merged instead of escaping");
  assert.ok(flow.unboundFromEveryStar(h2.state.snapshot.bodies, 2), `still bound at ${out} days`);

  // The walkthrough's own case, around Star 2: knocked out of its orbit within about 400 days
  // (the engine's single-host "unbound" flickers), but still bound to the pair after 3000 days,
  // so nothing may claim it left every star.
  const h3 = await boot();
  await binary(h3);
  assert.ok((await h3.sim.addBody(earth, 1, AU_M, null)).ok);
  const ran = await runUntil(h3, 365.25, 3000, (s) =>
    s.bodies.length === 3 ? flow.unboundFromEveryStar(s.bodies, 2) : true,
  );
  assert.equal(h3.state.snapshot.bodies.length, 3);
  assert.ok(ran >= 3000, `ran ${ran} days`);
  assert.equal(flow.unboundFromEveryStar(h3.state.snapshot.bodies, 2), false);
});

test("TASK-0103 M2: the unbound announcement fires once per body per run, never at day 0", () => {
  const star = (name, x, v) => ({
    name,
    kind: "star",
    massKg: 2e30,
    radiusM: 7e8,
    positionM: [x, 0, 0],
    velocityMS: [0, v, 0],
  });
  const planet = (name, x, v) => ({
    name,
    kind: "planet",
    massKg: 6e24,
    radiusM: 6.4e6,
    positionM: [x, 0, 0],
    velocityMS: [0, v, 0],
  });
  const vEsc = Math.sqrt((2 * G * 2e30) / AU_M);
  const bound = [star("Star 1", 0, 0), planet("Earth 1", AU_M, 0.5 * vEsc)];
  const free = [star("Star 1", 0, 0), planet("Earth 1", AU_M, 1.5 * vEsc)];
  assert.equal(flow.unboundFromEveryStar(bound, 1), false);
  assert.equal(flow.unboundFromEveryStar(free, 1), true);
  assert.equal(flow.unboundFromEveryStar(free, 0), false, "stars are never reported");
  // Day 0: a baseline, no text (a body placed on an escape path was already previewed).
  let a = flow.unboundAnnouncement(null, free, 0);
  assert.equal(a.text, null);
  a = flow.unboundAnnouncement(a.known, free, 10);
  assert.equal(a.text, null);
  // Bound at day 0, unbound later: one announcement, then silence.
  a = flow.unboundAnnouncement(null, bound, 0);
  a = flow.unboundAnnouncement(a.known, bound, 5);
  assert.equal(a.text, null);
  a = flow.unboundAnnouncement(a.known, free, 600);
  assert.equal(
    a.text,
    "Earth 1 is no longer bound to any star: it is moving faster than escape speed.",
  );
  a = flow.unboundAnnouncement(a.known, bound, 601);
  a = flow.unboundAnnouncement(a.known, free, 602);
  assert.equal(a.text, null, "announced once per run");
  // A restart (day 0 again) re-arms it.
  a = flow.unboundAnnouncement(a.known, bound, 0);
  a = flow.unboundAnnouncement(a.known, free, 3);
  assert.match(a.text ?? "", /^Earth 1 is no longer bound/);
});

// ---------- TASK-0108 (WALKTHROUGH-0100 M8): saving a run that contains a collision ----------

/** Builds two stars that fall together in Empty space, plus an Earth, in `h`. */
async function buildCollision(h) {
  const star = h.state.starKinds[0];
  const earth = h.state.templates.find((t) => t.id === 2);
  assert.ok((await h.sim.loadPreset(preset(h, "Empty space"))).ok);
  assert.ok((await h.sim.addStar(star, [0, 0, 0], [0, 0, 0])).ok);
  assert.ok((await h.sim.addStar(star, [3e9, 0, 0], [0, 0, 0])).ok);
  assert.ok((await h.sim.addBody(earth, 0, 1.5e11, null)).ok);
}

/** Plays until the first merge (or 400 ticks), then pauses. */
async function playToMerge(h) {
  h.sim.play();
  await h.flush();
  for (let i = 0; i < 400 && h.state.merges.list.length === 0; i++) await h.tick(10);
  // What the merge event announced, before Pause replaces it.
  h.said = h.state.announcement.text;
  h.sim.pause();
  await h.flush();
  assert.ok(h.state.merges.list.length > 0, "the two stars did not merge");
  return h.state.merges.list[0];
}

test("TASK-0108 engine: a collision with no later edit saves; replays merge at the same step end", async () => {
  const h = await boot();
  await buildCollision(h);
  const first = await playToMerge(h);
  // Saveable: no edit after the merge. The recipe records the merge it expects.
  assert.equal(h.state.recipe.merged, true, "undo stays off after a merge");
  assert.equal(h.state.recipe.editedAfterMerge, false);
  const expected = savedMerge(h.state.recipe);
  assert.deepEqual(expected, {
    absorbed: first.absorbed,
    survivor: first.survivor,
    timeS: first.timeS,
  });
  const built = recipeFromHistory(
    {
      name: "Collision",
      createdAt: "2026-12-22T00:00:00.000Z",
      appVersion: "t",
      preset: h.state.recipe.preset,
      expectedMerge: expected,
    },
    h.state.recipe.history,
  );
  assert.ok(built.ok, built.message);
  const saved = parseScenario(JSON.parse(JSON.stringify(built.value)));
  assert.ok(saved.ok, saved.message);
  // Determinism: two fresh replays of the saved recipe merge at the identical step-end time.
  const times = [];
  for (let run = 0; run < 2; run++) {
    const r = await boot();
    const out = await r.replayInto(saved.value);
    assert.ok(out.ok, out.message);
    r.dispatch({
      type: "expectMerge",
      rev: r.state.recipe.rev,
      expected: saved.value.expectedMerge,
    });
    assert.equal(r.state.recipe.check, "pending");
    assert.match(mergeCheckText(r.state.recipe), /recorded a collision/);
    const again = await playToMerge(r);
    times.push(again.timeS);
    assert.deepEqual([again.absorbed, again.survivor], [first.absorbed, first.survivor]);
    assert.equal(r.state.recipe.check, "matched", mergeCheckText(r.state.recipe));
    assert.match(mergeCheckText(r.state.recipe), /happened again/);
    assert.match(r.said, /merged into it\. The recorded collision happened again/, "announced");
  }
  assert.equal(times[0], first.timeS);
  assert.equal(times[1], first.timeS);
  // An edit after the merge rebuilds from the merged configuration: no longer saveable.
  const earth = h.state.templates.find((t) => t.id === 2);
  assert.ok((await h.sim.addBody(earth, 0, 3e11, null)).ok);
  assert.equal(h.state.recipe.editedAfterMerge, true);
  assert.equal(savedMerge(h.state.recipe), null);
  assert.ok((await h.sim.reset()).ok);
  assert.deepEqual([h.state.recipe.merged, h.state.recipe.editedAfterMerge], [false, false]);
});

test("TASK-0108 engine: a recorded collision that does not happen is reported, never silent", async () => {
  const h = await boot();
  await buildCollision(h);
  const first = await playToMerge(h);
  const r = await boot();
  const built = recipeFromHistory(
    { name: "Early", createdAt: "2026-12-22T00:00:00.000Z", appVersion: "t", preset: 2 },
    h.state.recipe.history,
  );
  assert.ok((await r.replayInto(built.value)).ok);
  // Recorded one step before the real merge: the run passes that time without it.
  const early = { ...savedMerge(h.state.recipe), timeS: first.timeS - 3600 };
  r.dispatch({ type: "expectMerge", rev: r.state.recipe.rev, expected: early });
  // A stale revision (the run changed since the load) is ignored.
  r.dispatch({ type: "expectMerge", rev: r.state.recipe.rev - 1, expected: first });
  await playToMerge(r);
  assert.equal(r.state.recipe.check, "differs");
  assert.match(mergeCheckText(r.state.recipe), /^Not as recorded/);
  // The recorded merge (not yet contradicted) is what a re-save keeps; the actual one wins after.
  assert.equal(savedMerge(r.state.recipe).timeS, first.timeS);
});

test("TASK-0108 reducer: pending, missing, late and different collisions", () => {
  const snap = (elapsedS) => ({
    type: "event",
    event: {
      type: "snapshot",
      snapshot: { preset: 2, bodies: [], elapsedS },
      running: true,
      rate: 5,
    },
  });
  const expected = { absorbed: "Star 2", survivor: "Star 1", timeS: 86_400 };
  let s = reducer(initialState, snap(0));
  s = reducer(s, { type: "expectMerge", rev: s.recipe.rev, expected });
  assert.equal(s.recipe.check, "pending");
  assert.deepEqual(savedMerge(s.recipe), expected, "a re-save before playing keeps the record");
  s = reducer(s, snap(43_200));
  assert.equal(s.recipe.check, "pending");
  s = reducer(s, snap(86_400));
  assert.equal(s.recipe.check, "missing");
  assert.match(s.announcement.text, /^Not as recorded.*no collision/);
  assert.match(mergeCheckText(s.recipe), /Star 2 hitting Star 1 by day 1\.0/);
  assert.equal(savedMerge(s.recipe), null, "a contradicted record is not saved again");
  const late = { survivor: "Star 1", absorbed: "Star 2", timeS: 90_000 };
  s = reducer(s, { type: "event", event: { type: "merged", merges: [late] } });
  assert.equal(s.recipe.check, "differs");
  assert.match(s.announcement.text, /Not as recorded/);
  assert.deepEqual(savedMerge(s.recipe), { absorbed: "Star 2", survivor: "Star 1", timeS: 90_000 });
  // A different pair at the recorded time also differs.
  let t = reducer(reducer(initialState, snap(0)), { type: "expectMerge", rev: 0, expected });
  t = reducer(t, {
    type: "event",
    event: { type: "merged", merges: [{ survivor: "Star 2", absorbed: "Star 1", timeS: 86_400 }] },
  });
  assert.equal(t.recipe.check, "differs");
  // No expectation: a merge is recorded but nothing is checked.
  const u = reducer(initialState, { type: "event", event: { type: "merged", merges: [late] } });
  assert.deepEqual([u.recipe.check, mergeCheckText(u.recipe)], [null, null]);
});
