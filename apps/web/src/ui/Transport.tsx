import { RATES_DAYS_PER_S, type Rate } from "../sim/protocol";
import { daysText, elapsedDays } from "./format";
import type { Phase } from "./useSim";

type Props = {
  phase: Phase;
  elapsedS: number | null;
  rate: Rate;
  busy: boolean;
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
  "load-failed": "Not loaded",
};

/** Media-style transport: the button names the next action, the text gives the current state. */
export function Transport({
  phase,
  elapsedS,
  rate,
  busy,
  onPlay,
  onPause,
  onRate,
  onReset,
  resetNeedsConfirm,
}: Props) {
  const running = phase === "running";
  const ready = phase === "paused" || phase === "running";
  const canReset = (phase === "paused" || phase === "halted") && !busy;
  const playHint =
    phase === "halted"
      ? "Halted. Reset, or change a starting value, to continue."
      : busy
        ? "Applying a change."
        : null;

  return (
    <section className="transport" aria-label="Playback">
      <div className="transport-main">
        <button
          type="button"
          className="btn btn-primary btn-play"
          disabled={!ready || busy}
          aria-describedby={playHint ? "play-hint" : undefined}
          onClick={running ? onPause : onPlay}
        >
          <span aria-hidden="true" className="play-glyph">
            {running ? "❚❚" : "▶"}
          </span>
          {running ? "Pause" : "Play"}
        </button>
        <p className="clock">
          <span className="clock-state">{STATE_TEXT[phase]}</span>
          <span className="clock-days">
            <span className="num">{daysText(elapsedDays(elapsedS))}</span> simulated days
          </span>
        </p>
      </div>

      <fieldset className="rates" disabled={!ready}>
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
          {running ? "Pause to reset." : "Restarts at day 0 with catalog masses."}
        </p>
      </div>

      {playHint && (
        <p id="play-hint" className="hint transport-hint">
          {playHint}
        </p>
      )}
    </section>
  );
}
