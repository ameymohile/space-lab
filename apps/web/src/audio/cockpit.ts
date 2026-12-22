// Optional cockpit ambient layer (TASK-0049). Art, not a measurement: space is silent, and no
// spacecraft hum is being reproduced here. A procedural bed of filtered noise and a soft low
// partial, with a slow rumble whose depth follows the simulated rate. Web Audio nodes only, no
// samples. The pure mapping is exported for tests; see docs/AUDIO.md.

/** Rates at and below this (days per second) get the floor depth while running. */
export const RUMBLE_RATE_LO = 1;
/** Rates at and above this (1 Myr per second) get the full depth. */
export const RUMBLE_RATE_HI = 365.25e6;
/** Depth at the lowest running rate, so a running sim always has some rumble. */
export const RUMBLE_FLOOR = 0.15;
/** Low partial of the hum, inside the 40-60 Hz band. */
export const HUM_PARTIAL_HZ = 48;
/** Steady level of the whole layer while running, before the ambient and master buses. */
export const LAYER_LEVEL = 0.6;
/** Peak gain on the (peak-normalised) rumble noise at depth 1, including its slow swell. */
export const RUMBLE_MAX = 1;
/** The rumble swells at this rate (Hz), independent of the simulated rate. */
export const RUMBLE_SWELL_HZ = 0.11;

const HUM_NOISE_LEVEL = 0.16;
const HUM_PARTIAL_LEVEL = 0.07;
const HUM_CUTOFF_HZ = 220;
const RUMBLE_CUTOFF_HZ = 80;
const NOISE_SECONDS = 4;
const RATE_TAU_S = 0.4; // depth glides slowly; the rumble is a background texture
const PAUSE_TAU_S = 0.15;
const RESUME_TAU_S = 0.3;

/**
 * Rumble depth in [0, 1] for a simulated rate in days per second. 0 when paused (rate 0, negative
 * or not finite). Running rates map logarithmically from RUMBLE_FLOOR at RUMBLE_RATE_LO to 1 at
 * RUMBLE_RATE_HI, clamped at both ends, so it is monotonic and bounded.
 */
export function rumbleDepth(daysPerS: number): number {
  if (!(daysPerS > 0) || Number.isNaN(daysPerS)) return 0;
  const u = Math.log(daysPerS / RUMBLE_RATE_LO) / Math.log(RUMBLE_RATE_HI / RUMBLE_RATE_LO);
  const t = Math.min(1, Math.max(0, u));
  return RUMBLE_FLOOR + (1 - RUMBLE_FLOOR) * t;
}

/** Level of the whole layer: LAYER_LEVEL while running, 0 when paused. */
export function cockpitLevel(daysPerS: number): number {
  return daysPerS > 0 ? LAYER_LEVEL : 0;
}

export type CockpitLayer = {
  /** Feeds the simulated rate (days per second, 0 = paused). No allocation per call. */
  setRate(daysPerS: number): void;
  /** Stops the sources and disconnects every node. */
  dispose(): void;
};

/**
 * Builds the layer into `out` (the ambient bus). Starts silent; the first `setRate` with a
 * running rate fades it in. All changes use setTargetAtTime ramps.
 */
export function createCockpitLayer(ctx: BaseAudioContext, out: AudioNode): CockpitLayer {
  // Brown noise (integrated white noise, leaky so it stays centred), generated once. A fixed
  // seed keeps renders reproducible.
  const length = Math.max(1, Math.round(ctx.sampleRate * NOISE_SECONDS));
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let seed = 0x2545f491;
  let y = 0;
  let peak = 1e-9;
  for (let i = 0; i < length; i++) {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    const white = (seed >>> 0) / 0xffffffff - 0.5;
    y = 0.995 * y + white * 0.1;
    data[i] = y;
    peak = Math.max(peak, Math.abs(y));
  }
  for (let i = 0; i < length; i++) data[i] = (data[i] as number) / peak;

  const layer = ctx.createGain();
  layer.gain.value = 0;
  layer.connect(out);

  const noise = ctx.createBufferSource();
  noise.buffer = buffer;
  noise.loop = true;

  const humFilter = ctx.createBiquadFilter();
  humFilter.type = "lowpass";
  humFilter.frequency.value = HUM_CUTOFF_HZ;
  humFilter.Q.value = 0.7;
  const humGain = ctx.createGain();
  humGain.gain.value = HUM_NOISE_LEVEL;
  noise.connect(humFilter);
  humFilter.connect(humGain);
  humGain.connect(layer);

  const partial = ctx.createOscillator();
  partial.type = "sine";
  partial.frequency.value = HUM_PARTIAL_HZ;
  const partialGain = ctx.createGain();
  partialGain.gain.value = HUM_PARTIAL_LEVEL;
  partial.connect(partialGain);
  partialGain.connect(layer);

  // Rumble: deeper filtered noise whose gain is depth-scaled and swells slowly. The swell is an
  // LFO added onto the gain param: gain = base + swing * sin, with swing = base / 2 >= 0 so the
  // gain never goes negative.
  const rumbleFilter = ctx.createBiquadFilter();
  rumbleFilter.type = "lowpass";
  rumbleFilter.frequency.value = RUMBLE_CUTOFF_HZ;
  rumbleFilter.Q.value = 1;
  const rumbleGain = ctx.createGain();
  rumbleGain.gain.value = 0;
  noise.connect(rumbleFilter);
  rumbleFilter.connect(rumbleGain);
  rumbleGain.connect(layer);
  const swell = ctx.createOscillator();
  swell.type = "sine";
  swell.frequency.value = RUMBLE_SWELL_HZ;
  const swing = ctx.createGain();
  swing.gain.value = 0;
  swell.connect(swing);
  swing.connect(rumbleGain.gain);

  noise.start();
  partial.start();
  swell.start();

  const sources: AudioScheduledSourceNode[] = [noise, partial, swell];
  const nodes: AudioNode[] = [
    noise,
    humFilter,
    humGain,
    partial,
    partialGain,
    rumbleFilter,
    rumbleGain,
    swell,
    swing,
    layer,
  ];
  let lastDepth = -1;
  let lastLevel = -1;
  let disposed = false;

  return {
    setRate(daysPerS) {
      if (disposed) return;
      const now = ctx.currentTime;
      const level = cockpitLevel(daysPerS);
      if (level !== lastLevel) {
        layer.gain.setTargetAtTime(level, now, level > 0 ? RESUME_TAU_S : PAUSE_TAU_S);
        lastLevel = level;
      }
      const depth = rumbleDepth(daysPerS);
      // While paused the layer is already fading out; keep the rumble where it was so a resume
      // at the same rate does not swell up from zero.
      if (depth > 0 && Math.abs(depth - lastDepth) > 1e-6) {
        const base = (RUMBLE_MAX * depth) / 1.5;
        rumbleGain.gain.setTargetAtTime(base, now, RATE_TAU_S);
        swing.gain.setTargetAtTime(base / 2, now, RATE_TAU_S);
        lastDepth = depth;
      }
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const s of sources) {
        try {
          s.stop();
        } catch {
          // already stopped
        }
      }
      for (const n of nodes) n.disconnect();
    },
  };
}
