// Page-side arithmetic for "Galaxy collisions" (TASK-0058). Nothing here advances the model:
// the engine (galaxy-v1, Rust in lab.wasm) owns the state. These helpers only read the frames it
// returns (debris fraction, separation) and give the two-body (Kepler) timing of the centres'
// first pericentre, which the page labels as a prediction.

import { G_KPC_MSUN_MYR, GALAXY_MODEL_LABEL } from "./engine";

/** G in kpc³ M☉⁻¹ Myr⁻² (galaxy-v1; derivation in docs/models/GALAXY.md). */
export const G_KPC = G_KPC_MSUN_MYR;
/** The model label from the contract, shown at all times. */
export const MODEL_LABEL = GALAXY_MODEL_LABEL;

export type Vec3 = readonly [number, number, number];

export type Params = {
  /** Mass of galaxy 1 (M☉). */
  m1: number;
  /** Mass ratio m2 / m1. */
  ratio: number;
  rPeriKpc: number;
  e: number;
  incl1Deg: number;
  incl2Deg: number;
  nPerDisk: number;
  diskRKpc: number;
  softeningKpc: number;
  seed: number;
  /** How long the run continues after the predicted first pericentre (Myr). */
  afterMyr: number;
};

export type PresetId = "prograde" | "retrograde" | "tilted" | "mw-m31";

const BASE = {
  m1: 1e11,
  ratio: 1,
  rPeriKpc: 15,
  e: 1,
  incl1Deg: 0,
  incl2Deg: 0,
  nPerDisk: 2000,
  diskRKpc: 10,
  softeningKpc: 1,
  seed: 1,
  afterMyr: 1500,
} as const satisfies Params;

export const PRESETS: readonly { id: PresetId; label: string; params: Params; note: string }[] = [
  {
    id: "prograde",
    label: "Prograde, in-plane (tidal tails)",
    params: { ...BASE },
    note: "Both disks spin the same way as the orbit, in its plane: the classic Toomre & Toomre case that throws out long tidal tails and bridges.",
  },
  {
    id: "retrograde",
    label: "Retrograde (little damage)",
    params: { ...BASE, incl1Deg: 180, incl2Deg: 180 },
    note: "Both disks spin against the orbit. The tidal pull never stays in step with the stars, so the disks survive nearly intact.",
  },
  {
    id: "tilted",
    label: "Tilted 45°",
    params: { ...BASE, incl1Deg: 45, incl2Deg: 0 },
    note: "Disk 1 is tilted 45° to the orbital plane; disk 2 lies in it. The tilted disk is disturbed less and its debris leaves the plane.",
  },
  {
    id: "mw-m31",
    label: "Milky Way – Andromeda (schematic)",
    params: {
      ...BASE,
      m1: 1e12,
      rPeriKpc: 20,
      e: 0.98,
      diskRKpc: 15,
      softeningKpc: 2,
      afterMyr: 2500,
    },
    note: "Schematic: point masses of 10¹² M☉ each on a bound orbit with a 20 kpc pericentre (e = 0.98). Chosen so the two-body first pericentre from today's separation is about 4 Gyr away. Not a fit to the measured orbit.",
  },
];

export const LIMITS = {
  ratio: { min: 0.1, max: 1 },
  rPeriKpc: { min: 2, max: 100 },
  incl: { min: 0, max: 180 },
  nPerDisk: { min: 100, max: 5000 },
} as const;

/** Today's Milky Way–Andromeda separation: 2.5 million light-years (NASA 2012) ≈ 767 kpc. */
export const MW_M31_TODAY_KPC = (2.5e6 * 0.306_601_394) / 1e3;

export const masses = (p: Params): [number, number] => [p.m1, p.m1 * p.ratio];

/**
 * Time (Myr, ≥ 0) between pericentre and separation r on the two-body conic with pericentre rp,
 * eccentricity e and μ = G(m1 + m2). Kepler's equation for e < 1, Barker's for e = 1 and the
 * hyperbolic form for e > 1. Beyond apocentre (e < 1) it returns half the period.
 */
export function keplerTimeFromPericentre(rKpc: number, rpKpc: number, e: number, mu: number) {
  const r = Math.max(rKpc, rpKpc);
  if (Math.abs(e - 1) < 1e-9) {
    const d = Math.sqrt(r / rpKpc - 1);
    return Math.sqrt((2 * rpKpc ** 3) / mu) * (d + d ** 3 / 3);
  }
  if (e < 1) {
    const a = rpKpc / (1 - e);
    const big = Math.acos(Math.max(-1, Math.min(1, (1 - r / a) / e)));
    return Math.sqrt(a ** 3 / mu) * (big - e * Math.sin(big));
  }
  const a = rpKpc / (e - 1);
  const f = Math.acosh(Math.max(1, (1 + r / a) / e));
  return Math.sqrt(a ** 3 / mu) * (e * Math.sinh(f) - f);
}

export const muOf = (p: Params) => G_KPC * (p.m1 + p.m1 * p.ratio);

/**
 * The fixed time step: 1/64 of the circular period at the inner edge of the heavier galaxy's disk
 * (0.2 disk radii), so the fastest test particles get about 64 steps per orbit.
 */
export function timeStepMyr(p: Params): number {
  const r = 0.2 * p.diskRKpc;
  const m = Math.max(p.m1, p.m1 * p.ratio);
  return (2 * Math.PI * Math.sqrt(r ** 3 / (G_KPC * m))) / 64;
}

export const distance = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/**
 * The fraction of each disk's particles farther than 2 disk radii from their own galaxy's centre
 * ("tidal debris"). positions holds f32 xyz triples, disk 1 first (galaxy-v1).
 */
export function debrisFractions(
  positions: Float32Array,
  centres: readonly [Vec3, Vec3],
  diskRKpc: number,
): [number, number] {
  const n = positions.length / 6;
  const limit2 = (2 * diskRKpc) ** 2;
  const out: [number, number] = [0, 0];
  for (let disk = 0; disk < 2; disk++) {
    const c = centres[disk] as Vec3;
    let far = 0;
    for (let i = disk * n; i < (disk + 1) * n; i++) {
      const dx = (positions[3 * i] as number) - c[0];
      const dy = (positions[3 * i + 1] as number) - c[1];
      const dz = (positions[3 * i + 2] as number) - c[2];
      if (dx * dx + dy * dy + dz * dz > limit2) far++;
    }
    out[disk] = n > 0 ? far / n : 0;
  }
  return out;
}
