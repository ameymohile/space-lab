// Pure data-to-sound mapping for orbital sonification (TASK-0017). No Web Audio here, so the
// mapping runs and is tested in Node. Space is silent: every value below is a sonification of
// simulated state, never a recording or a model of real sound. See docs/AUDIO.md.
import type { Snapshot } from "../model";

/** CODATA 2018, as used by the dynamics core (docs/SCIENCE.md). */
export const G = 6.6743e-11;
export const DAY_S = 86_400;
/**
 * Fixed transposition: tone Hz = 2^OCTAVES / period. One octave shift for every body keeps all
 * period ratios as frequency ratios. 33 octaves puts Earth (365.25 d) at about 272 Hz.
 */
export const OCTAVES = 33;
/** Tones outside this band are silenced, not clamped, so no ratio is ever bent. */
export const MIN_HZ = 40;
export const MAX_HZ = 4000;
/** The most voices one sonifier allocates (the central body has none). */
export const MAX_VOICES = 12;
/** Peak sum of all steady tones, before the master bus and limiter. */
export const TONE_HEADROOM = 0.4;
/** Per-voice ceiling, so one or two planets are not loud. */
export const VOICE_MAX = 0.12;
/** Pulses closer together than this in real time are skipped to avoid a buzz at high rates. */
export const MIN_PULSE_GAP_S = 0.12;

/**
 * Two-body (osculating) period in seconds from relative position r and velocity v around a
 * central body with gravitational parameter mu = G (M + m). Vis-viva gives the semi-major axis
 * a = 1 / (2/|r| - |v|^2/mu); T = 2 pi sqrt(a^3 / mu). Returns NaN when unbound or degenerate.
 */
export function keplerPeriodS(
  rx: number,
  ry: number,
  rz: number,
  vx: number,
  vy: number,
  vz: number,
  mu: number,
): number {
  const r = Math.sqrt(rx * rx + ry * ry + rz * rz);
  const v2 = vx * vx + vy * vy + vz * vz;
  if (!(r > 0) || !(mu > 0) || !Number.isFinite(v2)) return Number.NaN;
  const inv = 2 / r - v2 / mu;
  if (!(inv > 0)) return Number.NaN;
  const a = 1 / inv;
  const t = 2 * Math.PI * Math.sqrt((a * a * a) / mu);
  return Number.isFinite(t) ? t : Number.NaN;
}

/** Tone frequency for an orbital period: 2^OCTAVES / T. NaN in, NaN out. */
export function periodToHz(periodS: number, octaves = OCTAVES): number {
  return periodS > 0 ? 2 ** octaves / periodS : Number.NaN;
}

/** True when a frequency is finite and inside the audible band used here. */
export function audible(hz: number): boolean {
  return hz >= MIN_HZ && hz <= MAX_HZ;
}

/**
 * Steady amplitude of one voice: an equal share of the headroom, capped per voice, with a mild
 * tilt (-3 dB per octave above 250 Hz, +1.5 dB per octave below, both bounded) so high tones
 * do not dominate. Returns 0 for inaudible tones.
 */
export function voiceAmplitude(hz: number, voices: number): number {
  if (!audible(hz) || voices < 1) return 0;
  const share = Math.min(VOICE_MAX, TONE_HEADROOM / voices);
  const octavesFrom250 = Math.log2(hz / 250);
  const tilt = octavesFrom250 > 0 ? 2 ** (-0.5 * octavesFrom250) : 2 ** (-0.25 * octavesFrom250);
  return share * Math.min(1.25, Math.max(0.35, tilt));
}

/** Wraps an angle into (-pi, pi]. */
export function wrapAngle(a: number): number {
  const t = 2 * Math.PI;
  let w = a % t;
  if (w <= -Math.PI) w += t;
  else if (w > Math.PI) w -= t;
  return w;
}

/**
 * Unwraps a raw angle change using the advance expected from the period, so sparse snapshots
 * (more than half an orbit apart) still count whole turns. Both arguments in radians.
 */
export function unwrapDelta(rawDelta: number, expected: number): number {
  const w = wrapAngle(rawDelta);
  if (!Number.isFinite(expected)) return w;
  const t = 2 * Math.PI;
  return w + t * Math.round((expected - w) / t);
}

/**
 * Smoothing time constant (seconds, for setTargetAtTime) for pitch and level. Faster runs move
 * the period faster per real second, so the glide shortens with the rate, within 20-150 ms.
 */
export function smoothingTau(daysPerS: number): number {
  if (!(daysPerS > 0)) return 0.15;
  return Math.min(0.15, Math.max(0.02, 0.6 / daysPerS));
}

/**
 * Tracks each body's period and orbit count from successive snapshots, without allocating per
 * update. Index k refers to snapshot body k; the central (most massive) body is excluded.
 * The period is the Kepler period from the current snapshot state relative to the central body.
 * The pulse counter follows the body's actual angle around the central body in its orbital plane.
 */
