// TASK-0060 graph data in Node, no browser: ring buffer, sampling cap, ticks, CSV.
// Run: node tests/e2e/graphs-unit.mjs
import "./ts-hooks.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";

const g = await import("../../apps/web/src/ui/graphData.ts");
const { GraphRing, niceTicks, logTicks, tickDecimals, extent, dueForSample, toCsv, CSV_HEADER } = g;

const AU = 1.495978707e11;
const DAY = 86_400;
const body = (name, x, host, a, e) => ({
  name,
  positionM: [x, 0, 0],
  derived: { host, semiMajorAxisM: a, eccentricity: e },
});
const snap = (day, extra = {}) => ({
  elapsedS: day * DAY,
  energyDrift: -1e-10 * day,
  stepS: 3600,
  bodies: [body("Sun", 0, null, null, null), body("Earth", AU * (1 + day / 1000), 0, AU, 0.0167)],
  ...extra,
});

test("ring keeps samples oldest first and wraps at capacity", () => {
  const r = new GraphRing(5);
  for (let d = 0; d < 8; d++) assert.equal(r.push(snap(d)), true);
  assert.equal(r.length, 5);
  const days = Array.from({ length: 5 }, (_, i) => r.sample(i, "Earth").day);
  assert.deepEqual(days, [3, 4, 5, 6, 7]);
  const s = r.sample(4, "Earth");
  assert.equal(s.a, 1);
  assert.equal(s.e, 0.0167);
  assert.ok(Math.abs(s.r - 1.007) < 1e-12, `r ${s.r}`);
  assert.ok(Math.abs(s.drift - 7e-10) < 1e-24, "drift is |ΔE/E₀|");
  // The dominant body has no host: no elements and no distance.
  const sun = r.sample(4, "Sun");
  assert.ok(Number.isNaN(sun.a) && Number.isNaN(sun.e) && Number.isNaN(sun.r));
  assert.equal(r.nearest(5.4), 2);
  assert.equal(r.nearest(-100), 0);
});

test("default capacity is 2000 and arrays are preallocated", () => {
  const r = new GraphRing();
  assert.equal(r.capacity, 2000);
  assert.ok(r.day instanceof Float64Array && r.day.length === 2000);
  r.push(snap(0));
  const cols = r.body("Earth");
  for (let d = 1; d < 2500; d++) r.push(snap(d));
  assert.equal(r.length, 2000);
  assert.equal(r.body("Earth"), cols, "no column reallocation while pushing");
  assert.equal(r.sample(0, "Earth").day, 500);
});

test("a paused clock adds nothing; clear empties everything", () => {
  const r = new GraphRing(10);
  assert.equal(r.push(snap(1)), true);
  assert.equal(r.push(snap(1)), false);
  r.note({ day: 1, kind: "merge", text: "Sun absorbed Earth" });
  r.clear();
  assert.equal(r.length, 0);
  assert.equal(r.notes.length, 0);
  assert.equal(r.body("Earth"), undefined);
  assert.equal(r.push(snap(1)), true, "the same time is recorded again after a clear");
});

test("a body that disappears (merge) reads NaN from then on; unbound a is NaN", () => {
  const r = new GraphRing(10);
  r.push(snap(0));
  r.push({ ...snap(1), bodies: [body("Sun", 0, null, null, null)] });
  assert.ok(Number.isNaN(r.sample(1, "Earth").a));
  assert.equal(r.sample(0, "Earth").a, 1);
  r.push({
    ...snap(2),
    bodies: [body("Sun", 0, null, null, null), body("Rogue", AU, 0, null, 1.2)],
  });
  assert.ok(Number.isNaN(r.sample(2, "Rogue").a));
  assert.ok(Number.isNaN(r.sample(0, "Rogue").e), "a body first seen later has NaN history");
});

test("step-size changes become notes", () => {
  const r = new GraphRing(10);
  r.push(snap(0));
  r.push(snap(1, { stepS: 2 * DAY }));
  r.push(snap(2, { stepS: 2 * DAY }));
  assert.equal(r.notes.length, 1);
  assert.equal(r.notes[0].kind, "step");
  assert.equal(r.notes[0].day, 1);
  assert.match(r.notes[0].text, /2 days/);
});

