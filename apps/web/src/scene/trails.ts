import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  DynamicDrawUsage,
  Mesh,
  ShaderMaterial,
  Vector2,
} from "three";
import type { Snapshot } from "../model";

/** Most samples kept per body. */
export const TRAIL_POINTS = 720;
/** Least simulated time between two samples: half a day. */
export const TRAIL_SPACING_S = 43_200;

type Ring = {
  // Origin-relative (heaviest star, see scale.ts originOf) positions in metres, f64, oldest at (head - count) mod TRAIL_POINTS.
  data: Float64Array;
  head: number;
  count: number;
};

/**
 * Render-only history of past positions, sampled from incoming snapshots. It never writes
 * to a snapshot and nothing reads it back into the model. Entries are keyed by index and
 * name: when the body set, a name or the order changes, or simulated time goes backwards
 * (a restart), the whole history is cleared.
 */
export class History {
  private rings: Ring[] = [];
  private names: string[] = [];
  private origin = -1;
  private lastElapsedS = Number.NaN;
  private lastSampleS = Number.NaN;

  clear() {
    for (const ring of this.rings) {
      ring.head = 0;
      ring.count = 0;
    }
    this.lastSampleS = Number.NaN;
  }

  private matches(snapshot: Snapshot) {
    const { bodies } = snapshot;
    if (bodies.length !== this.names.length) return false;
    for (let i = 0; i < bodies.length; i++) if (bodies[i]?.name !== this.names[i]) return false;
    return true;
  }

  /**
   * Records one sample per body, relative to body `origin`, when at least TRAIL_SPACING_S
   * passed since the last one. A change of origin clears the history like a new body set.
   */
  sample(snapshot: Snapshot, origin = 0) {
    const { bodies, elapsedS } = snapshot;
    if (!this.matches(snapshot) || origin !== this.origin) {
      this.origin = origin;
      this.names.length = bodies.length;
      for (let i = 0; i < bodies.length; i++) this.names[i] = bodies[i]?.name ?? "";
      while (this.rings.length < bodies.length)
        this.rings.push({ data: new Float64Array(TRAIL_POINTS * 3), head: 0, count: 0 });
      this.rings.length = bodies.length;
      this.clear();
    } else if (elapsedS < this.lastElapsedS) {
      this.clear();
    }
    if (!Number.isFinite(elapsedS)) return;
    this.lastElapsedS = elapsedS;
    if (elapsedS - this.lastSampleS < TRAIL_SPACING_S) return;
    const sun = bodies[origin]?.positionM;
    if (!sun || !finite(sun[0], sun[1], sun[2])) return;
    this.lastSampleS = elapsedS;
    for (let i = 0; i < bodies.length; i++) {
      const p = (bodies[i] as Snapshot["bodies"][number]).positionM;
      const ring = this.rings[i] as Ring;
      const x = p[0] - sun[0];
      const y = p[1] - sun[1];
      const z = p[2] - sun[2];
      // A non-finite position is skipped (the plate reports it), never stored.
      if (!finite(x, y, z)) continue;
      const at = ring.head * 3;
      ring.data[at] = x;
      ring.data[at + 1] = y;
      ring.data[at + 2] = z;
      ring.head = (ring.head + 1) % TRAIL_POINTS;
      if (ring.count < TRAIL_POINTS) ring.count++;
    }
  }

  ring(index: number): Readonly<Ring> | undefined {
    return this.rings[index];
  }
}

function finite(x: number, y: number, z: number) {
  return Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z);
}

// One extra vertex pair joins the newest sample to the live position of the body.
const CAPACITY = TRAIL_POINTS + 1;

// Screen-space ribbon: each sample is two vertices pushed apart along the screen normal,
// so the trail keeps a constant pixel width (WebGL ignores line widths above 1).
const vertexShader = `
  attribute vec3 prev;
  attribute vec3 next;
  attribute float side;
  attribute float fade;
  uniform vec2 resolution; // half the drawing buffer, in device px
  uniform float halfWidth;
  varying float vFade;
  varying float vSide;
  void main() {
    mat4 m = projectionMatrix * modelViewMatrix;
    vec4 c = m * vec4(position, 1.);
    vec2 a = (m * vec4(prev, 1.)).xy * resolution;
    vec2 b = (m * vec4(next, 1.)).xy * resolution;
    vec2 d = b - a;
    float len = length(d);
    vec2 normal = len > 1e-4 ? vec2(-d.y, d.x) / len : vec2(0.);
    c.xy += normal * side * halfWidth / resolution;
    vFade = fade;
    vSide = side;
    gl_Position = c;
  }`;
const fragmentShader = `
  uniform vec3 color;
  uniform float opacity;
  varying float vFade;
  varying float vSide;
  void main() {
    float edge = 1. - smoothstep(.55, 1., abs(vSide));
    gl_FragColor = vec4(color, opacity * vFade * vFade * edge);
  }`;

