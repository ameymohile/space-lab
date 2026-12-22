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
import type { LensTextures } from "./lensing";

// Full-screen-quad view through a HYPOTHETICAL Ellis wormhole (TASK-0059, ADR-0003 pattern).
// PHYSICS (hypothetical metric): each pixel's ray has impact parameter b = r sin θ. If b < b₀ it
//   crosses the throat and shows the other side's sky at angle ψ = sweep(b) − θ from the
//   straight-through direction; otherwise it is bent back by α(b) and shows this side's sky at
//   θ − α. Both angles come from the engine's table. The whole bend is applied at once
//   (distant-observer, thin-lens geometry), so near the throat the picture is qualitative.
// ART: both skies (stars, glow, and the beacon straight through the throat) are procedural.
// Drawn only when an input changes: there is no animation loop (prefers-reduced-motion is met).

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
uniform sampler2D uThis;   // ln alpha, this side
uniform sampler2D uOther;  // azimuth swept, other side
uniform int uN;
uniform float uThisMin;    // ln(q - 1) of the first this-side sample
uniform float uThisMax;
uniform float uOtherMin;   // ln(1 - q) of the first other-side sample (last is 0)
uniform float uR;          // observer areal radius / b0
uniform float uTanHalf;
uniform float uAspect;
uniform float uPix;
uniform float uBeacon;     // angular radius of the art beacon on the other side, rad (0 = off)

float lookup(sampler2D tex, float x) {
  int i = min(uN - 2, int(floor(x)));
  float a0 = texelFetch(tex, ivec2(i, 0), 0).r;
  float a1 = texelFetch(tex, ivec2(i + 1, 0), 0).r;
  return mix(a0, a1, clamp(x - float(i), 0.0, 1.0));
}

float alphaOf(float q, float u) {
  if (u >= uThisMax) return 3.14159265 / (4.0 * q * q);
  return exp(lookup(uThis, (u - uThisMin) / (uThisMax - uThisMin) * float(uN - 1)));
}

