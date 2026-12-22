// Mirrors of the closed-form special-relativity exports (docs/contracts/relativity-ui-v1.md,
// ADR-0003). The physics lives in crates/relativity; these twins exist only because a shader
// cannot call lab.wasm per pixel. tests/e2e/relativity-unit.mjs checks each TS twin against the
// rel_* export at 1e-6 relative on seeded points, and a failing check blocks the merge.
// Each function uses the same expression as the Rust code and returns NaN wherever the export
// returns NaN (invalid input or a non-finite result). Erasable TypeScript only, so Node runs it.
//
// Angles (docs/models/RELATIVITY.md, "Adapter (wasm-v1.8)"):
// - aberrationCos(beta, cosTheta): θ is the angle between the observer's velocity and the
//   direction towards the source in the sources' rest frame; returns cos θ′ in the observer frame.
// - doppler(beta, cosTheta): ν_received / ν_emitted, with θ the angle between the relative
//   velocity and the direction towards the source as seen by the receiver (the observer frame,
//   i.e. θ′ above). For a starfield seen from a moving ship: D = doppler(β, aberrationCos(β, cos θ)).

const speedOk = (beta: number): boolean => Number.isFinite(beta) && Math.abs(beta) < 1;
const cosOk = (c: number): boolean => Number.isFinite(c) && Math.abs(c) <= 1;

/** γ = 1/√((1−β)(1+β)) for |β| < 1, else NaN. Mirrors rel_lorentz. */
export function lorentz(beta: number): number {
  if (!speedOk(beta)) return Number.NaN;
  const g = 1 / Math.sqrt((1 - beta) * (1 + beta));
  return Number.isFinite(g) ? g : Number.NaN;
}

/** D = 1/(γ(1 − β cos θ)), θ in the receiver frame. Mirrors rel_doppler. */
export function doppler(beta: number, cosTheta: number): number {
  if (!speedOk(beta) || !cosOk(cosTheta)) return Number.NaN;
  const gamma = 1 / Math.sqrt((1 - beta) * (1 + beta));
  const d = 1 / (gamma * (1 - beta * cosTheta));
  return Number.isFinite(d) && d > 0 ? d : Number.NaN;
}

/** cos θ′ = (cos θ + β)/(1 + β cos θ), clamped to [−1, 1]. Mirrors rel_aberration_cos. */
export function aberrationCos(beta: number, cosTheta: number): number {
  if (!speedOk(beta) || !cosOk(cosTheta)) return Number.NaN;
  const c = Math.min(1, Math.max(-1, (cosTheta + beta) / (1 + beta * cosTheta)));
  return Number.isFinite(c) ? c : Number.NaN;
}

/**
 * GLSL ES 3.00 twins of the functions above, for the relativity shaders. Same expressions, but in
 * 32-bit floats: near |β| → 1 they lose precision, mostly from rounding β itself to float32
 * (δγ/γ ≈ δβ / (2(1 − β))). Measured relative error in γ with β rounded to float32: 4.5e-7 at
 * β = 0.99, 6.5e-6 at 0.998, 6.4e-6 at 0.999 (CODEX-EXPERIENCES-M1c L2); float32 cannot
 * represent β closer to 1 than ~6e-8. There is no input
 * validation in GLSL, so callers must keep |β| < 1 and |cos θ| ≤ 1.
 * The TS twins, not this string, are what the golden gate checks.
 */
export const GLSL_SR = /* glsl */ `
float relLorentz(float beta) {
  return 1.0 / sqrt((1.0 - beta) * (1.0 + beta));
}
float relDoppler(float beta, float cosTheta) {
  return 1.0 / (relLorentz(beta) * (1.0 - beta * cosTheta));
}
float relAberrationCos(float beta, float cosTheta) {
  return clamp((cosTheta + beta) / (1.0 + beta * cosTheta), -1.0, 1.0);
}
`;
