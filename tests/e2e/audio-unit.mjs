// Sonification mapping check in Node, no browser. Run: node tests/e2e/audio-unit.mjs
import "./ts-hooks.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";

const m = await import("../../apps/web/src/audio/mapping.ts");
const { G, DAY_S, keplerPeriodS, periodToHz, voiceAmplitude, unwrapDelta, createOrbitTracker } = m;

const AU = 1.495978707e11;
const SUN = 1.98847e30;
const EARTH = 5.972e24;
const MU = G * (SUN + EARTH);

const circularV = (r, mass = EARTH) => Math.sqrt((G * (SUN + mass)) / r);
const near = (a, b, rel) => assert.ok(Math.abs(a - b) <= rel * Math.abs(b), `${a} vs ${b}`);

test("Kepler period of a circular 1 AU orbit is a sidereal year", () => {
  const t = keplerPeriodS(AU, 0, 0, 0, circularV(AU), 0, MU);
  near(t / DAY_S, 365.25, 2e-3);
});

test("unbound, degenerate and non-finite states give NaN", () => {
  const vEsc = Math.sqrt((2 * MU) / AU);
  assert.ok(Number.isNaN(keplerPeriodS(AU, 0, 0, 0, vEsc * 1.01, 0, MU)));
  assert.ok(Number.isNaN(keplerPeriodS(0, 0, 0, 0, 1, 0, MU)));
  assert.ok(Number.isNaN(keplerPeriodS(AU, 0, 0, Number.NaN, 0, 0, MU)));
  assert.ok(Number.isNaN(periodToHz(Number.NaN)));
  assert.equal(voiceAmplitude(Number.NaN, 3), 0);
});

test("pitch preserves period ratios: 2:1 is an octave, 3:2 a fifth", () => {
  const year = 365.25 * DAY_S;
  near(periodToHz(year), 272.1, 1e-3);
  near(periodToHz(year / 2) / periodToHz(year), 2, 1e-12);
  near(periodToHz(year) / periodToHz(1.5 * year), 1.5, 1e-12);
  // Mercury and Mars stay inside the audible band
  assert.ok(m.audible(periodToHz(87.97 * DAY_S)) && m.audible(periodToHz(686.98 * DAY_S)));
});

test("loudness is clamped and shared across voices", () => {
  for (const n of [1, 2, 4, 8, 12]) {
    let sum = 0;
    for (let k = 0; k < n; k++) sum += voiceAmplitude(100 + 300 * k, n);
    assert.ok(sum <= m.TONE_HEADROOM * 1.25 + 1e-12, `n=${n} sum=${sum}`);
    assert.ok(voiceAmplitude(272, n) <= m.VOICE_MAX * 1.25);
  }
  assert.equal(voiceAmplitude(10, 1), 0);
  assert.equal(voiceAmplitude(5000, 1), 0);
});

test("unwrapDelta counts whole turns from the expected advance", () => {
  near(unwrapDelta(0.1, 0.1), 0.1, 1e-12);
  near(unwrapDelta(0.1, 2 * Math.PI + 0.1), 2 * Math.PI + 0.1, 1e-12);
  near(unwrapDelta(-0.1, -0.1), -0.1, 1e-12);
});

/** Snapshot with the Sun at the origin and planets on circular orbits in an inclined plane. */
function snapshotAt(elapsedS, planets, incl = 0.3) {
  const ci = Math.cos(incl);
  const si = Math.sin(incl);
  const bodies = [
    {
      name: "Sun",
      massKg: SUN,
      radiusM: 7e8,
      positionM: [0, 0, 0],
      velocityMS: [0, 0, 0],
      orbitM: 0,
      catalogMassKg: SUN,
      generated: false,
    },
  ];
  for (const [r, sign] of planets) {
    const v = circularV(r);
    const w = (sign * v) / r;
    const a = w * elapsedS;
    const x = r * Math.cos(a);
    const y = r * Math.sin(a);
    const vx = -r * w * Math.sin(a);
    const vy = r * w * Math.cos(a);
    bodies.push({
      name: `P${r}`,
      massKg: EARTH,
      radiusM: 6e6,
      positionM: [x, y * ci, y * si],
      velocityMS: [vx, vy * ci, vy * si],
      orbitM: r,
      catalogMassKg: EARTH,
      generated: false,
    });
  }
  return { bodies, elapsedS, energyDrift: 0, momentumDrift: 0, angularDrift: 0 };
}

