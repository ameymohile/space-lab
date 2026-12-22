// Two-body placement preview math in Node, no browser. Run: node tests/e2e/conic-unit.mjs
import "./ts-hooks.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";

const { conicOf, conicPoints, circularVelocity } = await import(
  "../../apps/web/src/scene/conic.ts"
);
const { toPlane, toScreen, solve, offsetFromDrag, dragScale, SNAP } = await import(
  "../../apps/web/src/scene/placement.ts"
);

const AU = 1.495978707e11;
const MU = 1.32712440018e20 + 3.986004418e14; // G (M_sun + M_earth), m^3/s^2
const near = (a, b, rel) => assert.ok(Math.abs(a - b) <= rel * Math.abs(b), `${a} vs ${b}`);
const r = [AU, 0, 0];
const vc = Math.sqrt(MU / AU);

test("circular velocity gives e = 0, a circle of radius r", () => {
  const c = circularVelocity(r, MU);
  near(c.speed, vc, 1e-15);
  near(c.along[1], 1, 1e-15); // prograde: counter-clockwise from +z
  const k = conicOf(r, c.velocity, MU);
  assert.equal(k.kind, "circle");
  assert.ok(k.e < 1e-12, `e = ${k.e}`);
  near(k.periapsisM, AU, 1e-12);
  near(k.apoapsisM, AU, 1e-12);
  near(circularVelocity(r, MU, -1).velocity[1], -vc, 1e-15);
  // Off-axis and out-of-plane positions are still exactly circular.
  const r2 = [0.6 * AU, -0.7 * AU, 0.01 * AU];
  assert.ok(conicOf(r2, circularVelocity(r2, MU).velocity, MU).e < 1e-12);
});

test("v = sqrt(2) v_c gives a parabola that escapes", () => {
  const k = conicOf(r, [0, Math.SQRT2 * vc, 0], MU);
  assert.equal(k.kind, "parabola");
  assert.equal(k.bound, false);
  assert.equal(k.apoapsisM, Infinity);
  near(k.periapsisM, AU, 1e-12);
  assert.equal(conicOf(r, [0, 1.5 * vc, 0], MU).kind, "hyperbola");
});

test("ellipse apoapsis and periapsis match vis-viva", () => {
  for (const f of [1.1, 1.3]) {
    // Tangential launch faster than circular: the launch point is periapsis.
    const v = f * vc;
    const a = 1 / (2 / AU - (v * v) / MU);
    const k = conicOf(r, [0, v, 0], MU);
    assert.equal(k.kind, "ellipse");
    near(k.a, a, 1e-12);
    near(k.periapsisM, AU, 1e-12);
    near(k.apoapsisM, 2 * a - AU, 1e-12);
    // Speed at apoapsis from vis-viva equals h / r_a (angular momentum conservation).
    near(Math.sqrt(MU * (2 / k.apoapsisM - 1 / a)), (AU * v) / k.apoapsisM, 1e-12);
  }
  // Slower than circular: the launch point is apoapsis.
  const v = 0.8 * vc;
  const a = 1 / (2 / AU - (v * v) / MU);
  const k = conicOf(r, [0, v, 0], MU);
  near(k.apoapsisM, AU, 1e-12);
  near(k.periapsisM, 2 * a - AU, 1e-12);
});

test("sampled conic points lie on the orbit and respect the reach", () => {
  const k = conicOf(r, [0.2 * vc, 1.05 * vc, 0], MU);
  const pts = conicPoints(k, 10 * AU, 64);
  assert.equal(pts.length, 65 * 3);
  // Energy check: every point has r between periapsis and apoapsis.
  for (let i = 0; i < pts.length; i += 3) {
    const d = Math.hypot(pts[i], pts[i + 1], pts[i + 2]);
    assert.ok(d >= k.periapsisM * (1 - 1e-12) && d <= k.apoapsisM * (1 + 1e-12));
  }
  const h = conicOf(r, [0, 2 * vc, 0], MU);
  const branch = conicPoints(h, 5 * AU, 32);
  for (let i = 0; i < branch.length; i += 3)
    assert.ok(Math.hypot(branch[i], branch[i + 1]) <= 5 * AU * (1 + 1e-9));
  assert.equal(conicPoints(h, 0.5 * AU).length, 0);
});

