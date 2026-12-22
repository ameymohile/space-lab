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
