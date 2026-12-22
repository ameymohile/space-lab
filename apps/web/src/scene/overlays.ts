// Science overlays (worker-v1.4): habitable zones, Roche limits and Lagrange points. Every overlay
// is an approximation computed in the worker; this module only draws read-only copies. Nothing
// animates (prefers-reduced-motion needs no special case), and nothing writes to the model.
import { Color, Mesh, PlaneGeometry, ShaderMaterial, Vector3 } from "three";
import type { Body, Overlays, Snapshot, Vec3 } from "../model";
import { type Frame, toScreen } from "./placement";

/** Which overlays the viewer has switched on (view state only). */
export type OverlayLayers = { hz: boolean; roche: boolean; lagrange: boolean };
export const DEFAULT_OVERLAYS: OverlayLayers = { hz: true, roche: false, lagrange: false };

/**
 * Controlled or uncontrolled overlay state. With `controlled` (the `overlays` prop) the layers
 * come from it and a toggle only reports the next value; without it the internal state is used
 * and updated. `onChange` (onOverlaysChange) is told about every toggle in both modes.
 */
export function overlayControl(
  controlled: OverlayLayers | undefined,
  internal: OverlayLayers,
  setInternal: (next: OverlayLayers) => void,
  onChange?: (next: OverlayLayers) => void,
) {
  const layers = controlled ?? internal;
  return {
    layers,
    toggle(key: keyof OverlayLayers) {
      const next = { ...layers, [key]: !layers[key] };
      if (!controlled) setInternal(next);
      onChange?.(next);
    },
  };
}

// Overlay planes. Rings are drawn in the plane of the motion they describe, not in z = 0:
// - Roche rings: the pair's instantaneous orbital plane, normal r x v of the satellite about
//   its primary.
// - Habitable zones: the plane of the star's own orbiting bodies (summed m r x v about the star,
//   bodies whose derived.host is the star); with none, the system's invariable plane (total
//   angular momentum about the barycentre).
// - Lagrange points need nothing here: the worker already places them in the pair's plane.
// A plane is degenerate when |h| <= 1e-12 |r| |v| summed (radial or resting motion, or no
// bodies); every overlay then falls back to the snapshot's z = 0 plane.
export const Z_NORMAL: Vec3 = [0, 0, 1];
const DEGENERATE = 1e-12;

type Sum = { h: [number, number, number]; scale: number };
function addMomentum(sum: Sum, m: number, b: Body, c: { r: Vec3; v: Vec3 }) {
  const rx = b.positionM[0] - c.r[0];
  const ry = b.positionM[1] - c.r[1];
  const rz = b.positionM[2] - c.r[2];
  const vx = b.velocityMS[0] - c.v[0];
  const vy = b.velocityMS[1] - c.v[1];
  const vz = b.velocityMS[2] - c.v[2];
  const hx = m * (ry * vz - rz * vy);
  const hy = m * (rz * vx - rx * vz);
  const hz = m * (rx * vy - ry * vx);
  const scale = m * Math.hypot(rx, ry, rz) * Math.hypot(vx, vy, vz);
  if (![hx, hy, hz, scale].every(Number.isFinite)) return;
  sum.h[0] += hx;
  sum.h[1] += hy;
  sum.h[2] += hz;
  sum.scale += scale;
}
function unitOf(sum: Sum): Vec3 | null {
  const n = Math.hypot(...sum.h);
  if (!(n > DEGENERATE * sum.scale) || !(n > 0) || !Number.isFinite(n)) return null;
  return [sum.h[0] / n, sum.h[1] / n, sum.h[2] / n];
}
const state = (b: Body) => ({ r: b.positionM, v: b.velocityMS });
const usable = (b: Body | undefined): b is Body =>
  b?.positionM.every(Number.isFinite) === true && b.velocityMS.every(Number.isFinite);

/** Unit normal of the pair's orbital plane, r x v of `secondary` about `primary`; null if degenerate. */
export function pairNormal(bodies: readonly Body[], primary: number, secondary: number) {
  const p = bodies[primary];
  const s = bodies[secondary];
  if (!usable(p) || !usable(s) || primary === secondary) return null;
  const sum: Sum = { h: [0, 0, 0], scale: 0 };
  addMomentum(sum, 1, s, state(p));
  return unitOf(sum);
}