test("degenerate states give null", () => {
  assert.equal(conicOf(r, [vc, 0, 0], MU), null); // radial
  assert.equal(conicOf([0, 0, 0], [0, vc, 0], MU), null);
  assert.equal(conicOf(r, [0, Number.NaN, 0], MU), null);
  assert.equal(conicOf(r, [0, vc, 0], 0), null);
  assert.equal(circularVelocity([0, 0, AU], MU), null);
});

test("toPlane inverts toScreen on z = 0 with tilt, zoom and a follow centre", () => {
  for (const angle of [0, (50 * Math.PI) / 180, (70 * Math.PI) / 180]) {
    const f = {
      width: 900,
      height: 600,
      px: 731,
      extent: 30 * AU,
      angle,
      centre: [3e8, -2e8, 4e9],
    };
    const p = [1.234 * AU, -0.5 * AU, 0];
    const [sx, sy] = toScreen(f, ...p);
    const q = toPlane(f, sx, sy);
    near(q[0], p[0], 1e-12);
    near(q[1], p[1], 1e-12);
    assert.equal(q[2], 0);
  }
});

test("placement solve: plain cursor is circular plus host velocity; snap within 5 %", () => {
  const host = {
    name: "Sun",
    massKg: 1.989e30,
    radiusM: 6.957e8,
    positionM: [1e8, 2e8, 0],
    velocityMS: [10, -5, 0],
    orbitM: 0,
    catalogMassKg: null,
    generated: false,
  };
  const placement = { label: "Test", host: 0, muM3S2: MU, onPlace() {}, onCancel() {} };
  const at = [1e8 + AU, 2e8, 0];
  const s = solve([host], placement, { at, along: 0, out: 0 });
  assert.equal(s.snapped, true);
  near(s.velocityMS[1], vc - 5, 1e-12);
  assert.equal(s.velocityMS[0], 10);
  assert.ok(s.conic.e < 1e-12);
  const inBand = solve([host], placement, { at, along: 0.04 * vc, out: 0.02 * vc });
  assert.equal(inBand.snapped, true);
  assert.equal(inBand.along, 0);
  const out = solve([host], placement, { at, along: (Math.SQRT2 - 1) * vc, out: 0 });
  assert.equal(out.snapped, false);
  assert.equal(out.conic.kind, "parabola");
  assert.ok(SNAP === 0.05);
  // A 100 px drag along prograde adds exactly one drag scale.
  const add = offsetFromDrag(s, at, [at[0], at[1] + 1e9, 0], 100);
  near(add.along, s.scale, 1e-12);
  assert.ok(Math.abs(add.out) < 1e-9);
  assert.equal(dragScale(29780), 5000);
});

// TASK-0103 L8: the preview text for a body that falls in. Checked against an independent RK4
// integration of the two-body problem (and the textbook free-fall time for a fall from rest).
const { previewOrbitText, previewOrbitWord, timeToHitS } = await import(
  "../../apps/web/src/ui/builderFlow.ts"
);
const SUN_R = 6.957e8;
const sun = {
  name: "Sun",
  massKg: 1.98840987e30,
  radiusM: SUN_R,
  positionM: [0, 0, 0],
  velocityMS: [0, 0, 0],
};
const placement = { label: "Earth", host: 0, muM3S2: MU, onPlace() {}, onCancel() {} };
/** RK4 time (s) for the relative state to first reach |r| <= R, or null within maxS. */
function integrateHit(r0, v0, mu, R, maxS) {
  let r = [...r0];
  let v = [...v0];
  let t = 0;
  const acc = (p) => {
    const d = Math.hypot(...p);
    return p.map((x) => (-mu * x) / d ** 3);
  };
  while (t < maxS) {
    const d = Math.hypot(...r);
    if (d <= R) return t;
    const h = Math.min(3600, (0.002 * d) / Math.max(Math.hypot(...v), 1));
    const k1v = acc(r);
    const k1r = v;
    const r2 = r.map((x, i) => x + (h / 2) * k1r[i]);
    const v2 = v.map((x, i) => x + (h / 2) * k1v[i]);
    const k2v = acc(r2);
    const r3 = r.map((x, i) => x + (h / 2) * v2[i]);
    const v3 = v.map((x, i) => x + (h / 2) * k2v[i]);
    const k3v = acc(r3);
    const r4 = r.map((x, i) => x + h * v3[i]);
    const v4 = v.map((x, i) => x + h * k3v[i]);
    const k4v = acc(r4);
    r = r.map((x, i) => x + (h / 6) * (k1r[i] + 2 * v2[i] + 2 * v3[i] + v4[i]));
    v = v.map((x, i) => x + (h / 6) * (k1v[i] + 2 * k2v[i] + 2 * k3v[i] + k4v[i]));
    t += h;
  }
  return null;
}

