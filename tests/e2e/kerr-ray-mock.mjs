// MOCK: replace with wasm. Test-only stand-in for the wasm-v1.15 kerr_ray export
// (docs/contracts/kerr-image-v1.md) until TASK-0081 merges. Never imported by apps/web; delete this
// file at integration (see docs/tasks/TASK-0082-kerr-image-view.md, "Integration").
//
// It is NOT a geodesic tracer. It keeps only the contract's shape and enough physics to exercise
// the view: capture = inside the real kerr_shadow outline (wasm-v1.14); disk = straight-line
// projection onto the equatorial plane with the exact Keplerian redshift g for that r and the
// screen's λ = −α sin i; escaped = weak-field deflection 4M/b towards the hole. Crossings are 0.
// `withKerrRayMock` must stay self-contained: kerr.mjs injects its source text into the browser
// worker.

/** Returns a copy of the lab.wasm exports with a mock kerr_ray added. */
export function withKerrRayMock(exports) {
  const C2 = 299_792_458 * 299_792_458;
  const POINTS = 128;
  const outlines = new Map();
  /** Shadow outline in GM/c², from the real kerr_shadow export (√27 circle if it fails). */
  const outline = (gm, spin, inc) => {
    const key = `${gm}|${spin}|${inc}`;
    let o = outlines.get(key);
    if (o) return o;
    const m = gm / C2;
    const xs = [];
    const ys = [];
    for (let j = 0; j < POINTS; j++) {
      const a = exports.kerr_shadow(gm, spin, inc, POINTS, j, 0) / m;
      const b = exports.kerr_shadow(gm, spin, inc, POINTS, j, 1) / m;
      xs.push(Number.isFinite(a) ? a : Math.sqrt(27) * Math.cos((2 * Math.PI * j) / POINTS));
      ys.push(Number.isFinite(b) ? b : Math.sqrt(27) * Math.sin((2 * Math.PI * j) / POINTS));
    }
    o = { xs, ys };
    if (outlines.size > 64) outlines.clear();
    outlines.set(key, o);
    return o;
  };
  const inside = ({ xs, ys }, x, y) => {
    let hit = false;
    for (let i = 0, j = xs.length - 1; i < xs.length; j = i++) {
      if (
        ys[i] > y !== ys[j] > y &&
        x < ((xs[j] - xs[i]) * (y - ys[i])) / (ys[j] - ys[i]) + xs[i]
      ) {
        hit = !hit;
      }
    }
    return hit;
  };
  const kerr_ray = (gm, spin, inc, alphaM, betaM, diskInM, diskOutM, field) => {
    const finite = [gm, spin, inc, alphaM, betaM, diskInM, diskOutM, field].every(Number.isFinite);
    if (!finite || !(gm > 0) || spin < 0 || spin >= 1 || inc < 0 || inc > Math.PI)
      return Number.NaN;
    const m = gm / C2;
    const a = alphaM / m;
    const b = betaM / m;
    if (Math.abs(a) > 1e3 || Math.abs(b) > 1e3) return Number.NaN;
    if (diskOutM !== 0 && !(diskInM > 0 && diskOutM > diskInM)) return Number.NaN;
    if (![0, 1, 2, 3, 4, 5].includes(field)) return Number.NaN;
    const si = Math.sin(inc);
    const ci = Math.cos(inc);
    // Straight line through the screen point along the line of sight n = (sin i, 0, cos i);
    // α along +y, β along the projected spin axis (−cos i, 0, sin i). Plane z = 0 at t:
    let disk = null;
    if (diskOutM !== 0 && Math.abs(ci) > 1e-9) {
      const t = (-b * si) / ci;
      const x = -b * ci + t * si;
      const r = Math.hypot(x, a);
      if (r * m >= diskInM && r * m <= diskOutM) disk = { r, t };
    }
    const captured = inside(outline(gm, spin, inc), a, b);
    let outcome = 0;
    if (disk && (!captured || disk.t > 0)) outcome = 2;
    else if (captured) outcome = 1;
    if (field === 0) return outcome;
    if (field === 5) return 0;
    if (outcome === 2 && (field === 3 || field === 4)) {
      if (field === 3) return disk.r * m;
      const r = disk.r;
      const s = Math.sqrt(r);
      const den = r * s - 3 * s + 2 * spin;
      if (!(den > 0)) return Number.NaN;
      const omega = 1 / (r * s + spin);
      const ut = (r * s + spin) / (r ** 0.75 * Math.sqrt(den));
      const lambda = -a * si;
      return 1 / (ut * (1 - omega * lambda));
    }
    if (outcome === 0 && (field === 1 || field === 2)) {
      const imp = Math.hypot(a, b);
      const delta = Math.min(Math.PI, 4 / imp);
      // Unit offset direction on the screen, in 3-D.
      const ox = (-b * ci) / imp;
      const oy = a / imp;
      const oz = (b * si) / imp;
      const dx = -Math.cos(delta) * si - Math.sin(delta) * ox;
      const dy = -Math.sin(delta) * oy;
      const dz = -Math.cos(delta) * ci - Math.sin(delta) * oz;
      if (field === 1) return Math.acos(Math.max(-1, Math.min(1, dz)));
      const phi = Math.atan2(dy, dx);
      return phi < 0 ? phi + 2 * Math.PI : phi;
    }
    return Number.NaN;
  };
  return { ...exports, kerr_ray };
}
