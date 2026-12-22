// Sound panel: orbital sonification controls (TASK-0023) and the optional cockpit ambient layer
// (TASK-0049). The mapping and Web Audio graph live in ../audio (docs/AUDIO.md). Both are off by
// default and toggled separately; only a user's click or key press turns either on, and nothing
// here ever starts sound automatically (reduced motion or not).
import { memo, type RefObject, useEffect, useId, useRef, useState } from "react";
import { type Bus, createSonifier, type Sonifier } from "../audio/sonifier";
import { useSnapshot } from "./snapshotContext";

const NOTE = "Space is silent. This maps orbital periods to pitch (data sonification).";
const COCKPIT_NOTE = "Art: ambient sound, not a measurement.";

type Level = "master" | "sonification" | "ambient";
const LEVEL_LABEL: Record<Level, string> = {
  master: "Master volume",
  sonification: "Sonification volume",
  ambient: "Cockpit volume",
};

type Props = {
  /** True only while the run is confirmed running; otherwise the tones fade out. */
  running: boolean;
  /** Simulated days per real second confirmed by the worker. */
  rate: number;
  announce: (text: string) => void;
};

const audioSupported = () => typeof AudioContext !== "undefined";

/** The Sound heading, a target of the inspector's section index (HCI-M1b N8). */
export const SOUND_HEADING_ID = "sound-heading";

/**
 * TASK-0062: the panel is memoised and takes no snapshot; this leaf reads each snapshot from
 * context and feeds it to the sonifier, so a snapshot re-renders nothing visible.
 */
function SoundFeed({
  sonifier,
  enabled,
  running,
  rate,
}: {
  sonifier: RefObject<Sonifier | null>;
  enabled: boolean;
  running: boolean;
  rate: number;
}) {
  const snapshot = useSnapshot();
  // Feed every snapshot. Paused, halted or loading means rate 0, which fades the tones and the
  // cockpit layer out.
  useEffect(() => {
    if (!enabled || !snapshot) return;
    sonifier.current?.update(snapshot, running ? rate : 0);
  }, [sonifier, enabled, snapshot, running, rate]);
  return null;
}

export const Sound = memo(function Sound({ running, rate, announce }: Props) {
  const uid = useId();
  const sonifier = useRef<Sonifier | null>(null);
  const [orbital, setOrbital] = useState(false);
  const [cockpit, setCockpit] = useState(false);
  const enabled = orbital || cockpit;
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState<Record<Level, number>>({
    master: 80,
    sonification: 80,
    ambient: 50,
  });
  const [error, setError] = useState<string | null>(null);
  const supported = audioSupported();

  const get = (): Sonifier => {
    if (!sonifier.current) {
      const s = createSonifier();
      s.setVolume("master", volume.master / 100);
      s.setVolume("sonification", volume.sonification / 100);
      s.setVolume("ambient", volume.ambient / 100);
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

  const toggle = async (layer: "orbital" | "cockpit", on: boolean) => {
    setError(null);
    const next = { orbital, cockpit, [layer]: on };
    try {
      // Created and resumed inside the click or key handler, so the browser allows playback.
      // Each layer is its own bus; the master stays on while either layer is on.
      const s = get();
      s.setMuted("sonification", !next.orbital);
      s.setMuted("ambient", !next.cockpit);
      await s.setEnabled(next.orbital || next.cockpit);
      setOrbital(next.orbital);
      setCockpit(next.cockpit);
      const name = layer === "orbital" ? "Orbital sonification" : "Cockpit ambience";
      const what = layer === "orbital" ? "Tones play" : "It plays";
      announce(
        on
          ? running
            ? `${name} on.`
            : `${name} on. ${what} while the run is playing.`
          : `${name} off.`,
      );
    } catch (err) {
      setOrbital(false);
      setCockpit(false);
      const message = err instanceof Error ? err.message : String(err);
      setError(`Sound could not start (${message}).`);
      announce("Sound could not start.");
    }
  };

  const setLevel = (bus: Bus & Level, value: number) => {
    setVolume((v) => ({ ...v, [bus]: value }));
    sonifier.current?.setVolume(bus, value / 100);
  };

  return (
    <section className="editor sound" aria-labelledby={SOUND_HEADING_ID}>
      <h2 id={SOUND_HEADING_ID} className="lib-heading" tabIndex={-1}>
        Sound
      </h2>
      <SoundFeed sonifier={sonifier} enabled={enabled} running={running} rate={rate} />
      <p className="sound-note">{NOTE}</p>
      {!supported && (
        <p className="hint gate">This browser has no Web Audio, so sonification is unavailable.</p>
      )}
      <label className="check">
        <input
          type="checkbox"
          checked={orbital}
          disabled={!supported}
          onChange={(e) => void toggle("orbital", e.target.checked)}
        />
        <span>Orbital sonification</span>
      </label>
      <p className="hint">
        Each orbiting body sounds a tone at 2<sup>33</sup> ÷ its orbital period, so period ratios
        become pitch ratios. A soft pulse marks each completed orbit. Pausing stops the tones.
      </p>
      <label className="check">
        <input
          type="checkbox"
          checked={cockpit}
          disabled={!supported}
          aria-describedby={`${uid}-cockpit-note`}
          onChange={(e) => void toggle("cockpit", e.target.checked)}
        />
        <span>Cockpit ambience</span>
      </label>
      <p className="hint" id={`${uid}-cockpit-note`}>
        <strong>{COCKPIT_NOTE}</strong> Space is silent; this hum is invented, and only its slow
        rumble deepens with the simulation rate. Pausing stops it.
      </p>
      <div className="sound-levels">
        {(["master", "sonification", "ambient"] as const).map((bus) => (
          <div key={bus} className="field-label">
            <label htmlFor={`${uid}-${bus}`}>{LEVEL_LABEL[bus]}</label>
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
});
