// Orbital sonification on Web Audio (TASK-0017). A data-to-sound mapping, not space sound:
// space is silent. See docs/AUDIO.md and the pure mapping in ./mapping.ts.
import type { Snapshot } from "../model";
import { type CockpitLayer, createCockpitLayer } from "./cockpit";
import {
  createOrbitTracker,
  MAX_VOICES,
  MIN_PULSE_GAP_S,
  smoothingTau,
  voiceAmplitude,
} from "./mapping";

export type Bus = "master" | "sonification" | "ambient";

export type BusState = Readonly<{ volume: number; muted: boolean }>;

export type SonifierOptions = {
  /** Context factory. Defaults to `new AudioContext()`. Tests pass an OfflineAudioContext. */
  createContext?: () => BaseAudioContext;
};

export type Sonifier = {
  /**
   * Turns sound on or off. Off by default. The first `setEnabled(true)` creates the AudioContext,
   * so call it from a user gesture (click or key) or browsers keep the context suspended.
   */
  setEnabled(on: boolean): Promise<void>;
  readonly enabled: boolean;
  /**
   * Volume in [0, 1] (clamped) for a bus. Takes effect smoothly. The ambient bus carries the
   * optional cockpit layer (./cockpit.ts); unmuting it is the cockpit toggle and builds the layer
   * on first use. It starts muted.
   */
  setVolume(bus: Bus, volume: number): void;
  setMuted(bus: Bus, muted: boolean): void;
  bus(bus: Bus): BusState;
  /**
   * Feeds the latest snapshot. `daysPerS` is the simulated rate; 0 means paused, which fades the
   * tones out. The same rate drives the cockpit rumble. Cheap: no allocation per call. Does
   * nothing while disabled.
   */
  update(snapshot: Snapshot, daysPerS: number): void;
  /** The AudioContext, once created (for tests and diagnostics). */
  readonly context: BaseAudioContext | null;
  /** Stops all sound and closes the context. The sonifier cannot be used afterwards. */
  dispose(): Promise<void>;
};

const DEFAULT_VOLUME: Record<Bus, number> = { master: 0.8, sonification: 0.8, ambient: 0.5 };
const BUS_TAU_S = 0.05;
const PULSE_PEAK = 1.6; // pulse adds this multiple of the steady level, briefly
const PULSE_ATTACK_TAU_S = 0.008;
const PULSE_HOLD_S = 0.03;
const PULSE_DECAY_TAU_S = 0.12;

/** A live AudioContext (OfflineAudioContext can neither resume before rendering nor close). */
const isRealtime = (c: BaseAudioContext): c is AudioContext =>
  typeof AudioContext !== "undefined" && c instanceof AudioContext;

type Voice = { osc: OscillatorNode; level: GainNode; pulse: GainNode; on: boolean };