test("L8: at rest the preview says it falls straight in and hits the Sun in about 65 days", () => {
  const s = solve([sun], placement, { at: [AU, 0, 0], along: -vc, out: 0 });
  const text = previewOrbitText(s);
  assert.match(text, /^Hits Sun in about 65 days: falls straight in/);
  assert.doesNotMatch(text, /escapes|parabola/);
  assert.equal(previewOrbitWord(s), ", hits Sun in about 65 days");
  // Free fall from rest at r to the surface R: sqrt(r^3 / 2mu) (acos sqrt x + sqrt(x(1 - x))).
  const x = SUN_R / AU;
  const tff = Math.sqrt(AU ** 3 / (2 * MU)) * (Math.acos(Math.sqrt(x)) + Math.sqrt(x * (1 - x)));
  near(timeToHitS(s), tff, 1e-9);
  near(tff / 86400, 64.6, 1e-3); // the textbook ~64.6 days for Earth stopped in its orbit
});

test("L8: an inbound orbit whose periapsis is inside the host leads with the impact time", () => {
  for (const [along, out] of [
    [-0.95 * vc, -0.2 * vc], // inbound ellipse
    [-0.95 * vc, -1.5 * vc], // inbound hyperbola
  ]) {
    const s = solve([sun], placement, { at: [AU, 0, 0], along, out });
    assert.ok(s.conic && s.conic.periapsisM <= SUN_R, "periapsis inside the Sun");
    const t = timeToHitS(s);
    const ref = integrateHit([AU, 0, 0], s.velocityRel, s.mu, SUN_R, 2e8);
    near(t, ref, 2e-3);
    const days = Number((t / 86400).toPrecision(2));
    assert.ok(
      previewOrbitText(s).startsWith(`Hits Sun in about ${days} days; `),
      previewOrbitText(s),
    );
  }
});

test("L8: outbound or missing orbits do not claim an impact", () => {
  // Outbound hyperbola: periapsis is behind it.
  const away = solve([sun], placement, { at: [AU, 0, 0], along: -0.95 * vc, out: 1.5 * vc });
  assert.ok(away.conic && !away.conic.bound && away.conic.periapsisM <= SUN_R);
  assert.equal(timeToHitS(away), null);
  assert.doesNotMatch(previewOrbitText(away), /^Hits/);
  // Circular orbit: no impact, unchanged wording.
  const circle = solve([sun], placement, { at: [AU, 0, 0], along: 0, out: 0 });
  assert.equal(timeToHitS(circle), null);
  assert.match(previewOrbitText(circle), /^circle, e 0\.000/);
});

// TASK-0106 (WALKTHROUGH-0100 L5, patch from TASK-0101): the builder's default-mass hint is
// singular for exactly one Earth mass.
test("massHint says “1 Earth mass”, plural otherwise", async () => {
  const { massHint, EARTH_KG } = await import("../../apps/web/src/ui/builderFlow.ts");
  assert.equal(massHint(EARTH_KG), "1 Earth mass");
  assert.equal(massHint(2 * EARTH_KG), "2 Earth masses");
  assert.equal(massHint(0.5 * EARTH_KG), "0.5 Earth masses");
});
