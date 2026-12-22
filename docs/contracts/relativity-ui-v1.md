# Relativity UI interface v1 (accepted 2026-12-22; TASK-0041 provides it, TASK-0042 uses it)
`apps/web/src/relativity/engine.ts` exports:
```ts
export type RelEngine = {
  deflectionTable(rsM: number, samples: number): Promise<{ bOverBc: Float64Array; alphaRad: Float64Array; errorRad: Float64Array }>;
  // b/b_c log-spaced from 1+1e-6 to 1e4 (alpha = +Infinity is never inside the table; below 1 means captured)
  clock(rsM: number, rM: number): Promise<{ staticRate: number; orbitRate: number | null; redshift: number }>;
  tidal(gm: number, rM: number, lengthM: number): Promise<number>;
  spaghettificationRadius(gm: number, lengthM: number, maxAccel: number): Promise<number>;
  landmarks(rsM: number): Promise<{ rsM: number; photonSphereM: number; iscoM: number; criticalBM: number }>;
  dispose(): void;
};
export function createRelEngine(): Promise<RelEngine>; // spawns relativity/worker.ts, loads lab.wasm
```
`apps/web/src/relativity/mirror.ts` exports the pure TS twins `doppler(beta, cosTheta)`, `aberrationCos(beta, cosTheta)` and `lorentz(beta)`, plus the GLSL strings used by the shaders (`GLSL_SR`). Errors reject with a readable message. Nothing here writes Lab state.

## Kerr note (TASK-0076, appended 2026-12-22)
Additive: `RelEngine` gains `kerr(gm, spin, inclinationRad, dragRadiusM, points): Promise<KerrView>` (types and `KERR_LIMITS` in `relativity/worker.ts`, re-exported by `engine.ts`). The worker answers it from the stateless wasm-v1.14 `kerr_*` exports plus `rel_schwarzschild_radius` (the GM/c² unit, `unitM` = r_s / 2) and `rel_critical_b` (the non-spinning comparison shadow). `KerrView` holds, in metres, rad/s or dimensionless: outer and inner horizon, equatorial ergosphere, prograde and retrograde light ring and ISCO, both efficiencies, equatorial ZAMO ω at `dragRadiusM` (`null` at or inside the outer horizon) and the shadow as two `Float64Array`s (α, β, counterclockwise from the right, transferred). The page limits are spin in [0, 0.998] (Thorne), inclination in [0, π/2], `points` an integer 3–16 384 (the page uses 256); anything else, or a NaN from an export, rejects with a sentence. The v1.14 exports are checked on the first `kerr` request, not at `init`, so an older lab.wasm fails only the Kerr section. No other v1 signature changes.
