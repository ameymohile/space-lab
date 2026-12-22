import {
  DataTexture,
  FloatType,
  Mesh,
  NearestFilter,
  OrthographicCamera,
  PlaneGeometry,
  RedFormat,
  Scene,
  ShaderMaterial,
  WebGLRenderer,
} from "three";
import type { LensTable } from "./units";

// Full-screen-quad lensing view (TASK-0042, ADR-0003).
// PHYSICS: each pixel's ray is bent by α(b) from the engine's deflection table, b = D sin θ.
//   Thin-lens geometry for a distant observer: the total deflection (source and observer at
//   infinity) is applied as one rotation towards the black hole. Rays with b < b_c are captured
//   and drawn black (the shadow).
// ART: the starfield, the faint band and the disc behind the black hole are procedural art.
// Drawn only when an input changes: there is no animation loop, so prefers-reduced-motion is met.

const vertex = /* glsl */ `
varying vec2 vNdc;
void main() {
  vNdc = position.xy;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

const fragment = /* glsl */ `
precision highp float;
precision highp sampler2D;
varying vec2 vNdc;
uniform sampler2D uTable;
uniform int uN;
uniform float uUMin;    // ln(b/b_c - 1) of the first sample
uniform float uUMax;
uniform float uD;        // observer distance / r_s
uniform float uBc;       // b_c / r_s
uniform float uTanHalf;  // tan(half vertical field of view)
uniform float uAspect;
uniform float uPix;      // angular size of one pixel, rad
uniform float uSource;   // angular radius of the art disc behind the black hole, rad (0 = off)

// ln alpha is stored; linear in u = ln(b/b_c - 1) (RELATIVITY.md "Deflection table").
// Callers have already sent u < uUMin (b within 1e-6 of b_c, and b = b_c itself) to the shadow.
float alphaOf(float q, float u) {
  if (u >= uUMax) return 2.0 / (q * uBc);
  float x = (u - uUMin) / (uUMax - uUMin) * float(uN - 1);
  int i = min(uN - 2, int(floor(x)));
  float a0 = texelFetch(uTable, ivec2(i, 0), 0).r;
  float a1 = texelFetch(uTable, ivec2(i + 1, 0), 0).r;
  return exp(mix(a0, a1, x - float(i)));
}

float hash13(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}
vec3 hash33(vec3 p) {
  return vec3(hash13(p), hash13(p + 17.17), hash13(p + 41.41));
}

// ART: one layer of point stars on a 3D cell grid of the sky.
vec3 stars(vec3 dir, float scale, float density) {
  // One star at most per cell; stars are far smaller than a cell except at the widest views.
  vec3 c = floor(dir * scale);
  float h = hash13(c);
  if (h < 1.0 - density) return vec3(0.0);
  vec3 star = normalize((c + hash33(c)) / scale);
  float d = length(dir - star);
  float w = max(uPix * 1.2, 1e-7);
  float b = (h - (1.0 - density)) / density;
  vec3 tint = mix(vec3(1.0, 0.82, 0.62), vec3(0.72, 0.84, 1.0), hash13(c + 5.3));
  vec3 col = tint * (0.35 + 0.65 * b) * exp(-(d * d) / (w * w));
  return col;
}

vec3 sky(vec3 dir) {
  vec3 col = vec3(0.012, 0.016, 0.03);
  vec3 band = normalize(vec3(0.35, 1.0, 0.15));
  float g = dot(dir, band);
  col += vec3(0.10, 0.09, 0.13) * exp(-(g * g) / 0.04);
  col += stars(dir, 40.0, 0.35);
  col += 0.6 * stars(dir, 400.0, 0.08);
  if (uSource > 0.0) {
    float ang = atan(length(dir.xy), -dir.z);
    col += vec3(1.0, 0.76, 0.42) * (1.0 - smoothstep(uSource * 0.6, uSource, ang));
  }
  return col;
}

