// Geometry helpers for the wormhole lensing view (TASK-0059). No wormhole formulas live here
// (ADR-0003): the deflection, the observer's areal radius and the throat size come from the
// engine. What is here: the local-angle relation b = r sin θ of a static observer (exact in this
// static, spherically symmetric metric) and the table packing for the shader.
// Erasable TypeScript only, so tests/e2e/wormhole-unit.mjs can import it in Node.
import type { WormholeTable } from "./worker";

/**
 * Angular radius of the throat for a static observer at areal radius r: rays inside it have
 * |b| = r sin θ < b₀ and cross to the other side. Exact for the Ellis metric (the observer sees
 * the throat's light ring at sin θ = b₀/r).
 */
export function apparentThroatRad(b0M: number, observerRadiusM: number): number {
  if (!(b0M > 0 && observerRadiusM >= b0M && Number.isFinite(observerRadiusM))) {
    return Number.NaN;
  }
  return Math.asin(b0M / observerRadiusM);
}

/** Half the vertical field of view: the throat fills about 40% of the height, at most 60°. */
export function halfFov(throatRad: number): number {
  return Math.min((60 * Math.PI) / 180, 2.5 * throatRad);
}

export type LensTextures = {
  /** ln α on this side, at u = ln(q − 1) uniform from thisUMin to thisUMax. */
  thisLnAlpha: Float32Array;
  thisUMin: number;
  thisUMax: number;
  /** Azimuth swept on the other side, at u = ln(1 − q) uniform from otherUMin to 0. */
  otherSweep: Float32Array;
  otherUMin: number;
};

/** Packs an engine table for the shader. Throws a readable Error on a malformed table. */
export function lensTextures(t: WormholeTable): LensTextures {
  const n = t.thisQ.length;
  if (n < 2 || t.otherQ.length !== n) throw new Error("The deflection table is malformed.");
  const thisLnAlpha = new Float32Array(n);
  const otherSweep = new Float32Array(n);
  for (let i = 0; i < n; i += 1) {
    const a = t.thisAlphaRad[i] ?? Number.NaN;
    const s = t.otherSweepRad[i] ?? Number.NaN;
    if (!(a > 0 && Number.isFinite(s) && s >= 0)) {
      throw new Error("The deflection table has an invalid entry.");
    }
    thisLnAlpha[i] = Math.log(a);
    otherSweep[i] = s;
  }
  return {
    thisLnAlpha,
    thisUMin: Math.log((t.thisQ[0] ?? Number.NaN) - 1),
    thisUMax: Math.log((t.thisQ[n - 1] ?? Number.NaN) - 1),
    otherSweep,
    otherUMin: Math.log(1 - (t.otherQ[0] ?? Number.NaN)),
  };
}

/** Linear interpolation of α (this side) in u = ln(q − 1), as the shader does in ln α. */
export function alphaAt(tx: LensTextures, q: number): number {
  const n = tx.thisLnAlpha.length;
  const u = Math.log(q - 1);
  if (!(u >= tx.thisUMin)) return Number.NaN;
  if (u >= tx.thisUMax) return Math.PI / (4 * q * q);
  const x = ((u - tx.thisUMin) / (tx.thisUMax - tx.thisUMin)) * (n - 1);
  const i = Math.min(n - 2, Math.floor(x));
  const a0 = tx.thisLnAlpha[i] ?? Number.NaN;
  const a1 = tx.thisLnAlpha[i + 1] ?? Number.NaN;
  return Math.exp(a0 + (a1 - a0) * (x - i));
}

/** Linear interpolation of the sweep (other side) in u = ln(1 − q), as the shader does. */
export function sweepAt(tx: LensTextures, q: number): number {
  const n = tx.otherSweep.length;
  const u = Math.log(1 - q);
  if (!(u >= tx.otherUMin) || q < 0) return Number.NaN;
  const x = Math.min(n - 1, ((u - tx.otherUMin) / -tx.otherUMin) * (n - 1));
  const i = Math.min(n - 2, Math.floor(x));
  const s0 = tx.otherSweep[i] ?? Number.NaN;
  const s1 = tx.otherSweep[i + 1] ?? Number.NaN;
  return s0 + (s1 - s0) * (x - i);
}
