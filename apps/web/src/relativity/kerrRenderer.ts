// Colours the kerrImage grid (TASK-0082, docs/contracts/kerr-image-v1.md "View"). Pure functions
// with no DOM, so tests/e2e/relativity-unit.mjs runs them in Node. Erasable TypeScript only.
// PHYSICS (Rust, kerr_ray): which pixels are captured, hit the disk or escape; the disk radius r,
//   the redshift g = ν_obs/ν_emit and the escaped ray's sky direction (θ∞, φ∞).
// ILLUSTRATIVE: the disk colour and brightness. Brightness is g⁴ times the shape of an ideal thin
//   disk's emission, (1 − √(r_in/r)) / r³, and colour follows g · (that shape)^¼ on a warm-to-white
//   ramp. Neither is a model of any real disk's spectrum.
// ART: the background sky, a procedural latitude/longitude grid on the sky at infinity with
//   hashed stars, so the lensing distortion is visible.
// Drawn once per reply; there is no animation.

export const OUTCOME = { escaped: 0, captured: 1, disk: 2 } as const;

export type KerrImageStats = {
  size: number;
  /** Half-width of the field of view in GM/c². */
  fovUnits: number;
  counts: { escaped: number; captured: number; disk: number; noOrbit: number; failed: number };
  /** Extent of the captured pixels in GM/c², pixel edges included; null when none are captured. */
  shadow: { left: number; right: number; bottom: number; top: number } | null;
  /** Disk pixels with α < 0 and α > 0: mean illustrative brightness and the g range. */
  diskLeft: DiskSide;
  diskRight: DiskSide;
  /** Disk pixels whose light crossed the equatorial plane at least once before the hit. */
  higherOrder: number;
};

export type DiskSide = { pixels: number; meanBrightness: number; gMin: number; gMax: number };

const FAILED_RGB = [255, 0, 255] as const;
/** Disk pixels with no circular orbit (g = NaN): a flat mid grey, unlike any disk colour. */
const NO_ORBIT_RGB = [96, 96, 96] as const;
const SKY_RGB = [6, 8, 16] as const;
const GRID_RGB = [58, 74, 104] as const;
const EQUATOR_RGB = [120, 150, 200] as const;
const DEG = Math.PI / 180;

/** Ideal thin-disk emission shape, peak-normalised to 1 at r = (49/36) r_in. */
function diskShape(rUnits: number, inUnits: number): number {
  if (!(rUnits > inUnits)) return 0;
  const f = (r: number) => (1 - Math.sqrt(inUnits / r)) / (r * r * r);
  return f(rUnits) / f((49 / 36) * inUnits);
}

/** Warm-to-white ramp for t from about 0.2 (dull red) to 1.4 (blue-white). */
function ramp(t: number): [number, number, number] {
  const stops: [number, [number, number, number]][] = [
    [0.2, [120, 20, 0]],
    [0.5, [230, 90, 10]],
    [0.8, [255, 190, 90]],
    [1.05, [255, 245, 225]],
    [1.4, [190, 215, 255]],
  ];
  const first = stops[0] as [number, [number, number, number]];
  const last = stops[stops.length - 1] as [number, [number, number, number]];
  if (t <= first[0]) return first[1];
  if (t >= last[0]) return last[1];
  for (let i = 1; i < stops.length; i += 1) {
    const [t1, c1] = stops[i] as [number, [number, number, number]];
    const [t0, c0] = stops[i - 1] as [number, [number, number, number]];
    if (t <= t1) {
      const u = (t - t0) / (t1 - t0);
      return [
        c0[0] + u * (c1[0] - c0[0]),
        c0[1] + u * (c1[1] - c0[1]),
        c0[2] + u * (c1[2] - c0[2]),
      ];
    }
  }
  return last[1];
}

/** Integer hash in [0, 1) of a sky cell. */
function hash2(i: number, j: number): number {
  let h = (i * 374_761_393 + j * 668_265_263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1_274_126_177);
  return ((h ^ (h >>> 16)) >>> 0) / 4_294_967_296;
}

