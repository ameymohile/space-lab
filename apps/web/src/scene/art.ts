import { CanvasTexture, ShaderMaterial, SRGBColorSpace, Vector3 } from "three";
import type { BodyKind } from "../model";

// ART, NOT DATA. Every color, texture, glow and star in this file is illustrative.
// None of it is measured or derived from the catalog, and nothing here feeds the model.
const surfaces: Record<string, [number, number, number]> = {
  Mercury: [0.73, 0.67, 0.59],
  Venus: [1.0, 0.73, 0.35],
  Earth: [0.11, 0.52, 0.87],
  Mars: [0.96, 0.38, 0.21],
  Jupiter: [0.86, 0.7, 0.52],
  Saturn: [0.93, 0.82, 0.58],
  Uranus: [0.6, 0.86, 0.9],
  Neptune: [0.33, 0.52, 0.96],
  Moon: [0.7, 0.7, 0.7],
  Pluto: [0.85, 0.74, 0.62],
};

/**
 * How a body is drawn, from its kind (scale.ts kindOf: the wasm-v1.3 kind, or index 0 = star
 * without it). Stars and black holes keep their look when generated; other generated bodies
 * get the generic banded look.
 */
export type Look = "star" | "blackHole" | "planet" | "generated";

export function lookOf(kind: BodyKind, generated: boolean): Look {
  if (kind === "star" || kind === "blackHole") return kind;
  return generated ? "generated" : "planet";
}

// Generated (user-added) bodies get a generic look that is not color-only: a banded
// surface, a dashed reference guide and a diamond marker with a "generated" label.
// Dash and gap lengths are CSS px, so the pattern looks the same at every zoom.
export const generatedStyle = { dashSize: 16, gapSize: 12, marker: "diamond" } as const;
const generic: [number, number, number] = [0.72, 0.62, 0.95];
const fallback: [number, number, number] = [0.56, 0.87, 0.78];

/** Trail tint: the surface pigment mixed toward white so a thin line stays legible. Art. */
export function trailTint(
  name: string,
  look: Look,
  starColour?: readonly number[],
): [number, number, number] {
  const pigment =
    look === "star" && starColour
      ? (starColour as [number, number, number])
      : look === "generated"
        ? generic
        : (surfaces[name] ?? fallback);
  return [0.45 + 0.55 * pigment[0], 0.45 + 0.55 * pigment[1], 0.45 + 0.55 * pigment[2]];
}

/**
 * Surface shader. `starColour` (sRGB, from blackbody.ts) tints a star; without it a star keeps
 * the original fixed orange-to-white plasma. A black hole is a flat dark disc (its rim is the
 * halo, see blackHoleRing).
 */