export function createSonifier(options: SonifierOptions = {}): Sonifier {
  const state: Record<Bus, { volume: number; muted: boolean }> = {
    master: { volume: DEFAULT_VOLUME.master, muted: false },
    sonification: { volume: DEFAULT_VOLUME.sonification, muted: false },
    ambient: { volume: DEFAULT_VOLUME.ambient, muted: true },
  };
  const tracker = createOrbitTracker(MAX_VOICES + 1);
  const voices: Voice[] = [];
  const lastPulseAt = new Float64Array(MAX_VOICES + 1).fill(-Infinity);
  let ctx: BaseAudioContext | null = null;
  let gains: Record<Bus, GainNode> | null = null;
  let limiterNode: DynamicsCompressorNode | null = null;
  let cockpit: CockpitLayer | null = null;
  let enabled = false;
  let disposed = false;

  const target = (b: Bus) => (state[b].muted ? 0 : state[b].volume);
  const masterTarget = () => (enabled ? target("master") : 0);

  const build = (c: BaseAudioContext) => {
    const limiter = c.createDynamicsCompressor();
    limiter.threshold.value = -6;
    limiter.knee.value = 3;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.25;
    limiter.connect(c.destination);
    const master = c.createGain();
    master.gain.value = 0;
    master.connect(limiter);
    const sonification = c.createGain();
    sonification.gain.value = target("sonification");
    sonification.connect(master);
    // The optional cockpit layer (design.md, ./cockpit.ts), built when this bus is first unmuted.
    const ambient = c.createGain();
    ambient.gain.value = target("ambient");
    ambient.connect(master);
    gains = { master, sonification, ambient };
    limiterNode = limiter;
    for (let k = 0; k <= MAX_VOICES; k++) {
      const osc = c.createOscillator();
      osc.type = "sine"; // pure partials keep simple period ratios consonant
      osc.frequency.value = 220;
      const level = c.createGain();
      level.gain.value = 0;
      const pulse = c.createGain();
      pulse.gain.value = 0;
      osc.connect(level);
      osc.connect(pulse);
      level.connect(sonification);
      pulse.connect(sonification);
      osc.start();
      voices.push({ osc, level, pulse, on: false });
    }
    ensureCockpit();
  };

  /** Builds the cockpit layer once the ambient bus is first unmuted with a context present. */
  const ensureCockpit = () => {
    if (cockpit || !ctx || !gains || state.ambient.muted) return;
    cockpit = createCockpitLayer(ctx, gains.ambient);
  };

  const ramp = (p: AudioParam, value: number, tau: number) => {
    if (!ctx) return;
    p.setTargetAtTime(value, ctx.currentTime, tau);
  };

  const silenceVoices = (tau: number) => {
    for (const v of voices) {
      if (!v.on) continue;
      ramp(v.level.gain, 0, tau);
      v.on = false;
    }
  };

  const sonifier: Sonifier = {
    get enabled() {
      return enabled;
    },
    get context() {
      return ctx;
    },
    async setEnabled(on) {
      if (disposed) throw new Error("sonifier disposed");
      enabled = on;
      if (on && !ctx) {
        ctx = options.createContext ? options.createContext() : new AudioContext();
        build(ctx);
      }
      if (!ctx || !gains) return;
      ramp(gains.master.gain, masterTarget(), BUS_TAU_S);
      if (!on) {
        silenceVoices(BUS_TAU_S);
        tracker.reset();
      }
      if (on && isRealtime(ctx) && ctx.state === "suspended") await ctx.resume();
    },
    setVolume(b, volume) {
      state[b].volume = Number.isFinite(volume) ? Math.min(1, Math.max(0, volume)) : 0;
      if (gains) ramp(gains[b].gain, b === "master" ? masterTarget() : target(b), BUS_TAU_S);
    },
    setMuted(b, muted) {
      state[b].muted = muted;
      if (b === "ambient") ensureCockpit();
      if (gains) ramp(gains[b].gain, b === "master" ? masterTarget() : target(b), BUS_TAU_S);
    },
    bus(b) {
      return state[b];
    },
    update(snapshot, daysPerS) {
      if (!enabled || !ctx || disposed) return;
      cockpit?.setRate(daysPerS);
      const n = tracker.update(snapshot);
      const tau = smoothingTau(daysPerS);
      const paused = !(daysPerS > 0);
      if (paused) {
        silenceVoices(0.15);
        return;
      }
      let audibleCount = 0;
      for (let k = 0; k < n; k++)
        if (voiceAmplitude(tracker.hz[k] as number, 1) > 0) audibleCount++;
      const now = ctx.currentTime;
      for (let k = 0; k < voices.length; k++) {
        const v = voices[k] as Voice;
        const hz = k < n ? (tracker.hz[k] as number) : Number.NaN;
        const amp = voiceAmplitude(hz, audibleCount);
        if (amp <= 0) {
          if (v.on) {
            ramp(v.level.gain, 0, tau);
            v.on = false;
          }
          continue;
        }
        // A voice that was silent jumps to its pitch (inaudible at zero gain) then fades in.
        if (v.on) ramp(v.osc.frequency, hz, tau);
        else v.osc.frequency.setValueAtTime(hz, now);
        ramp(v.level.gain, amp, v.on ? tau : 0.08);
        v.on = true;
        if (tracker.pulse[k] === 1 && now - (lastPulseAt[k] as number) >= MIN_PULSE_GAP_S) {
          lastPulseAt[k] = now;
          const g = v.pulse.gain;
          g.setTargetAtTime(amp * PULSE_PEAK, now, PULSE_ATTACK_TAU_S);
          g.setTargetAtTime(0, now + PULSE_HOLD_S, PULSE_DECAY_TAU_S);
        }
      }
    },
    async dispose() {
      if (disposed) return;
      disposed = true;
      enabled = false;
      const c = ctx;
      const g = gains;
      ctx = null;
      gains = null;
      cockpit?.dispose();
      cockpit = null;
      for (const v of voices) {
        try {
          v.osc.stop();
        } catch {
          // already stopped
        }
        v.osc.disconnect();
        v.level.disconnect();
        v.pulse.disconnect();
      }
      voices.length = 0;
      if (g) for (const b of ["sonification", "ambient", "master"] as const) g[b].disconnect();
      limiterNode?.disconnect();
      limiterNode = null;
      if (c && isRealtime(c) && c.state !== "closed") await c.close();
    },
  };
  return sonifier;
}