/** Art sky colour for a direction at infinity. */
function sky(theta: number, phi: number, pixelRad: number): readonly number[] {
  const width = Math.max(0.6 * DEG, pixelRad);
  const dTheta = Math.abs(theta - Math.round(theta / (15 * DEG)) * 15 * DEG);
  const dPhi = Math.abs(phi - Math.round(phi / (15 * DEG)) * 15 * DEG) * Math.sin(theta);
  if (Math.abs(theta - Math.PI / 2) < width) return EQUATOR_RGB;
  if (dTheta < width / 2 || dPhi < width / 2) return GRID_RGB;
  // Stars: about one cell in 120, cells ~0.5° in θ and 0.5°/sin θ in φ.
  const i = Math.floor(theta / (0.5 * DEG));
  const j = Math.floor((phi * Math.max(Math.sin(theta), 0.05)) / (0.5 * DEG));
  const h = hash2(i, j);
  if (h > 0.992) {
    const v = 140 + 115 * ((h - 0.992) / 0.008);
    return [v, v, Math.min(255, v + 20)];
  }
  return SKY_RGB;
}

/** RGBA pixels for a canvas of size × size, plus the statistics the text alternative needs. */
export function paintKerrImage(
  fields: Float32Array,
  size: number,
  fovUnits: number,
  diskInUnits: number,
  /** GM/c² in metres: the grid's disk radii are in metres (contract), the shape uses GM/c². */
  unitM: number,
): { rgba: Uint8ClampedArray; stats: KerrImageStats } {
  const rgba = new Uint8ClampedArray(size * size * 4);
  const pixel = (2 * fovUnits) / size;
  const pixelRad = Math.min(0.05, pixel / 30);
  const counts = { escaped: 0, captured: 0, disk: 0, noOrbit: 0, failed: 0 };
  const side = (): DiskSide => ({
    pixels: 0,
    meanBrightness: 0,
    gMin: Number.POSITIVE_INFINITY,
    gMax: Number.NEGATIVE_INFINITY,
  });
  const diskLeft = side();
  const diskRight = side();
  let left = Number.POSITIVE_INFINITY;
  let right = Number.NEGATIVE_INFINITY;
  let bottom = Number.POSITIVE_INFINITY;
  let top = Number.NEGATIVE_INFINITY;
  let higherOrder = 0;
  for (let row = 0; row < size; row += 1) {
    const beta = fovUnits - (row + 0.5) * pixel;
    for (let col = 0; col < size; col += 1) {
      const alpha = -fovUnits + (col + 0.5) * pixel;
      const at = (row * size + col) * 4;
      const outcome = fields[at] ?? Number.NaN;
      const a = fields[at + 1] ?? Number.NaN;
      const b = fields[at + 2] ?? Number.NaN;
      const crossings = fields[at + 3] ?? Number.NaN;
      let rgb: readonly number[] = FAILED_RGB;
      if (outcome === OUTCOME.captured) {
        rgb = [0, 0, 0];
        counts.captured += 1;
        left = Math.min(left, alpha - pixel / 2);
        right = Math.max(right, alpha + pixel / 2);
        bottom = Math.min(bottom, beta - pixel / 2);
        top = Math.max(top, beta + pixel / 2);
      } else if (outcome === OUTCOME.escaped && Number.isFinite(a) && Number.isFinite(b)) {
        rgb = sky(a, b, pixelRad);
        counts.escaped += 1;
      } else if (outcome === OUTCOME.disk && Number.isFinite(a) && Number.isFinite(b) && b > 0) {
        const shape = diskShape(a / unitM, diskInUnits);
        const brightness = 1 - Math.exp(-2.2 * b ** 4 * shape);
        const c = ramp(b * shape ** 0.25);
        rgb = [c[0] * brightness, c[1] * brightness, c[2] * brightness];
        counts.disk += 1;
        if (alpha !== 0) {
          const s = alpha < 0 ? diskLeft : diskRight;
          s.pixels += 1;
          s.meanBrightness += brightness;
          s.gMin = Math.min(s.gMin, b);
          s.gMax = Math.max(s.gMax, b);
        }
      } else if (outcome === OUTCOME.disk && Number.isFinite(a) && Number.isNaN(b)) {
        // Disk hit inside the prograde photon orbit: no circular orbit, so no g (contract).
        rgb = NO_ORBIT_RGB;
        counts.noOrbit += 1;
      } else {
        counts.failed += 1;
      }
      if (outcome === OUTCOME.disk && crossings >= 1) higherOrder += 1;
      rgba[at] = rgb[0] ?? 0;
      rgba[at + 1] = rgb[1] ?? 0;
      rgba[at + 2] = rgb[2] ?? 0;
      rgba[at + 3] = 255;
    }
  }
  for (const s of [diskLeft, diskRight]) if (s.pixels > 0) s.meanBrightness /= s.pixels;
  const shadow = counts.captured > 0 ? { left, right, bottom, top } : null;
  return {
    rgba,
    stats: { size, fovUnits, counts, shadow, diskLeft, diskRight, higherOrder },
  };
}

