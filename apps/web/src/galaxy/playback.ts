// TASK-0104 (WALKTHROUGH-0100 M5): how fast Play shows the run, and how far the camera stands
// back. Presentation only: the run always advances in whole steps of its own time step, so neither
// the speed nor slow motion changes the computed result.

/** At Normal speed the whole run plays in this many seconds. */
export const PLAY_SECONDS = 25;

export const SPEEDS = [
  { id: "slow", label: "Slow", factor: 0.25 },
  { id: "normal", label: "Normal", factor: 1 },
  { id: "fast", label: "Fast", factor: 2 },
] as const;
export type SpeedId = (typeof SPEEDS)[number]["id"];

/** Slow motion applies within this many Myr either side of the predicted first pericentre. */
export const SLOW_WINDOW_MYR = 200;
export const SLOW_FACTOR = 1 / 3;

/** Simulated Myr shown per real second, and whether slow motion is in effect at `tMyr`. */
export function playbackRate(o: {
  endMyr: number;
  factor: number;
  slowNear: boolean;
  tMyr: number;
  periMyr: number;
}): { myrPerS: number; slowed: boolean } {
  const base = (o.endMyr / PLAY_SECONDS) * o.factor;
  const slowed = o.slowNear && Math.abs(o.tMyr - o.periMyr) <= SLOW_WINDOW_MYR;
  return { myrPerS: slowed ? base * SLOW_FACTOR : base, slowed };
}

/** Camera distance (kpc) that shows both disks: 8 disk radii, or 1.6 × the separation. */
export const cameraFitKpc = (diskRKpc: number, separationKpc: number) =>
  Math.round(Math.max(8 * diskRKpc, 1.6 * separationKpc));