export function surface(name: string, look: Look, starColour?: readonly number[]) {
  const pigment =
    look === "star" && starColour
      ? (starColour as [number, number, number])
      : look === "generated"
        ? generic
        : (surfaces[name] ?? fallback);
  const kind =
    look === "star"
      ? starColour
        ? "TINTED"
        : "STAR"
      : look === "blackHole"
        ? "HOLE"
        : look === "generated"
          ? "BANDED"
          : name === "Earth"
            ? "OCEAN"
            : "ROCK";
  return new ShaderMaterial({
    uniforms: {
      pigment: { value: new Vector3(...pigment) },
      toSun: { value: new Vector3() },
    },
    defines: { [kind]: 1 },
    vertexShader: `
      varying vec3 sphere;
      void main() {
        sphere = normal;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `
      varying vec3 sphere;
      uniform vec3 pigment, toSun;
      float hash(vec3 p) {
        p = fract(p * vec3(.1031, .11369, .13787));
        return fract(dot(p, p.yzx + 19.19));
      }
      float noise(vec3 p) {
        vec3 a = floor(p), f = smoothstep(0., 1., fract(p));
        vec3 x = vec3(1.,0.,0.), y = x.zxy, z = x.yzx;
        return mix(
          mix(mix(hash(a), hash(a+x), f.x), mix(hash(a+y),hash(a+y+x),f.x), f.y),
          mix(mix(hash(a+z), hash(a+z+x), f.x), mix(hash(a+z+y),hash(a+z+y+x),f.x), f.y),
          f.z);
      }
      void main() {
        vec3 n = normalize(sphere);
        float rim = 1. - max(dot(n, vec3(viewMatrix[0].z,viewMatrix[1].z,viewMatrix[2].z)), 0.);
        float terrain = .55*noise(n*4.) + .3*noise(n*11.) + .15*noise(n*29.);
        #ifdef STAR
          float plasma = terrain + .26*noise(n*56.) - .31*rim;
          vec3 rgb = mix(vec3(1.,.35,.03), vec3(1.,1.,.88), smoothstep(.18,.9,plasma));
          rgb += vec3(.1,.28,.06)*pow(rim,4.);
        #elif defined(TINTED)
          // Approximate perceived colour from T_eff, with art granulation and limb darkening.
          float plasma = terrain + .26*noise(n*56.) - .31*rim;
          vec3 rgb = pigment * (.72 + .38*smoothstep(.18,.9,plasma));
          rgb = mix(rgb, vec3(1.), .22*smoothstep(.45,.9,plasma));
          rgb *= 1. - .35*pow(rim,3.);
        #elif defined(HOLE)
          // Not a surface: the dark disc stands in for the shadow. Illustration only.
          vec3 rgb = vec3(.004,.004,.006) + vec3(.05,.035,.02)*pow(rim,6.);
        #else
          vec3 rgb = pigment * (.42 + terrain);
          #ifdef BANDED
            // Latitude bands mark a generated body by pattern as well as hue.
            rgb *= .62 + .38*step(.5, fract(n.z*3.5));
          #endif
          #ifdef OCEAN
            rgb = mix(rgb, vec3(.46,.69,.45), smoothstep(.51,.56,terrain));
            float cloud = noise(n*vec3(9.,9.,18.)+terrain);
            rgb = mix(rgb, vec3(.94,.98,1.), smoothstep(.57,.8,cloud));
          #endif
          // Soft fill keeps the far side identifiable in the diagram.
          float light = dot(n,toSun);
          rgb *= .22 + .93*smoothstep(-.3,.83,light);
          rgb += (.14 + .72*max(light,0.))*pigment*rim*rim;
        #endif
        gl_FragColor = vec4(rgb, 1.);
      }`,
  });
}

export function starField() {
  const tile = document.createElement("canvas");
  tile.width = 1920;
  tile.height = 1200;
  const ctx = tile.getContext("2d");
  if (!ctx) throw new Error("Background canvas unavailable");
  const dusk = ctx.createRadialGradient(960, 600, 0, 960, 600, 1100);
  dusk.addColorStop(0, "#121b2b");
  dusk.addColorStop(1, "#060911");
  ctx.fillStyle = dusk;
  ctx.fillRect(0, 0, tile.width, tile.height);

  // Fixed seed avoids flicker when remounting. Stars are illustrative.
  let seed = 392;
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  }
  for (let i = 0; i < 2400; i++) {
    const intensity = random() ** 4;
    ctx.fillStyle = random() < 0.8 ? "#c1d6ff" : "#ffe2b8";
    ctx.globalAlpha = 0.15 + 0.65 * intensity;
    ctx.beginPath();
    ctx.arc(random() * tile.width, random() * tile.height, 0.55 + intensity, 0, Math.PI * 2);
    ctx.fill();
  }
  const texture = new CanvasTexture(tile);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

/**
 * Corona billboard (10 x 10 plane scaled by the marker, so it follows the marker size). With
 * `tint` it takes the star's approximate colour; without it, the original orange glow.
 */
export function corona(tint?: readonly number[]) {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { tint: { value: new Vector3(...(tint ?? [1, 0.6, 0.2])) } },
    defines: tint ? { TINTED: 1 } : {},
    vertexShader: `
      varying vec2 offset;
      void main() {
        offset = uv*2.-1.;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
      }`,
    fragmentShader: `
      varying vec2 offset;
      uniform vec3 tint;
      void main() {
        float r = length(offset);
        float d = max(0., r-.2);
        float ray = sin(atan(offset.y,offset.x)*53.);
        float a = (.68*exp(-37.*d) + .4*exp(-6.*d))*(.97+.03*ray);
        #ifdef TINTED
          vec3 rgb = mix(tint, vec3(1.), .35*exp(-24.*d));
        #else
          vec3 rgb = vec3(1.,.47+.32*exp(-24.*d),.12);
        #endif
        gl_FragColor = vec4(rgb,a*(1.-smoothstep(.7,1.,r)));
      }`,
  });
}

/**
 * ILLUSTRATION, NOT SIMULATED: a thin bright ring hugging the black hole's dark disc, in the
 * spirit of a photon ring. No lensing, no accretion disc. Same billboard as corona(): the disc
 * edge is at offset radius 0.2, so the ring follows the marker size.
 */
export function blackHoleRing() {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    vertexShader: `
      varying vec2 offset;
      void main() {
        offset = uv*2.-1.;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
      }`,
    fragmentShader: `
      varying vec2 offset;
      void main() {
        float r = length(offset);
        float w = max(fwidth(r), .004);
        float ring = exp(-.5*pow((r-.212)/(1.6*w),2.));
        float halo = .35*exp(-60.*max(0.,r-.2));
        float a = max(ring, halo*step(.2,r));
        gl_FragColor = vec4(mix(vec3(1.,.72,.45), vec3(1.,.95,.88), ring), a);
      }`,
  });
}