export type OrbitTracker = {
  /** Reads a snapshot. Returns the number of tracked bodies (snapshot bodies, up to capacity). */
  update(snapshot: Snapshot): number;
  /** Forgets all phases (next update starts fresh). */
  reset(): void;
  readonly capacity: number;
  /** Index of the central body in the last snapshot, or -1. */
  readonly central: number;
  /** Seconds, NaN when unbound or central. */
  readonly periodS: Float64Array;
  /** Tone frequency, NaN when no period. */
  readonly hz: Float64Array;
  /** Unwrapped angle swept since tracking began, radians (sign follows the orbit direction). */
  readonly sweptRad: Float64Array;
  /** Completed orbits since tracking began. */
  readonly orbits: Float64Array;
  /** 1 when the last update completed at least one orbit for this body, else 0. */
  readonly pulse: Uint8Array;
  /** True when the last update reset tracking (body count changed or time ran backwards). */
  readonly restarted: boolean;
};

export function createOrbitTracker(capacity = MAX_VOICES + 1): OrbitTracker {
  const periodS = new Float64Array(capacity);
  const hz = new Float64Array(capacity);
  const angle = new Float64Array(capacity);
  const sweptRad = new Float64Array(capacity);
  const orbits = new Float64Array(capacity);
  const pulse = new Uint8Array(capacity);
  let lastCount = -1;
  let lastElapsed = Number.NaN;
  let central = -1;
  let restarted = false;

  const reset = () => {
    lastCount = -1;
    lastElapsed = Number.NaN;
    sweptRad.fill(0);
    orbits.fill(0);
    angle.fill(Number.NaN);
    pulse.fill(0);
  };
  reset();

  const tracker: OrbitTracker = {
    capacity,
    periodS,
    hz,
    sweptRad,
    orbits,
    pulse,
    get central() {
      return central;
    },
    get restarted() {
      return restarted;
    },
    reset,
    update(snapshot) {
      const bodies = snapshot.bodies;
      const n = Math.min(bodies.length, capacity);
      const dt = snapshot.elapsedS - lastElapsed;
      restarted = n !== lastCount || !(dt >= 0);
      if (restarted) {
        reset();
        lastCount = n;
      }
      lastElapsed = snapshot.elapsedS;
      central = -1;
      let heaviest = -1;
      for (let k = 0; k < bodies.length; k++) {
        const m = (bodies[k] as (typeof bodies)[number]).massKg;
        if (m > heaviest) {
          heaviest = m;
          central = k;
        }
      }
      const c = central >= 0 ? bodies[central] : undefined;
      for (let k = 0; k < n; k++) {
        pulse[k] = 0;
        const b = bodies[k];
        if (!c || !b || k === central) {
          periodS[k] = Number.NaN;
          hz[k] = Number.NaN;
          angle[k] = Number.NaN;
          continue;
        }
        const rx = b.positionM[0] - c.positionM[0];
        const ry = b.positionM[1] - c.positionM[1];
        const rz = b.positionM[2] - c.positionM[2];
        const vx = b.velocityMS[0] - c.velocityMS[0];
        const vy = b.velocityMS[1] - c.velocityMS[1];
        const vz = b.velocityMS[2] - c.velocityMS[2];
        const t = keplerPeriodS(rx, ry, rz, vx, vy, vz, G * (c.massKg + b.massKg));
        periodS[k] = t;
        hz[k] = periodToHz(t);
        // Angle in the orbital plane: project onto the plane normal to h = r x v, measured from
        // a fixed reference so that its rate is the orbital angular speed (positive prograde).
        const hx = ry * vz - rz * vy;
        const hy = rz * vx - rx * vz;
        const hz_ = rx * vy - ry * vx;
        const hn = Math.sqrt(hx * hx + hy * hy + hz_ * hz_);
        if (!(hn > 0) || !Number.isFinite(t)) {
          angle[k] = Number.NaN;
          continue;
        }
        // Reference axes: e1 = projection of x (or y if x is near the normal), e2 = n x e1.
        const nx = hx / hn;
        const ny = hy / hn;
        const nz = hz_ / hn;
        let ax = 1;
        let ay = 0;
        if (Math.abs(nx) > 0.9) {
          ax = 0;
          ay = 1;
        }
        const d = ax * nx + ay * ny;
        let e1x = ax - d * nx;
        let e1y = ay - d * ny;
        let e1z = -d * nz;
        const e1n = Math.sqrt(e1x * e1x + e1y * e1y + e1z * e1z);
        e1x /= e1n;
        e1y /= e1n;
        e1z /= e1n;
        const e2x = ny * e1z - nz * e1y;
        const e2y = nz * e1x - nx * e1z;
        const e2z = nx * e1y - ny * e1x;
        const theta = Math.atan2(rx * e2x + ry * e2y + rz * e2z, rx * e1x + ry * e1y + rz * e1z);
        const prev = angle[k] as number;
        angle[k] = theta;
        if (Number.isNaN(prev) || restarted) continue;
        const delta = unwrapDelta(theta - prev, (2 * Math.PI * dt) / t);
        const before = Math.floor(Math.abs(sweptRad[k] as number) / (2 * Math.PI));
        sweptRad[k] = (sweptRad[k] as number) + delta;
        const after = Math.floor(Math.abs(sweptRad[k] as number) / (2 * Math.PI));
        if (after > before) {
          orbits[k] = (orbits[k] as number) + (after - before);
          pulse[k] = 1;
        }
      }
      return n;
    },
  };
  return tracker;
}