test("tracker pulses once per simulated orbit, prograde and retrograde, dense and sparse", () => {
  const rInner = AU * 0.5 ** (2 / 3); // period ratio 2:1 with 1 AU
  const year = keplerPeriodS(AU, 0, 0, 0, circularV(AU), 0, MU);
  for (const stepDays of [0.5, 40, 250]) {
    const tr = createOrbitTracker();
    const planets = [
      [AU, 1],
      [rInner, 1],
      [AU, -1],
    ];
    let pulses = [0, 0, 0, 0];
    const end = 10.2 * year;
    for (let t = 0; ; t = Math.min(end, t + stepDays * DAY_S)) {
      const n = tr.update(snapshotAt(t, planets));
      assert.equal(n, 4);
      pulses = pulses.map((p, k) => p + tr.pulse[k]);
      if (t === end) break;
    }
    assert.equal(tr.central, 0);
    assert.ok(Number.isNaN(tr.hz[0]));
    assert.equal(tr.orbits[1], 10, `step ${stepDays} d outer`);
    assert.equal(tr.orbits[2], 20, `step ${stepDays} d inner`);
    assert.equal(tr.orbits[3], 10, `step ${stepDays} d retrograde`);
    if (stepDays < 100) assert.deepEqual(pulses, [0, 10, 20, 10]);
    near(tr.hz[2] / tr.hz[1], 2, 1e-9);
  }
});

test("tracker restarts on body-count change or time going backwards", () => {
  const tr = createOrbitTracker();
  tr.update(snapshotAt(0, [[AU, 1]]));
  tr.update(snapshotAt(100 * DAY_S, [[AU, 1]]));
  assert.equal(tr.restarted, false);
  assert.ok(tr.sweptRad[1] > 1);
  tr.update(snapshotAt(0, [[AU, 1]]));
  assert.equal(tr.restarted, true);
  assert.equal(tr.sweptRad[1], 0);
  tr.update(
    snapshotAt(DAY_S, [
      [AU, 1],
      [2 * AU, 1],
    ]),
  );
  assert.equal(tr.restarted, true);
});

test("tracker update does not grow the heap noticeably (no per-call allocation by design)", () => {
  const tr = createOrbitTracker();
  const snaps = Array.from({ length: 64 }, (_, i) =>
    snapshotAt(i * DAY_S, [
      [AU, 1],
      [0.7 * AU, 1],
      [1.5 * AU, 1],
    ]),
  );
  for (let i = 0; i < 2000; i++) tr.update(snaps[i % 64]);
  globalThis.gc?.();
  const before = process.memoryUsage().heapUsed;
  for (let i = 0; i < 200_000; i++) tr.update(snaps[i % 64]);
  globalThis.gc?.();
  const grown = process.memoryUsage().heapUsed - before;
  assert.ok(grown < 4e6, `heap grew ${grown} bytes`);
});

// ---------- Cockpit ambient layer (TASK-0049) ----------
const c = await import("../../apps/web/src/audio/cockpit.ts");
const { createSonifier } = await import("../../apps/web/src/audio/sonifier.ts");

/** An AudioParam stand-in that keeps only the latest scheduled target (no per-call allocation). */
class FakeParam {
  constructor(value = 0) {
    this.value = value;
    this.target = value;
    this.calls = 0;
  }
  setTargetAtTime(v) {
    if (!Number.isFinite(v)) throw new Error(`non-finite target ${v}`); // message only on failure
    this.target = v;
    this.calls++;
  }
  setValueAtTime(v) {
    this.value = v;
    this.target = v;
    this.calls++;
  }
}

class FakeNode {
  constructor(ctx, kind) {
    this.kind = kind;
    this.outputs = new Set();
    this.disconnected = false;
    ctx.nodes.push(this);
  }
  connect(dest) {
    assert.ok(!this.disconnected, `${this.kind} connected after disconnect`);
    this.outputs.add(dest);
  }
  disconnect() {
    this.outputs.clear();
    this.disconnected = true;
  }
}