/** GPU side of one body's trail. All buffers are allocated once; draws only overwrite them. */
export class Ribbon {
  readonly mesh: Mesh<BufferGeometry, ShaderMaterial>;
  private position = new Float32Array(CAPACITY * 6);
  private prev = new Float32Array(CAPACITY * 6);
  private next = new Float32Array(CAPACITY * 6);
  private fade = new Float32Array(CAPACITY * 2);
  private attributes: BufferAttribute[];
  private uniforms = {
    color: { value: new Color() },
    opacity: { value: 0.9 },
    resolution: { value: new Vector2(1, 1) },
    halfWidth: { value: 1.25 },
  };

  constructor() {
    const geometry = new BufferGeometry();
    const side = new Float32Array(CAPACITY * 2);
    for (let i = 0; i < CAPACITY; i++) {
      side[2 * i] = -1;
      side[2 * i + 1] = 1;
    }
    const index = new Uint16Array((CAPACITY - 1) * 6);
    for (let i = 0; i < CAPACITY - 1; i++) {
      const v = 2 * i;
      index.set([v, v + 1, v + 2, v + 1, v + 3, v + 2], 6 * i);
    }
    geometry.setIndex(new BufferAttribute(index, 1));
    geometry.setAttribute("side", new BufferAttribute(side, 1));
    this.attributes = [
      new BufferAttribute(this.position, 3),
      new BufferAttribute(this.prev, 3),
      new BufferAttribute(this.next, 3),
      new BufferAttribute(this.fade, 1),
    ];
    const names = ["position", "prev", "next", "fade"];
    this.attributes.forEach((attribute, i) => {
      attribute.setUsage(DynamicDrawUsage);
      geometry.setAttribute(names[i] as string, attribute);
    });
    geometry.setDrawRange(0, 0);
    const material = new ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader,
      fragmentShader,
      transparent: true,
      depthWrite: false,
      // Winding flips with the direction of travel, so both faces are drawn.
      side: DoubleSide,
    });
    this.mesh = new Mesh(geometry, material);
    // Vertices move every draw; the cached bounding sphere would be stale.
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  /**
   * Uploads the ring in time order, followed by the live position, in the plate frame:
   * (origin-relative metres - centre) / extent, computed in f64 and stored as float32.
   * Returns false (and hides the mesh) when there is nothing to draw.
   */
  update(
    ring: Readonly<Ring> | undefined,
    lx: number,
    ly: number,
    lz: number,
    cx: number,
    cy: number,
    cz: number,
    extent: number,
  ) {
    const total = ring ? ring.count + 1 : 0;
    if (!ring || total < 2) {
      this.mesh.visible = false;
      return false;
    }
    const { position, fade } = this;
    const start = (ring.head - ring.count + TRAIL_POINTS) % TRAIL_POINTS;
    for (let i = 0; i < total; i++) {
      let x = lx;
      let y = ly;
      let z = lz;
      if (i < ring.count) {
        const at = ((start + i) % TRAIL_POINTS) * 3;
        x = ring.data[at] as number;
        y = ring.data[at + 1] as number;
        z = ring.data[at + 2] as number;
      }
      const fx = (x - cx) / extent;
      const fy = (y - cy) / extent;
      const fz = (z - cz) / extent;
      const o = 6 * i;
      position[o] = position[o + 3] = fx;
      position[o + 1] = position[o + 4] = fy;
      position[o + 2] = position[o + 5] = fz;
      // Oldest sample fully transparent, newest opaque.
      fade[2 * i] = fade[2 * i + 1] = i / (total - 1);
    }
    // prev and next are the neighbours, clamped at both ends. Plain loops: no subarray views.
    const { prev, next } = this;
    const n = total * 6;
    for (let k = 0; k < n; k++) {
      prev[k] = position[k < 6 ? k : k - 6] as number;
      next[k] = position[k >= n - 6 ? k : k + 6] as number;
    }
    for (let a = 0; a < this.attributes.length; a++) {
      const attribute = this.attributes[a] as BufferAttribute;
      attribute.clearUpdateRanges();
      attribute.addUpdateRange(0, attribute.itemSize * 2 * total);
      attribute.needsUpdate = true;
    }
    this.mesh.geometry.setDrawRange(0, (total - 1) * 6);
    this.mesh.visible = true;
    return true;
  }

  style(color: Color, opacity: number, width: number, height: number, ratio: number) {
    const { uniforms } = this;
    uniforms.color.value.copy(color);
    uniforms.opacity.value = opacity;
    uniforms.resolution.value.set(width * ratio * 0.5, height * ratio * 0.5);
    uniforms.halfWidth.value = 1.25 * ratio;
  }

  dispose() {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
