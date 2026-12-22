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
const { reducer, initialState, MERGED_REASON } = await import("../../apps/web/src/ui/useSim.ts");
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