/** Unit normal of the invariable plane (total angular momentum about the barycentre); null if degenerate. */
export function invariableNormal(bodies: readonly Body[]) {
  const massive = bodies.filter((b) => usable(b) && b.massKg > 0 && Number.isFinite(b.massKg));
  const m = massive.reduce((t, b) => t + b.massKg, 0);
  if (!(m > 0) || !Number.isFinite(m)) return null;
  const mean = (pick: (b: Body) => Vec3, k: number) =>
    massive.reduce((t, b) => t + b.massKg * (pick(b)[k] as number), 0) / m;
  const pos = (b: Body) => b.positionM;
  const vel = (b: Body) => b.velocityMS;
  const c = {
    r: [mean(pos, 0), mean(pos, 1), mean(pos, 2)] as const,
    v: [mean(vel, 0), mean(vel, 1), mean(vel, 2)] as const,
  };
  const sum: Sum = { h: [0, 0, 0], scale: 0 };
  for (const b of massive) addMomentum(sum, b.massKg, b, c);
  return unitOf(sum);
}

/**
 * Plane of a star's habitable zone: its orbiting bodies' summed angular momentum about it, else
 * the invariable plane, else z = 0.
 */
export function hzNormal(bodies: readonly Body[], star: number): Vec3 {
  const s = bodies[star];
  if (usable(s)) {
    const sum: Sum = { h: [0, 0, 0], scale: 0 };
    let n = 0;
    bodies.forEach((b, i) => {
      if (i === star || b.derived?.host !== star || !usable(b)) return;
      if (!(b.massKg > 0) || !Number.isFinite(b.massKg)) return;
      addMomentum(sum, b.massKg, b, state(s));
      n++;
    });
    const own = n > 0 ? unitOf(sum) : null;
    if (own) return own;
  }
  return invariableNormal(bodies) ?? Z_NORMAL;
}

/** Plane of a Roche ring: the pair's orbital plane, else z = 0. */
export const rocheNormal = (bodies: readonly Body[], primary: number, satellite: number): Vec3 =>
  pairNormal(bodies, primary, satellite) ?? Z_NORMAL;

/** Labelling rule text (worker-v1.4), shown verbatim in the legend. */
export const LABELS = {
  hz: "Kopparapu et al. 2014 conservative habitable zone (estimate)",
  roche: "Fluid Roche limit (approximation)",
  rigid: "rigid limit fainter, dotted",
  rocheHidden: "inside the enlarged marker; switch to true scale to see it",
  lagrange: "L1\u2013L5, circular restricted three-body approximation at the current separation",
  unstable: "not stable for this mass ratio",
} as const;

const EMPTY: Overlays = { hz: [], roche: [], lagrange: [] };
/** The snapshot's overlays; an older snapshot without the field draws nothing. */
export const overlaysOf = (s: Snapshot): Overlays => s.overlays ?? EMPTY;

/**
 * The overlays to draw for a selection: every habitable zone, and the Roche limit and Lagrange
 * points of the selected body's own pair (selected as satellite or secondary). Pairs of other
 * bodies are left out so the view stays readable.
 */
export function visibleOverlays(o: Overlays, selected: number, on: OverlayLayers) {
  return {
    hz: on.hz ? o.hz : [],
    roche: on.roche ? o.roche.filter((r) => r.satellite === selected) : [],
    lagrange: on.lagrange ? o.lagrange.filter((l) => l.secondary === selected) : [],
  };
}

const AU = 1.495978707e11;
/** A distance as au (three significant figures) with km for small values. */
export function distanceText(m: number) {
  const au = m / AU;
  if (au >= 0.01) return `${Number(au.toPrecision(3))} au`;
  return `${Math.round(m / 1000).toLocaleString("en-US")} km`;
}

// Colours. Green band at low alpha so planets stay legible; Roche in a muted coral.
const HZ = new Color("#6fd39a");
const ROCHE = new Color("#ff9f8a");
const LAGRANGE = "#f5f1e8";
const INK = "#080b12";