void main() {
  vec3 d = normalize(vec3(vNdc.x * uAspect * uTanHalf, vNdc.y * uTanHalf, -1.0));
  // atan, not acos(-d.z): in float32 -d.z rounds to 1 near the axis, so acos can only return
  // 0, 4.9e-4, 6.9e-4 rad there, coarser than the shadow far away (CODEX-EXPERIENCES-M1c L1).
  float theta = atan(length(d.xy), -d.z);
  float q = uD * sin(theta) / uBc;
  float u = q > 1.0 ? log(q - 1.0) : -1e30;
  if (u < uUMin) {
    gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
    return;
  }
  float alpha = alphaOf(q, u);
  vec2 e2 = length(d.xy) > 0.0 ? normalize(d.xy) : vec2(1.0, 0.0);
  float t = theta - alpha;
  vec3 dirOut = vec3(sin(t) * e2, -cos(t));
  vec3 col = sky(dirOut);
  gl_FragColor = vec4(col / (1.0 + col), 1.0);
}`;

export type LensParams = {
  distanceRs: number;
  bcOverRs: number;
  halfFovRad: number;
  sourceRad: number;
};

export type LensRenderer = {
  setTable(table: LensTable): void;
  render(p: LensParams): void;
  resize(width: number, height: number): void;
  /** RGBA of the canvas pixel at fractions (fx, fy) from the top left; for tests. */
  pixel(fx: number, fy: number): [number, number, number, number];
  dispose(): void;
};

export function createLensRenderer(canvas: HTMLCanvasElement): LensRenderer {
  const renderer = new WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  const scene = new Scene();
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  let texture: DataTexture | null = null;
  const material = new ShaderMaterial({
    vertexShader: vertex,
    fragmentShader: fragment,
    uniforms: {
      uTable: { value: null },
      uN: { value: 2 },
      uUMin: { value: 0 },
      uUMax: { value: 1 },
      uD: { value: 100 },
      uBc: { value: 1.5 * Math.sqrt(3) },
      uTanHalf: { value: 0.5 },
      uAspect: { value: 1 },
      uPix: { value: 0.001 },
      uSource: { value: 0 },
    },
    depthTest: false,
    depthWrite: false,
  });
  const geometry = new PlaneGeometry(2, 2);
  scene.add(new Mesh(geometry, material));
  let width = 1;
  let height = 1;
  let last: LensParams | null = null;
  const u = material.uniforms as Record<string, { value: unknown }>;
  const set = (k: string, v: unknown) => {
    const slot = u[k];
    if (slot) slot.value = v;
  };

  const draw = () => {
    if (!last || !texture) return;
    const tanHalf = Math.tan(last.halfFovRad);
    set("uD", last.distanceRs);
    set("uBc", last.bcOverRs);
    set("uTanHalf", tanHalf);
    set("uAspect", width / height);
    set("uPix", (2 * last.halfFovRad) / height);
    set("uSource", last.sourceRad);
    renderer.render(scene, camera);
  };

  return {
    setTable(table) {
      texture?.dispose();
      texture = new DataTexture(table.lnAlpha, table.lnAlpha.length, 1, RedFormat, FloatType);
      texture.minFilter = NearestFilter;
      texture.magFilter = NearestFilter;
      texture.needsUpdate = true;
      set("uTable", texture);
      set("uN", table.lnAlpha.length);
      set("uUMin", table.uMin);
      set("uUMax", table.uMax);
      draw();
    },
    render(p) {
      last = p;
      draw();
    },
    resize(w, h) {
      width = Math.max(1, Math.round(w));
      height = Math.max(1, Math.round(h));
      renderer.setSize(width, height, false);
      draw();
    },
    pixel(fx, fy) {
      const gl = renderer.getContext();
      const out = new Uint8Array(4);
      const x = Math.floor(fx * (gl.drawingBufferWidth - 1));
      const y = Math.floor((1 - fy) * (gl.drawingBufferHeight - 1));
      gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, out);
      return [out[0] ?? 0, out[1] ?? 0, out[2] ?? 0, out[3] ?? 0];
    },
    dispose() {
      texture?.dispose();
      geometry.dispose();
      material.dispose();
      renderer.dispose();
      // Unmounted (the canvas left the document): release the WebGL context now rather than at
      // GC, so route changes do not pile up live contexts. A StrictMode remount keeps it.
      if (!canvas.isConnected) renderer.forceContextLoss();
    },
  };
}
