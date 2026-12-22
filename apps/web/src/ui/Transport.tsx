import { RATES_DAYS_PER_S, type Rate } from "../sim/protocol";
import { daysText, elapsedDays, runDateJd, tdbCalendar } from "./format";
import type { Transport as Pending, Phase } from "./useSim";

export const PLAY_BUTTON_ID = "play-button";

type Props = {
  phase: Phase;
  elapsedS: number | null;
  /** TDB Julian date at t = 0 for epoch presets; null for idealized starts. */
  epochJdTdb: number | null;
  rate: Rate;
  transport: Pending;
  busy: boolean;
  stale: boolean;
  onPlay: () => void;
  onPause: () => void;
  onRate: (rate: Rate) => void;
  onReset: () => void;
  resetNeedsConfirm: boolean;
};

const STATE_TEXT: Record<Phase, string> = {
  loading: "Loading",
  paused: "Paused",
  running: "Running",
  halted: "Halted",
  "load-failed": "Engine stopped",
};

/** Media-style transport: the button names the next action, the text gives the current state. */
export function Transport({
  phase,
  elapsedS,
  epochJdTdb,
  rate,
  transport,
  busy,
  stale,
  onPlay,
  onPause,
  onRate,
  onReset,
  resetNeedsConfirm,
}: Props) {
  const running = phase === "running";
  const ready = phase === "paused" || phase === "running";
  const canReset = (phase === "paused" || phase === "halted") && !busy && transport === null;
  const playReason =
    phase === "loading"
      ? "Waiting for the simulation engine to load."
      : phase === "load-failed"
        ? "The simulation engine stopped. Use Retry to reload it."
        : phase === "halted"
          ? "Halted. Reset, or change a starting value, to continue."
          : busy
            ? "Applying a change."
            : null;
  const resetReason =
    phase === "loading" || phase === "load-failed"
      ? "Available once the engine is running."
      : running || transport === "play"
        ? "Pause to reset."
        : "Restarts this system at day 0 with its default values.";
  // While the worker confirms Play or Pause the button stays focusable but inert (aria-disabled),
  // so keyboard focus is not dropped and a second press cannot race the first.
  const waiting = transport !== null;
  const label = transport === "play" ? "Starting…" : transport === "pause" ? "Pausing…" : null;

  return (
    <section className="transport" aria-label="Playback">
      <div className="transport-main">
        <button
          id={PLAY_BUTTON_ID}
          type="button"
          className="btn btn-primary btn-play"
          disabled={!ready || busy}
          aria-disabled={waiting ? true : undefined}
          aria-describedby={playReason ? "play-hint" : undefined}
          onClick={() => {
            if (waiting) return;
            if (running) onPause();
            else onPlay();
          }}
        >
          <span aria-hidden="true" className="play-glyph">
            {running ? "❚❚" : "▶"}
          </span>
          {label ?? (running ? "Pause" : "Play")}
        </button>
        <p className="clock">
          <span className="clock-state">{STATE_TEXT[phase]}</span>
          <span className="clock-days">
            <span className="num">{daysText(elapsedDays(elapsedS))}</span> simulated days
            <span className="sub clock-date">
              {epochJdTdb === null ? (
                "No calendar date (synthetic starting phases)"
              ) : (
                <>
                  Date <span className="num">{tdbCalendar(runDateJd(epochJdTdb, elapsedS))}</span>
                </>
              )}
            </span>
            {stale && <span className="sub">Last values received, now stale</span>}
          </span>
        </p>
      </div>

      <fieldset
        className="rates"
        disabled={!ready}
        aria-describedby={ready ? undefined : "rate-hint"}
      >
        <legend>Rate, simulated days per real second</legend>
        <div className="segmented">
          {RATES_DAYS_PER_S.map((r) => (
            <label key={r} className="seg">
              <input
                type="radio"
                name="rate"
                value={r}
                checked={rate === r}
                onChange={() => onRate(r)}
              />
              <span className="num">{`${r} d/s`}</span>
            </label>
          ))}
        </div>
        {!ready && (
          <p id="rate-hint" className="hint">
            {phase === "halted"
              ? "Available after a restart."
              : "Available once the engine is running."}
          </p>
        )}
      </fieldset>

      <div className="transport-reset">
        <button
          type="button"
          className="btn"
          disabled={!canReset}
          aria-describedby="reset-hint"
          onClick={onReset}
        >
          {resetNeedsConfirm ? "Reset to catalog system…" : "Reset to catalog system"}
        </button>
        <p id="reset-hint" className="hint">
          {resetReason}
        </p>
      </div>

      {playReason && (
        <p id="play-hint" className="hint transport-hint">
          {playReason}
        </p>
      )}
    </section>
  );
}