class FakeSource extends FakeNode {
  constructor(ctx, kind) {
    super(ctx, kind);
    this.started = false;
    this.stopped = false;
  }
  start() {
    this.started = true;
  }
  stop() {
    if (!this.started || this.stopped) throw new Error("InvalidStateError");
    this.stopped = true;
  }
}

/** Just enough of AudioContext for the sonifier and cockpit graphs. */
class FakeAudioContext {
  constructor() {
    this.nodes = [];
    this.currentTime = 0;
    this.sampleRate = 8000;
    this.state = "running";
    this.destination = new FakeNode(this, "destination");
  }
  createGain() {
    const n = new FakeNode(this, "gain");
    n.gain = new FakeParam(1);
    return n;
  }
  createOscillator() {
    const n = new FakeSource(this, "oscillator");
    n.frequency = new FakeParam(440);
    return n;
  }
  createBufferSource() {
    const n = new FakeSource(this, "buffer-source");
    n.buffer = null;
    n.loop = false;
    return n;
  }
  createBiquadFilter() {
    const n = new FakeNode(this, "biquad");
    n.frequency = new FakeParam(350);
    n.Q = new FakeParam(1);
    return n;
  }
  createDynamicsCompressor() {
    const n = new FakeNode(this, "compressor");
    for (const p of ["threshold", "knee", "ratio", "attack", "release"]) n[p] = new FakeParam();
    return n;
  }
  createBuffer(channels, length) {
    const data = Array.from({ length: channels }, () => new Float32Array(length));
    return { length, getChannelData: (i) => data[i] };
  }
  async resume() {
    this.state = "running";
  }
  async close() {
    this.state = "closed";
  }
}
globalThis.AudioContext = FakeAudioContext; // so the sonifier treats it as realtime and closes it

test("cockpit rumble depth: silent at pause, monotonic, bounded, logarithmic", () => {
  for (const r of [0, -1, -0, Number.NaN, Number.NEGATIVE_INFINITY]) {
    assert.equal(c.rumbleDepth(r), 0, `rate ${r}`);
    assert.equal(c.cockpitLevel(r), 0, `level at rate ${r}`);
  }
  let prev = 0;
  for (let e = -4; e <= 12; e += 0.05) {
    const r = 10 ** e;
    const d = c.rumbleDepth(r);
    assert.ok(d >= c.RUMBLE_FLOOR && d <= 1, `depth ${d} at ${r}`);
    assert.ok(d >= prev, `not monotonic at ${r}`);
    if (r > c.RUMBLE_RATE_LO * 1.01 && r < c.RUMBLE_RATE_HI / 1.01) assert.ok(d > prev);
    prev = d;
    assert.equal(c.cockpitLevel(r), c.LAYER_LEVEL);
  }
  assert.equal(c.rumbleDepth(c.RUMBLE_RATE_LO), c.RUMBLE_FLOOR);
  near(c.rumbleDepth(c.RUMBLE_RATE_HI), 1, 1e-12);
  assert.equal(c.rumbleDepth(Number.POSITIVE_INFINITY), 1);
  // Logarithmic: equal rate ratios give equal depth steps.
  const step = (a, b) => c.rumbleDepth(b) - c.rumbleDepth(a);
  near(step(10, 100), step(1000, 10_000), 1e-12);
  // The UI rates (1, 5, 20, 60 d/s) are all distinct and audible.
  const ui = [1, 5, 20, 60].map(c.rumbleDepth);
  assert.ok(ui.every((d, i) => i === 0 || d > ui[i - 1]));
  assert.ok(c.HUM_PARTIAL_HZ >= 40 && c.HUM_PARTIAL_HZ <= 60);
});