const n = (x: number, digits = 3) => String(Number(x.toPrecision(digits)));

/**
 * The image in words: the shadow's position and asymmetry, and which side of the disk is brighter.
 * Brighter means a mean brightness at least 15% above the other side's.
 */
export function describeKerrImage(s: KerrImageStats): string {
  const out: string[] = [];
  const res = `${s.size} × ${s.size} pixels of ${n((2 * s.fovUnits) / s.size, 2)} GM/c²`;
  if (s.shadow === null) {
    out.push(`No ray in this ${n(2 * s.fovUnits)} GM/c² view falls into the hole (${res}).`);
  } else {
    const { left, right, bottom, top } = s.shadow;
    const centre = (left + right) / 2;
    const shift =
      Math.abs(centre) < (2 * s.fovUnits) / s.size
        ? "centred on the hole"
        : `its centre ${n(Math.abs(centre))} GM/c² to the ${centre > 0 ? "right" : "left"}`;
    out.push(
      `The black shadow spans ${n(right - left)} GM/c² across and ${n(top - bottom)} GM/c² up, ` +
        `${shift} (measured on ${res}${s.counts.disk > 0 ? ", where the disk does not cover it" : ""}).`,
    );
    if (Math.abs(centre) >= (2 * s.fovUnits) / s.size) {
      const flatSide = centre > 0 ? "left" : "right";
      out.push(
        `It reaches only ${n(Math.abs(centre > 0 ? left : right))} GM/c² on the ${flatSide}, where ` +
          `light orbits with the spin, against ${n(Math.abs(centre > 0 ? right : left))} GM/c² on ` +
          `the other side.`,
      );
    }
  }
  const L = s.diskLeft;
  const R = s.diskRight;
  if (L.pixels + R.pixels === 0) {
    out.push("No disk is in view.");
  } else if (L.pixels === 0 || R.pixels === 0) {
    out.push("The disk is seen on one side only.");
  } else {
    const ratio = L.meanBrightness / R.meanBrightness;
    if (ratio >= 1.15 || ratio <= 1 / 1.15) {
      const [hi, lo, hiName, loName] =
        ratio > 1 ? [L, R, "left", "right"] : [R, L, "right", "left"];
      out.push(
        `The disk is brighter on the ${hiName}, ${n(Math.max(ratio, 1 / ratio), 2)} times on ` +
          `average: there its gas comes towards you, so its light is blueshifted (g up to ` +
          `${n(hi.gMax)}) and beamed. On the ${loName} the gas moves away (g down to ${n(lo.gMin)}).`,
      );
    } else {
      out.push(
        `The disk looks about equally bright on both sides (g from ${n(Math.min(L.gMin, R.gMin))} ` +
          `to ${n(Math.max(L.gMax, R.gMax))}): seen near the spin axis its gas moves across your ` +
          `line of sight, not towards you.`,
      );
    }
  }
  if (s.higherOrder > 0) {
    out.push(
      `${s.higherOrder} disk pixels are secondary images: their light crossed the equatorial plane before reaching the disk, which makes the thin bright rings hugging the shadow.`,
    );
  }
  if (s.counts.noOrbit > 0) {
    out.push(
      `${s.counts.noOrbit} disk pixels lie where no circular orbit exists (inside the prograde photon orbit), so they have no redshift and are shown in grey.`,
    );
  }
  if (s.counts.failed > 0) {
    out.push(`${s.counts.failed} pixels could not be traced and are shown in magenta.`);
  }
  return out.join(" ");
}
