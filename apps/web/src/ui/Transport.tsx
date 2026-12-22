import type { Body } from "../model";
import { RATES_DAYS_PER_S, type Rate } from "../sim/protocol";
import { bodyRow, sunOf } from "./Compare";
import { daysText, elapsedDays, fixed, runDateJd, tdbCalendar } from "./format";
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
  /** TASK-0038: Play was refused (or a merge left one body): say so, not the generic halt. */
  needsBodies?: boolean;
  onPlay: () => void;
  onPause: () => void;
  onRate: (rate: Rate) => void;
  onReset: () => void;
  resetNeedsConfirm: boolean;
  /** The selected body and its system, for the narrow-width summary beside the clock. */
  selected?: Body | undefined;
  bodies?: readonly Body[];
};

const RESET_HINTS = [
  "Available once the engine is running.",
  "Pause to reset.",
  "Restarts this system at day 0 with its default values.",
] as const;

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
  needsBodies = false,
  onPlay,
  onPause,
  onRate,
  onReset,
  resetNeedsConfirm,
  selected,
  bodies = [],
}: Props) {
  const running = phase === "running";
  const ready = phase === "paused" || phase === "running";
  const canReset = (phase === "paused" || phase === "halted") && !busy && transport === null;
  const playReason =
    phase === "loading"
      ? "Waiting for the simulation engine to load."
      : phase === "load-failed"
        ? "The simulation engine stopped. Use Retry to reload it."
        : phase === "halted" && needsBodies
          ? "Add another body to run. A run needs at least two bodies."
          : phase === "halted"
            ? "Halted. Reset, or change a starting value, to continue."
            : busy
              ? "Applying a change."
              : null;
  const resetReason =
    phase === "loading" || phase === "load-failed"
      ? RESET_HINTS[0]
      : running || transport === "play"
        ? RESET_HINTS[1]
        : RESET_HINTS[2];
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
          <span className="clock-state">
            {needsBodies && phase === "halted" ? "Add another body to run" : STATE_TEXT[phase]}
          </span>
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
      {selected && <SelectionSummary body={selected} bodies={bodies} />}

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
                checked={elapsedS !== null && rate === r}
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
          {resetNeedsConfirm ? "Reset to the starting system…" : "Reset to the starting system"}
        </button>
        {/* HCI-M1b N6: every hint shares one grid cell, so the block is as tall as the longest
            and Play/Pause does not move when the hint changes. Only the current one is read. */}
        <div className="reset-hints">
          <p id="reset-hint" className="hint">
            {resetReason}
          </p>
          {RESET_HINTS.filter((t) => t !== resetReason).map((t) => (
            <p key={t} className="hint reset-hint-ghost" aria-hidden="true">
              {t}
            </p>
          ))}
        </div>
      </div>

      {playReason && (
        <p id="play-hint" className="hint transport-hint">
          {playReason}
        </p>
      )}
    </section>
  );
}

/**
 * HCI-M1a F5: at narrow widths the inspector is a screen away, so the selected body's speed and
 * distance sit beside the clock. Not a live region and not sticky; hidden on wide layouts, where
 * the inspector is visible next to the transport.
 */
function SelectionSummary({ body, bodies }: { body: Body; bodies: readonly Body[] }) {
  const row = bodyRow(body, 0, sunOf(bodies), null);
  return (
    <p className="transport-selection">
      <span className="transport-selection-name">{row.name}:</span>
      <span>
        <span className="num">{fixed(row.speedKmS, 3)}</span> km/s{row.distanceAu !== null && ","}
      </span>
      {row.distanceAu !== null && (
        <span>
          <span className="num">{fixed(row.distanceAu, 3)}</span> AU from the Sun
        </span>
      )}
      {/* HCI-M1b N11: these readings are simulated, like the compare table's. */}
      <span className="transport-selection-tag">(simulated)</span>
    </p>
  );
}