float sweepOf(float u) {
  return lookup(uOther, min(float(uN - 1), (u - uOtherMin) / (-uOtherMin) * float(uN - 1)));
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
vec3 stars(vec3 dir, float scale, float density, vec3 warm, vec3 cool, float seed) {
  vec3 c = floor(dir * scale) + seed;
  float h = hash13(c);
  if (h < 1.0 - density) return vec3(0.0);
  vec3 star = normalize((floor(dir * scale) + hash33(c)) / scale);
  float d = length(dir - star);
  float w = max(uPix * 1.2, 1e-7);
  float b = (h - (1.0 - density)) / density;
  return mix(warm, cool, hash13(c + 5.3)) * (0.35 + 0.65 * b) * exp(-(d * d) / (w * w));
}

// ART: this side, a cool blue starfield with a faint band.
vec3 thisSky(vec3 dir) {
  vec3 col = vec3(0.01, 0.015, 0.035);
  float g = dot(dir, normalize(vec3(0.35, 1.0, 0.15)));
  col += vec3(0.07, 0.09, 0.15) * exp(-(g * g) / 0.04);
  col += stars(dir, 40.0, 0.35, vec3(0.8, 0.88, 1.0), vec3(0.6, 0.75, 1.0), 0.0);
  col += 0.6 * stars(dir, 400.0, 0.08, vec3(0.8, 0.88, 1.0), vec3(0.6, 0.75, 1.0), 0.0);
  return col;
}

// ART: the other side, a warm magenta-and-gold sky with a glowing beacon straight through.
vec3 otherSky(vec3 dir) {
  vec3 col = vec3(0.05, 0.012, 0.035);
  float g = dot(dir, normalize(vec3(-0.6, 0.2, 0.75)));
  col += vec3(0.30, 0.06, 0.18) * exp(-(1.0 - g) * 3.0);
  col += stars(dir, 30.0, 0.4, vec3(1.0, 0.8, 0.45), vec3(1.0, 0.55, 0.75), 91.0);
  col += 0.6 * stars(dir, 300.0, 0.1, vec3(1.0, 0.8, 0.45), vec3(1.0, 0.55, 0.75), 91.0);
  if (uBeacon > 0.0) {
    float ang = atan(length(dir.xy), dir.z);
    col += vec3(1.0, 0.85, 0.35) * (1.0 - smoothstep(uBeacon * 0.5, uBeacon, ang));
  }
  return col;
}

void main() {
  vec3 d = normalize(vec3(vNdc.x * uAspect * uTanHalf, vNdc.y * uTanHalf, -1.0));
  // atan, not acos(-d.z): in float32 -d.z rounds to 1 near the axis, so acos can only return
  // 0, 4.9e-4, 6.9e-4 rad there, coarser than the whole field far away (CODEX-EXPERIENCES-M1c H1).
  float theta = atan(length(d.xy), -d.z);
  vec2 e2 = length(d.xy) > 0.0 ? normalize(d.xy) : vec2(1.0, 0.0);
  float q = uR * sin(theta);
  vec3 col;
  if (q < 1.0) {
    float u = log(1.0 - q);
    if (u < uOtherMin) {
      col = vec3(0.0); // within 1e-6 of the light ring: the ray winds round the throat
    } else {
      float psi = sweepOf(u) - theta;
      col = otherSky(vec3(sin(psi) * e2, cos(psi)));
    }
  } else {
    float u = q > 1.0 ? log(q - 1.0) : -1e30;
    if (u < uThisMin) {
      col = vec3(0.0);
    } else {
      float t = theta - alphaOf(q, u);
      col = thisSky(vec3(sin(t) * e2, -cos(t)));
    }
  }
  gl_FragColor = vec4(col / (1.0 + col), 1.0);
}`;

export type LensParams = {
  /** Observer areal radius over b₀ (≥ 1). */
  rOverB0: number;
  halfFovRad: number;
  beaconRad: number;
};

export type LensRenderer = {
  setTable(tx: LensTextures): void;
  render(p: LensParams): void;
  resize(width: number, height: number): void;
  /** RGBA of the canvas pixel at fractions (fx, fy) from the top left; for tests. */
  pixel(fx: number, fy: number): [number, number, number, number];
  dispose(): void;
};

function texture(data: Float32Array): DataTexture {
  const t = new DataTexture(data, data.length, 1, RedFormat, FloatType);
  t.minFilter = NearestFilter;
  t.magFilter = NearestFilter;
  t.needsUpdate = true;
  return t;
}

export function createLensRenderer(canvas: HTMLCanvasElement): LensRenderer {
  const renderer = new WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  const scene = new Scene();
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  let textures: DataTexture[] = [];
  const material = new ShaderMaterial({
    vertexShader: vertex,
    fragmentShader: fragment,
    uniforms: {
      uThis: { value: null },
      uOther: { value: null },
      uN: { value: 2 },
      uThisMin: { value: 0 },
      uThisMax: { value: 1 },
      uOtherMin: { value: -1 },
      uR: { value: 10 },
      uTanHalf: { value: 0.5 },
      uAspect: { value: 1 },
      uPix: { value: 0.001 },
      uBeacon: { value: 0 },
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
    if (!last || textures.length === 0) return;
    set("uR", last.rOverB0);
    set("uTanHalf", Math.tan(last.halfFovRad));
    set("uAspect", width / height);
    set("uPix", (2 * last.halfFovRad) / height);
    set("uBeacon", last.beaconRad);
    renderer.render(scene, camera);
  };

  return {
    setTable(tx) {
      for (const t of textures) t.dispose();
      textures = [texture(tx.thisLnAlpha), texture(tx.otherSweep)];
      set("uThis", textures[0]);
      set("uOther", textures[1]);
      set("uN", tx.thisLnAlpha.length);
      set("uThisMin", tx.thisUMin);
      set("uThisMax", tx.thisUMax);
      set("uOtherMin", tx.otherUMin);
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
      for (const t of textures) t.dispose();
      geometry.dispose();
      material.dispose();
      renderer.dispose();
      // Release the context at once when the canvas has left the document (a route change), as
      // relativity/lensRenderer.ts does; a StrictMode remount keeps the canvas and its context.
      if (!canvas.isConnected) renderer.forceContextLoss();
    },
  };
}
