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
