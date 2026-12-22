import {
  DataTexture,
  LinearFilter,
  Mesh,
  OrthographicCamera,
  PlaneGeometry,
  RGBAFormat,
  Scene,
  ShaderMaterial,
  UnsignedByteType,
  WebGLRenderer,
} from "three";
import { blackbodyRgb, TEFF_RANGE_K } from "../scene/blackbody";
import { GLSL_SR } from "./mirror";

// "Near light speed" view (TASK-0042, ADR-0003). The observer moves at β towards −z through a
// starfield at rest.
// PHYSICS (GLSL_SR mirrors, gate-checked in TS against lab.wasm; f32 here, so β ≤ 0.999):
//   screen direction θ′ (observer frame) → rest-frame direction cos θ = aberrationCos(−β, cos θ′);
//   Doppler D = doppler(β, cos θ′) (RELATIVITY.md, "Angles"); a blackbody at T is seen as a
//   blackbody at D·T; a point star's bolometric flux scales by D² (RELATIVITY.md).
// ART: star positions and rest temperatures (3000 to 12000 K) are procedural.
// Colour: scene/blackbody.ts (approximate perceived colour), clamped to 1000 to 40000 K.
// Drawn only when an input changes: no animation loop.

const T_MIN = TEFF_RANGE_K[0];
const T_MAX = TEFF_RANGE_K[1];
const LUT = 256;

const vertex = /* glsl */ `
varying vec2 vNdc;
void main() {
  vNdc = position.xy;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

const fragment = /* glsl */ `
precision highp float;
varying vec2 vNdc;
uniform sampler2D uColour;
uniform float uBeta;
uniform float uTanHalf;
uniform float uAspect;
uniform float uPix;
uniform float uBehind;
${GLSL_SR}

float hash13(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}

vec3 blackbody(float t) {
  float x = clamp(log(t / ${T_MIN.toFixed(1)}) / log(${(T_MAX / T_MIN).toFixed(1)}), 0.0, 1.0);
  return texture(uColour, vec2(x, 0.5)).rgb;
}

// One layer of point stars; w is the rest-frame angular width of a drawn point.
vec3 stars(vec3 dir, float scale, float density, float w, float D) {
  vec3 c = floor(dir * scale);
  float h = hash13(c);
  if (h < 1.0 - density) return vec3(0.0);
  vec3 star = normalize((c + vec3(hash13(c + 1.7), hash13(c + 7.3), hash13(c + 3.1))) / scale);
  float d = length(dir - star);
  float b = (h - (1.0 - density)) / density;
  float tRest = mix(3000.0, 12000.0, hash13(c + 5.3));
  float flux = (0.25 + 0.75 * b) * D * D;
  return blackbody(D * tRest) * flux * exp(-(d * d) / (w * w));
}

void main() {
  vec3 v = vec3(0.0, 0.0, -1.0);
  vec3 dObs = normalize(vec3(vNdc.x * uAspect * uTanHalf, vNdc.y * uTanHalf, -1.0));
  if (uBehind > 0.5) dObs = vec3(-dObs.x, dObs.y, -dObs.z);
  float cObs = dot(dObs, v);
  float cRest = relAberrationCos(-uBeta, cObs);
  float D = relDoppler(uBeta, cObs);
  vec3 perp = dObs - cObs * v;
  vec3 e = length(perp) > 1e-6 ? normalize(perp) : vec3(1.0, 0.0, 0.0);
  vec3 dRest = cRest * v + sqrt(max(0.0, 1.0 - cRest * cRest)) * e;
  float w = max(1.2 * uPix * D, 1e-6);
  vec3 col = vec3(0.004, 0.006, 0.012);
  col += stars(dRest, 40.0, 0.35, w, D);
  col += 0.6 * stars(dRest, 160.0, 0.12, w, D);
  gl_FragColor = vec4(col / (1.0 + col), 1.0);
}`;

export type SpeedRenderer = {
  render(beta: number, behind: boolean): void;
  resize(width: number, height: number): void;
  dispose(): void;
};

/** Half vertical field of view of the view, rad (90° tall). */
export const SPEED_HALF_FOV = Math.PI / 4;

export function createSpeedRenderer(canvas: HTMLCanvasElement): SpeedRenderer {
  const renderer = new WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  const lut = new Uint8Array(LUT * 4);
  for (let i = 0; i < LUT; i++) {
    const t = T_MIN * (T_MAX / T_MIN) ** (i / (LUT - 1));
    const [r, g, b] = blackbodyRgb(t) ?? [1, 1, 1];
    lut.set([Math.round(r * 255), Math.round(g * 255), Math.round(b * 255), 255], i * 4);
  }
  const colour = new DataTexture(lut, LUT, 1, RGBAFormat, UnsignedByteType);
  colour.minFilter = LinearFilter;
  colour.magFilter = LinearFilter;
  colour.needsUpdate = true;
  const material = new ShaderMaterial({
    vertexShader: vertex,
    fragmentShader: fragment,
    uniforms: {
      uColour: { value: colour },
      uBeta: { value: 0 },
      uTanHalf: { value: Math.tan(SPEED_HALF_FOV) },
      uAspect: { value: 1 },
      uPix: { value: 0.001 },
      uBehind: { value: 0 },
    },
    depthTest: false,
    depthWrite: false,
  });
  const geometry = new PlaneGeometry(2, 2);
  const scene = new Scene();
  scene.add(new Mesh(geometry, material));
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const u = material.uniforms as Record<string, { value: unknown }>;
  const set = (k: string, v: unknown) => {
    const slot = u[k];
    if (slot) slot.value = v;
  };
  let width = 1;
  let height = 1;
  let last: { beta: number; behind: boolean } | null = null;
  const draw = () => {
    if (!last) return;
    // GLSL_SR is f32: keep β inside the range the UI states (0 to 0.999).
    set("uBeta", Math.min(0.999, Math.max(0, last.beta)));
    set("uBehind", last.behind ? 1 : 0);
    set("uAspect", width / height);
    set("uPix", (2 * SPEED_HALF_FOV) / height);
    renderer.render(scene, camera);
  };
  return {
    render(beta, behind) {
      last = { beta, behind };
      draw();
    },
    resize(w, h) {
      width = Math.max(1, Math.round(w));
      height = Math.max(1, Math.round(h));
      renderer.setSize(width, height, false);
      draw();
    },
    dispose() {
      colour.dispose();
      geometry.dispose();
      material.dispose();
      renderer.dispose();
      // Unmounted (the canvas left the document): release the WebGL context now rather than at
      // GC, so route changes do not pile up live contexts. A StrictMode remount keeps it.
      if (!canvas.isConnected) renderer.forceContextLoss();
    },
  };
}
