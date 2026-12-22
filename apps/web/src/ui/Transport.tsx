import { memo } from "react";
import type { Body } from "../model";
import { RATES_DAYS_PER_S, type Rate } from "../sim/protocol";
import { compareRow } from "./Compare";
import {
  DAYS_PER_YEAR,
  daysText,
  elapsedDays,
  fixed,
  rateLimitText,
  rateLong,
  rateShort,
  runDateJd,
  stepText,
  tdbCalendar,
} from "./format";
import type { Transport as Pending, Phase, RateStatus } from "./useSim";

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
  /** TASK-0047: achieved rate and its limit from the running clock (worker-v1.7). */
  rateStatus?: RateStatus | undefined;
  /**
   * TASK-0102 (WALKTHROUGH-0100 L7): the clock's note when there is no calendar date. Defaults to
   * the idealized presets' wording; a built system passes its own.
   */
  undatedText?: string | undefined;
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
  rateStatus,
  undatedText = "No calendar date (planets start at made-up places)",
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
                undatedText
              ) : (
                <>
                  Date <span className="num">{tdbCalendar(runDateJd(epochJdTdb, elapsedS))}</span>
                </>
              )}
            </span>
            {stale && <span className="sub">Last values received, now stale</span>}
            <RateAchieved running={running} rate={rate} status={rateStatus} bodies={bodies} />
          </span>
        </p>
      </div>
      {selected && <SelectionSummary body={selected} bodies={bodies} />}

      <fieldset
        className="rates"
        disabled={!ready}
        aria-describedby={ready ? undefined : "rate-hint"}
      >
        <legend>Rate, simulated time per real second</legend>
        {/* TASK-0047: one radio group of 11 rates, in words. Every option stays visible (recognition
            over recall), one press reaches any rate, arrows step through them in order. */}
        <RateOptions rate={rate} clock={elapsedS !== null} onRate={onRate} />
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

/** TASK-0062: memoised, so a snapshot (a new clock value) does not re-render the 11 radios. */
const RateOptions = memo(function RateOptions({
  rate,
  clock,
  onRate,
}: {
  rate: Rate;
  /** False before the first snapshot: no rate is shown as current. */
  clock: boolean;
  onRate: (rate: Rate) => void;
}) {
  return (
    <div className="rate-options">
      {RATES_DAYS_PER_S.map((r) => (
        <label key={r} className="rate-seg">
          <input
            type="radio"
            name="rate"
            value={r}
            checked={clock && rate === r}
            onChange={() => onRate(r)}
          />
          <span className="rate-label num">
            {rateShort(r)}
            {r >= DAYS_PER_YEAR && <span className="sr-only"> ({rateLong(r)})</span>}
          </span>
        </label>
      ))}
    </div>
  );
});

/**
 * HCI-M1a F5: at narrow widths the inspector is a screen away, so the selected body's speed and
 * distance sit beside the clock. Not a live region and not sticky; hidden on wide layouts, where
 * the inspector is visible next to the transport.
 */
function SelectionSummary({ body, bodies }: { body: Body; bodies: readonly Body[] }) {
  // TASK-0101/0106: measured from the top of the body's host chain and named, as in Compare.
  const row = compareRow(bodies, bodies.indexOf(body));
  return (
    <p className="transport-selection">
      <span className="transport-selection-name">{row.name}:</span>
      <span>
        <span className="num">{fixed(row.speedKmS, 3)}</span> km/s{row.distanceAu !== null && ","}
      </span>
      {row.distanceAu !== null && (
        <span>
          <span className="num">{fixed(row.distanceAu, 3)}</span> AU from {row.reference}
        </span>
      )}
      {/* HCI-M1b N11: these readings are simulated, like the compare table's. */}
      <span className="transport-selection-tag">(simulated)</span>
    </p>
  );
}

/**
 * TASK-0047: "Requested X, achieving Y (reason)" while the running clock falls short, as the last
 * line of the clock it describes. Not a live region: useSim announces a change once through the
 * single polite region. The line is always present (a quiet status, or a blank while paused), so
 * nothing jumps when a shortfall starts.
 */
function RateAchieved({
  running,
  rate,
  status,
  bodies,
}: {
  running: boolean;
  rate: Rate;
  status: RateStatus | undefined;
  bodies: readonly Body[];
}) {
  if (!running || !status || status.achieved === null) {
    return (
      <span className="sub rate-achieved">
        {running ? "Measuring the achieved rate…" : "\u00a0"}
      </span>
    );
  }
  const step = status.stepS !== null ? stepText(status.stepS) : null;
  if (!status.short) {
    return (
      <span className="sub rate-achieved">
        Achieving the requested rate{step ? `, ${step} steps` : ""}.
      </span>
    );
  }
  const reason = rateLimitText(status.limit, bodies, status.stepS ?? 3600);
  return (
    <span className="sub rate-achieved rate-short">
      Requested <span className="rate-value">{rateShort(rate)}</span>, achieving{" "}
      <span className="rate-value">{rateShort(status.achieved)}</span>
      {reason ? `, ${reason}` : ""}.
    </span>
  );
}
