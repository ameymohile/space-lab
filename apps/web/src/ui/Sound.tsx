// Sound panel: orbital sonification controls (TASK-0023). The mapping and Web Audio graph live
// in ../audio (docs/AUDIO.md). Off by default; only a user's click or key press turns it on,
// and nothing here ever starts it automatically (reduced motion or not).
import { useEffect, useId, useRef, useState } from "react";
import { type Bus, createSonifier, type Sonifier } from "../audio/sonifier";
import type { Snapshot } from "../model";

const NOTE = "Space is silent. This maps orbital periods to pitch (data sonification).";

type Props = {
  snapshot: Snapshot | null;
  /** True only while the run is confirmed running; otherwise the tones fade out. */
  running: boolean;
  /** Simulated days per real second confirmed by the worker. */
  rate: number;
  announce: (text: string) => void;
};

const audioSupported = () => typeof AudioContext !== "undefined";

/** The Sound heading, a target of the inspector's section index (HCI-M1b N8). */
export const SOUND_HEADING_ID = "sound-heading";

export function Sound({ snapshot, running, rate, announce }: Props) {
  const uid = useId();
  const sonifier = useRef<Sonifier | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState<Record<"master" | "sonification", number>>({
    master: 80,
    sonification: 80,
  });
  const [error, setError] = useState<string | null>(null);
  const supported = audioSupported();

  const get = (): Sonifier => {
    if (!sonifier.current) {
      const s = createSonifier();
      s.setVolume("master", volume.master / 100);
      s.setVolume("sonification", volume.sonification / 100);
      s.setMuted("master", muted);
      sonifier.current = s;
    }
    return sonifier.current;
  };

  // Dispose on unmount (StrictMode remounts get a fresh sonifier on the next enable).
  useEffect(
    () => () => {
      const s = sonifier.current;
      sonifier.current = null;
      if (s) void s.dispose();
    },
    [],
  );

  // Feed every snapshot. Paused, halted or loading means rate 0, which fades the tones out.
  useEffect(() => {
    if (!enabled || !snapshot) return;
    sonifier.current?.update(snapshot, running ? rate : 0);
  }, [enabled, snapshot, running, rate]);

  const toggle = async (on: boolean) => {
    setError(null);
    try {
      // Created and resumed inside the click handler, so the browser allows playback.
      await get().setEnabled(on);
      setEnabled(on);
      announce(
        on
          ? running
            ? "Orbital sonification on."
            : "Orbital sonification on. Tones play while the run is playing."
          : "Orbital sonification off.",
      );
    } catch (err) {
      setEnabled(false);
      const message = err instanceof Error ? err.message : String(err);
      setError(`Sound could not start (${message}).`);
      announce("Sound could not start.");
    }
  };

  const setLevel = (bus: Bus & keyof typeof volume, value: number) => {
    setVolume((v) => ({ ...v, [bus]: value }));
    sonifier.current?.setVolume(bus, value / 100);
  };

  return (
    <section className="editor sound" aria-labelledby={SOUND_HEADING_ID}>
      <h2 id={SOUND_HEADING_ID} className="lib-heading" tabIndex={-1}>
        Sound
      </h2>
      <p className="sound-note">{NOTE}</p>
      {!supported && (
        <p className="hint gate">This browser has no Web Audio, so sonification is unavailable.</p>
      )}
      <label className="check">
        <input
          type="checkbox"
          checked={enabled}
          disabled={!supported}
          onChange={(e) => void toggle(e.target.checked)}
        />
        <span>Orbital sonification</span>
      </label>
      <p className="hint">
        Each orbiting body sounds a tone at 2<sup>33</sup> ÷ its orbital period, so period ratios
        become pitch ratios. A soft pulse marks each completed orbit. Pausing stops the tones.
      </p>
      <div className="sound-levels">
        {(["master", "sonification"] as const).map((bus) => (
          <div key={bus} className="field-label">
            <label htmlFor={`${uid}-${bus}`}>
              {bus === "master" ? "Master volume" : "Sonification volume"}
            </label>
            <div className="sound-slider">
              <input
                id={`${uid}-${bus}`}
                type="range"
                min={0}
                max={100}
                step={5}
                value={volume[bus]}
                disabled={!supported}
                aria-valuetext={`${volume[bus]} percent`}
                onChange={(e) => setLevel(bus, Number(e.target.value))}
              />
              <span className="num" aria-hidden="true">
                {volume[bus]}%
              </span>
            </div>
          </div>
        ))}
      </div>
      <label className="check">
        <input
          type="checkbox"
          checked={muted}
          disabled={!supported}
          onChange={(e) => {
            setMuted(e.target.checked);
            sonifier.current?.setMuted("master", e.target.checked);
            announce(e.target.checked ? "Sound muted." : "Sound unmuted.");
          }}
        />
        <span>Mute</span>
      </label>
      {error && <p className="field-error">{error}</p>}
    </section>
  );
}