test("cockpit layer: starts silent, follows the rate, fades at pause, dispose stops everything", () => {
  const ctx = new FakeAudioContext();
  const out = new FakeNode(ctx, "ambient-bus");
  const layer = c.createCockpitLayer(ctx, out);
  const own = ctx.nodes.filter((n) => n !== out && n !== ctx.destination);
  const master = own.find((n) => n.outputs.has(out));
  assert.equal(master.gain.value, 0, "layer starts silent");
  const sources = own.filter((n) => n instanceof FakeSource);
  assert.equal(sources.length, 3);
  assert.ok(sources.every((s) => s.started));
  assert.ok(
    own.every((n) => n.outputs.size > 0 || n.kind === "gain"),
    "dangling node",
  );
  // Only the swell LFO drives an AudioParam; the rumble gain is its param target.
  const rumble = own.find((n) => n.kind === "gain" && [...own].some((m) => m.outputs.has(n.gain)));
  assert.ok(rumble, "no rumble gain modulated by the swell");

  layer.setRate(1);
  assert.equal(master.gain.target, c.LAYER_LEVEL);
  const lowRumble = rumble.gain.target;
  layer.setRate(60);
  assert.ok(rumble.gain.target > lowRumble, "rumble did not deepen with rate");
  const calls = rumble.gain.calls;
  layer.setRate(60);
  assert.equal(rumble.gain.calls, calls, "re-ramped on an unchanged rate");
  layer.setRate(c.RUMBLE_RATE_HI * 100);
  near(rumble.gain.target * 1.5, c.RUMBLE_MAX, 1e-12); // base + swing peaks at RUMBLE_MAX
  layer.setRate(0);
  assert.equal(master.gain.target, 0, "pause did not silence the layer");

  layer.dispose();
  assert.ok(
    sources.every((s) => s.stopped),
    "a source kept running",
  );
  assert.ok(
    own.every((n) => n.disconnected),
    "a node stayed connected",
  );
  layer.dispose(); // idempotent
  layer.setRate(20); // ignored after dispose
});

test("cockpit layer setRate does not grow the heap noticeably", () => {
  const ctx = new FakeAudioContext();
  const layer = c.createCockpitLayer(ctx, new FakeNode(ctx, "out"));
  const rates = [0, 1, 5, 20, 60, 3.65e5];
  for (let i = 0; i < 2000; i++) layer.setRate(rates[i % rates.length]);
  globalThis.gc?.();
  const before = process.memoryUsage().heapUsed;
  for (let i = 0; i < 200_000; i++) layer.setRate(rates[i % rates.length]);
  globalThis.gc?.();
  const grown = process.memoryUsage().heapUsed - before;
  assert.ok(grown < 4e6, `heap grew ${grown} bytes`);
});

test("sonifier: cockpit off by default, built on unmute, routed to the ambient bus, disposed", async () => {
  let ctx = null;
  const s = createSonifier({
    createContext: () => {
      ctx = new FakeAudioContext();
      return ctx;
    },
  });
  assert.equal(s.bus("ambient").muted, true);
  await s.setEnabled(true);
  const count = (kind) => ctx.nodes.filter((n) => n.kind === kind).length;
  assert.equal(count("buffer-source"), 0, "cockpit built while muted");
  const snap = snapshotAt(0, [[AU, 1]]);
  s.update(snap, 20);
  s.setMuted("ambient", false);
  assert.equal(count("buffer-source"), 1, "cockpit not built on unmute");
  s.setMuted("ambient", true);
  s.setMuted("ambient", false);
  assert.equal(count("buffer-source"), 1, "cockpit built twice");
  // The layer's own gain feeds the ambient bus, which feeds the master.
  const ambientBus = ctx.nodes.find(
    (n) =>
      n.kind === "gain" &&
      [...n.outputs].some(
        (o) => o.kind === "gain" && o.outputs.size > 0 && [...o.outputs][0].kind === "compressor",
      ),
  );
  assert.ok(ambientBus);
  s.setVolume("ambient", 0.3);
  s.update(snap, 20);
  s.update(snap, 0);
  await s.dispose();
  assert.equal(ctx.state, "closed");
  for (const n of ctx.nodes) {
    if (n.kind === "destination") continue;
    assert.ok(n.disconnected, `${n.kind} left connected`);
    if (n instanceof FakeSource) assert.ok(n.stopped, `${n.kind} left running`);
  }
  await assert.rejects(s.setEnabled(true));
});
