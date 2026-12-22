// Science overlays (worker-v1.4): habitable zones, Roche limits and Lagrange points. Every overlay
// is an approximation computed in the worker; this module only draws read-only copies. Nothing
// animates (prefers-reduced-motion needs no special case), and nothing writes to the model.
import { Color, Mesh, PlaneGeometry, ShaderMaterial } from "three";
import type { Body, Overlays, Snapshot } from "../model";
import { type Frame, toScreen } from "./placement";

/** Which overlays the viewer has switched on (view state only). */
export type OverlayLayers = { hz: boolean; roche: boolean; lagrange: boolean };
export const DEFAULT_OVERLAYS: OverlayLayers = { hz: true, roche: false, lagrange: false };

/** Labelling rule text (worker-v1.4), shown verbatim in the legend. */
export const LABELS = {
  hz: "Kopparapu et al. 2014 conservative habitable zone (estimate)",
  roche: "Fluid Roche limit (approximation)",
  rigid: "rigid limit fainter, dotted",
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
export function createRings(add: (m: Ring) => void) {
  const pool: Ring[] = [];
  let used = 0;

  function ring(
    f: PlateFrame,
    centre: Body["positionM"],
    innerM: number,
    outerM: number,
    s: Style,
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
          if (star) ring(f, star.positionM, z.innerM, z.outerM, styles.hz);
        }
        for (const r of shown.roche) {
          const p = bodies[r.primary];
          if (!p) continue;
          ring(f, p.positionM, 0, r.rigidM, styles.rigid);
          ring(f, p.positionM, 0, r.fluidM, styles.fluid);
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
