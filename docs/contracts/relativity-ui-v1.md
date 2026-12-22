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

## Kerr image note (TASK-0082, appended 2026-12-22)
Additive: `RelEngine` gains `kerrImage(gm, spin, inclinationRad, diskInM, diskOutM, size, fovM): Promise<KerrImage>`, the worker message of docs/contracts/kerr-image-v1.md. `KerrImage` is `{ size, fovM, fields: Float32Array }` (fields transferred); `KERR_IMAGE` (sizes 32–512, coarse 64, fine 256, |α|, |β| ≤ 1e3 GM/c²), `pixelAlpha`/`pixelBeta`, `SUPERSEDED` and `NO_KERR_RAY` live in `relativity/worker.ts` and are re-exported by `engine.ts`. Pixels are cell-centred: column j is at α = −fovM + (j + ½)·2fovM/size, row 0 is the top (β = fovM − ½·2fovM/size). Page limits match `kerr` (spin ≤ 0.998, inclination 0–π/2); the disk must start outside the outer horizon (`diskOutM = 0` means no disk); anything else rejects with a sentence. The worker traces in row slices and yields between them, so other requests are answered meanwhile and a newer `kerrImage` makes an older one still tracing reject with `SUPERSEDED`. `kerr_ray` is looked up on the first `kerrImage` request, so a wasm-v1.14 lab.wasm fails only the image, with `NO_KERR_RAY`. Tests inject a mock `kerr_ray` through `createRelRuntime`'s `load`; none ships. No other v1 signature changes.