test("sampling is capped at 4 Hz of wall time", () => {
  assert.equal(dueForSample(1000, Number.NEGATIVE_INFINITY), true);
  assert.equal(dueForSample(1249, 1000), false);
  assert.equal(dueForSample(1250, 1000), true);
});

test("nice ticks use 1-2-5 steps and cover the data", () => {
  let t = niceTicks(0, 10, 4);
  assert.equal(t.step, 5); // 10 / 4 = 2.5 rounds up to 5
  assert.deepEqual(t.values, [0, 5, 10]);
  t = niceTicks(0.983, 1.017, 3);
  assert.equal(t.step, 0.02);
  assert.deepEqual(t.values, [0.98, 1, 1.02]);
  assert.ok(t.min <= 0.983 && t.max >= 1.017);
  t = niceTicks(-3.2, 7.9, 5);
  assert.equal(t.step, 5);
  assert.deepEqual(t.values, [-5, 0, 5, 10]);
  t = niceTicks(0.1, 0.3, 2);
  assert.deepEqual(t.values, [0.1, 0.2, 0.3], "no 0.30000000000000004");
  // A constant series still gets a span.
  t = niceTicks(0.0167, 0.0167, 3);
  assert.ok(t.max > t.min && t.min <= 0.0167 && t.max >= 0.0167);
  t = niceTicks(0, 0, 3);
  assert.ok(t.max > t.min);
  assert.deepEqual(niceTicks(Number.NaN, 1).values, [0, 1]);
  assert.equal(tickDecimals(0.02), 2);
  assert.equal(tickDecimals(5), 0);
  assert.equal(tickDecimals(0.5), 1);
});

test("log ticks span whole decades and thin when wide", () => {
  let t = logTicks(3e-12, 4e-9);
  assert.deepEqual(t.exps, [-12, -11, -10, -9, -8], "4e-9 needs the 1e-8 decade");
  t = logTicks(1e-10, 1e-10);
  assert.ok(t.maxExp > t.minExp, "a single value still spans a decade");
  t = logTicks(1e-16, 1e-2, 6);
  assert.ok(t.exps.length <= 6, `${t.exps}`);
  assert.ok(t.minExp <= -16 && t.maxExp >= -2);
  const gap = t.exps[1] - t.exps[0];
  assert.ok(
    t.exps.every((x, i) => i === 0 || x - t.exps[i - 1] === gap),
    "evenly spaced",
  );
  assert.deepEqual(logTicks(0, 0).exps.at(-1), 0, "no positive data falls back to ≤ 10⁰");
});

test("extent skips NaN and, for log axes, non-positive values", () => {
  const v = [Number.NaN, 0, 2, -1, 5];
  assert.deepEqual(
    extent(v.length, (i) => v[i]),
    [-1, 5],
  );
  assert.deepEqual(
    extent(v.length, (i) => v[i], true),
    [2, 5],
  );
  assert.equal(
    extent(1, () => Number.NaN),
    null,
  );
});

test("CSV has a header, one row per sample, empty cells for no value, and events", () => {
  const r = new GraphRing(10);
  r.push(snap(0));
  r.push(snap(1, { stepS: 2 * DAY }));
  r.note({ day: 1, kind: "merge", text: 'Sun absorbed "Comet", fast' });
  const lines = toCsv(r, "Earth").trimEnd().split("\n");
  assert.equal(lines[0], CSV_HEADER);
  assert.equal(lines.length, 3);
  assert.equal(lines[1], "0,1,0.0167,1,0,");
  assert.match(
    lines[2],
    /^1,1,0\.0167,1\.001,1e-10,"Step size changed to 2 days; Sun absorbed ""Comet"", fast"$/,
  );
  const sun = toCsv(r, "Sun").split("\n")[1];
  assert.equal(sun, "0,,,,0,");
});