const vertexShader = /* glsl */ `
varying vec2 vLocal;
void main() {
  vLocal = position.xy;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

// An annulus in its own plane, evaluated per fragment so the edges are exact circles at any zoom.
// Distances are in CSS px of the ring's plane; fwidth turns them into screen pixels for the
// stroke width and antialiasing (foreshortening by tilt included).
const fragmentShader = /* glsl */ `
uniform float uScale;   // mesh half-size in plate units
uniform float uPx;      // CSS px per plate unit
uniform float uInner;   // inner radius, CSS px (0: none)
uniform float uOuter;   // outer radius, CSS px
uniform vec3 uFill;
uniform float uFillA;
uniform vec3 uStroke;
uniform float uStrokeA;
uniform float uWidth;   // stroke width, device px
uniform float uDash;    // dash period, CSS px (0: solid)
uniform float uDuty;    // fraction of the period that is drawn
varying vec2 vLocal;
float edge(float d, float r, float w) {
  if (r <= 0.0) return 0.0;
  float screen = abs(d - r) / max(fwidth(d), 1e-6);
  float m = clamp(0.5 * w + 0.5 - screen, 0.0, 1.0);
  if (uDash > 0.0) {
    float along = (atan(vLocal.y, vLocal.x) + 3.14159265) * r;
    m *= step(fract(along / uDash), uDuty);
  }
  return m;
}
void main() {
  float d = length(vLocal) * uScale * uPx;
  float aa = max(fwidth(d), 1e-6);
  float inside = clamp((d - uInner) / aa + 0.5, 0.0, 1.0) * clamp((uOuter - d) / aa + 0.5, 0.0, 1.0);
  float stroke = max(edge(d, uInner, uWidth), edge(d, uOuter, uWidth));
  float fillA = uFillA * inside;
  float strokeA = uStrokeA * stroke;
  float a = strokeA + fillA * (1.0 - strokeA);
  if (a <= 0.002) discard;
  vec3 c = (uStroke * strokeA + uFill * fillA * (1.0 - strokeA)) / a;
  gl_FragColor = vec4(c, a);
}`;

type Style = {
  fill: Color;
  fillA: number;
  stroke: Color;
  strokeA: number;
  widthPx: number;
  dashPx: number;
  duty: number;
};
const styles = {
  hz: { fill: HZ, fillA: 0.11, stroke: HZ, strokeA: 0.55, widthPx: 1.25, dashPx: 0, duty: 1 },
  fluid: { fill: ROCHE, fillA: 0, stroke: ROCHE, strokeA: 0.8, widthPx: 1.5, dashPx: 9, duty: 0.6 },
  rigid: {
    fill: ROCHE,
    fillA: 0,
    stroke: ROCHE,
    strokeA: 0.45,
    widthPx: 1.25,
    dashPx: 4,
    duty: 0.4,
  },
} satisfies Record<string, Style>;

function ringMesh() {
  const material = new ShaderMaterial({
    vertexShader,
    fragmentShader,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      uScale: { value: 1 },
      uPx: { value: 1 },
      uInner: { value: 0 },
      uOuter: { value: 1 },
      uFill: { value: new Color() },
      uFillA: { value: 0 },
      uStroke: { value: new Color() },
      uStrokeA: { value: 0 },
      uWidth: { value: 1 },
      uDash: { value: 0 },
      uDuty: { value: 1 },
    },
  });
  const mesh = new Mesh(new PlaneGeometry(2, 2), material);
  mesh.frustumCulled = false;
  return mesh;
}

type Ring = ReturnType<typeof ringMesh>;

/** Where the plate is: origin-relative view centre (m), metres and CSS px per plate unit. */
export type PlateFrame = {
  sx: number;
  sy: number;
  sz: number;
  cx: number;
  cy: number;
  cz: number;
  extent: number;
  px: number;
  ratio: number;
};

/**
 * A pool of annulus meshes for habitable zones and Roche rings. Meshes live in their own scene,
 * rendered before the bodies, so every band sits behind planets, trails and guides.
 */
const LOCAL_Z = new Vector3(0, 0, 1);
export function createRings(add: (m: Ring) => void) {
  const pool: Ring[] = [];
  const along = new Vector3();
  let used = 0;

  function ring(
    f: PlateFrame,
    centre: Body["positionM"],
    innerM: number,
    outerM: number,
    s: Style,
    normal: Vec3,
  ) {
    if (!(outerM > 0) || !Number.isFinite(outerM) || !(innerM >= 0)) return;
    let m = pool[used];
    if (!m) {
      m = ringMesh();
      pool.push(m);
      add(m);
    }
    used++;
    const outer = outerM / f.extent;
    // Half-size covers the outer stroke plus antialiasing.
    const scale = outer + (s.widthPx + 4) / f.px;
    m.visible = true;
    m.position.set(
      (centre[0] - f.sx - f.cx) / f.extent,
      (centre[1] - f.sy - f.cy) / f.extent,
      (centre[2] - f.sz - f.cz) / f.extent,
    );
    m.scale.set(scale, scale, 1);
    // The plane geometry lies in local z = 0; turn its normal onto the overlay's plane normal.
    m.quaternion.setFromUnitVectors(LOCAL_Z, along.set(normal[0], normal[1], normal[2]));
    const u = m.material.uniforms as Record<string, { value: unknown }>;
    (u.uScale as { value: number }).value = scale;
    (u.uPx as { value: number }).value = f.px;
    (u.uInner as { value: number }).value = (innerM / f.extent) * f.px;
    (u.uOuter as { value: number }).value = outer * f.px;
    (u.uFill as { value: Color }).value.copy(s.fill);
    (u.uFillA as { value: number }).value = s.fillA;
    (u.uStroke as { value: Color }).value.copy(s.stroke);
    (u.uStrokeA as { value: number }).value = s.strokeA;
    (u.uWidth as { value: number }).value = s.widthPx * f.ratio;
    (u.uDash as { value: number }).value = s.dashPx;
    (u.uDuty as { value: number }).value = s.duty;
  }

  return {
    /** Writes this frame's rings; hides the rest of the pool. */
    update(
      f: PlateFrame | null,
      bodies: readonly Body[],
      shown: ReturnType<typeof visibleOverlays>,
    ) {
      used = 0;
      if (f) {
        for (const z of shown.hz) {
          const star = bodies[z.star];
          if (star)
            ring(f, star.positionM, z.innerM, z.outerM, styles.hz, hzNormal(bodies, z.star));
        }
        for (const r of shown.roche) {
          const p = bodies[r.primary];
          if (!p) continue;
          const normal = rocheNormal(bodies, r.primary, r.satellite);
          ring(f, p.positionM, 0, r.rigidM, styles.rigid, normal);
          ring(f, p.positionM, 0, r.fluidM, styles.fluid, normal);
        }
      }
      for (let k = used; k < pool.length; k++) (pool[k] as Ring).visible = false;
    },
    dispose() {
      for (const m of pool) {
        m.removeFromParent();
        m.geometry.dispose();
        m.material.dispose();
      }
      pool.length = 0;
    },
  };
}

/**
 * Lagrange markers on the 2D overlay: L1–L3 as crosses, L4/L5 as diamonds, filled when
 * linearly stable (Routh) and hollow when not, each with its name, so nothing relies on colour.
 */
export function drawLagrange(
  ctx: CanvasRenderingContext2D,
  f: Frame,
  entries: ReturnType<typeof visibleOverlays>["lagrange"],
) {
  if (entries.length === 0) return;
  ctx.save();
  ctx.lineWidth = 1.5;
  ctx.font = "500 11px system-ui";
  ctx.textBaseline = "middle";
  for (const l of entries) {
    l.points.forEach((p, k) => {
      const [x, y] = toScreen(f, p[0], p[1], p[2]);
      if (!Number.isFinite(x) || !Number.isFinite(y)) return;
      if (x < -20 || y < -20 || x > f.width + 20 || y > f.height + 20) return;
      const r = 4.5;
      ctx.beginPath();
      if (k < 3) {
        ctx.moveTo(x - r, y - r);
        ctx.lineTo(x + r, y + r);
        ctx.moveTo(x + r, y - r);
        ctx.lineTo(x - r, y + r);
      } else {
        ctx.moveTo(x, y - r - 1);
        ctx.lineTo(x + r + 1, y);
        ctx.lineTo(x, y + r + 1);
        ctx.lineTo(x - r - 1, y);
        ctx.closePath();
      }
      // A dark halo keeps the marks legible on the green band and on bright trails.
      ctx.strokeStyle = INK;
      ctx.lineWidth = 3.5;
      ctx.stroke();
      ctx.strokeStyle = LAGRANGE;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      if (k >= 3 && l.stable) {
        ctx.fillStyle = LAGRANGE;
        ctx.fill();
      }
      const name = `L${k + 1}`;
      ctx.lineWidth = 3;
      ctx.strokeStyle = INK;
      ctx.strokeText(name, x + 8, y - 8);
      ctx.fillStyle = LAGRANGE;
      ctx.fillText(name, x + 8, y - 8);
    });
  }
  ctx.restore();
}
