// TASK-0038: star age control and end state (worker-v1.5, wasm-v1.7). The age is a starting
// condition: applying it rebuilds the run from day 0, so it is applied on commit (the Apply button
// or Enter), never on each slider tick. The engine decides what is valid; this only drafts.
import { type FormEvent, useId, useState } from "react";
import type { Body, EndState } from "../model";
import type { Gate } from "./Editors";
import { isNum, parseDecimal } from "./format";
import type { EditResult } from "./useSim";

/** Julian year of 365.25 days; the engine's ages are SI seconds. */
export const SECONDS_PER_GYR = 1e9 * 365.25 * 86_400;
/** Builder star kinds 0-3 can be aged (wasm-v1.7); 4 is the present-day Sun, 5 a black hole. */
const AGEABLE_KINDS = 4;
export const STAR_AGE_FIELD_ID = "star-age-gyr";

export const END_STATE_TEXT: Record<EndState, string> = {
  whiteDwarf: "white dwarf",
  whiteDwarfOrNeutronStar: "white dwarf or neutron star",
  neutronStar: "neutron star",
  neutronStarOrBlackHole: "neutron star or black hole",
};

/** Up to 4 significant digits, without trailing zeros or exponent for ordinary ages. */
export function gyrText(s: number): string {
  return String(Number((s / SECONDS_PER_GYR).toPrecision(4)));
}

/** Why this star's age cannot be changed, or null when it can. */
export function ageBlocked(body: Body): string | null {
  if (body.kind === "blackHole") {
    return "A black hole is already a stellar remnant, so it has no main-sequence age to change.";
  }
  if (body.kind !== "star") return "Only stars have an age here.";
  const kind = body.originId;
  if (!body.generated || kind === null || kind >= AGEABLE_KINDS || body.ageS === null) {
    return "The present-day Sun uses observed values for today's Sun, so its age cannot be changed.";
  }
  if (body.msLifetimeS === null) {
    return "This star's mass is outside the model's mass range (0.1 to 100 solar masses), so it cannot be aged.";
  }
  return null;
}

type Props = {
  body: Body;
  index: number;
  gate: Gate;
  onApply: (index: number, name: string, ageS: number) => Promise<EditResult>;
};

/** The age section inside the Star facts. Re-key it by body name and age to reset the draft. */
export function StarAge({ body, index, gate, onApply }: Props) {
  const uid = useId();
  const blocked = ageBlocked(body);
  const lifetime = body.msLifetimeS;
  const maxGyr = isNum(lifetime) ? Number((lifetime / SECONDS_PER_GYR).toPrecision(6)) : 0;
  const [text, setText] = useState(isNum(body.ageS) ? gyrText(body.ageS) : "0");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const draft = parseDecimal(text);
  const disabled = !gate.editable || busy;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (disabled || !isNum(lifetime)) return;
    if (draft === null || draft < 0) {
      setError(`Enter an age from 0 to ${maxGyr} Gyr.`);
      return;
    }
    // The shown maximum is rounded; anything that rounds to it means t_MS itself.
    const ageS =
      draft >= maxGyr ? (draft > maxGyr ? Number.NaN : lifetime) : draft * SECONDS_PER_GYR;
    if (!Number.isFinite(ageS)) {
      setError(
        `Older than this star's main-sequence lifetime (${maxGyr} Gyr). Enter an age from 0 to ${maxGyr} Gyr.`,
      );
      return;
    }
    setError(null);
    setBusy(true);
    const result = await onApply(index, body.name, ageS);
    setBusy(false);
    if (!result.ok) setError(result.message);
  };

  return (
    <section className="star-age" aria-labelledby={`${uid}-h`}>
      <h4 id={`${uid}-h`}>Age</h4>
      <dl className="facts">
        {isNum(lifetime) && (
          <div className="fact">
            <dt>
              Main-sequence lifetime <span className="tag">Approximation</span>
            </dt>
            <dd>
              <span className="num">{gyrText(lifetime)}</span> Gyr
              <span className="sub">
                How long this star fuses hydrogen in its core at its current mass (Hurley et al.
                2000, metallicity Z = 0.02).
              </span>
            </dd>
          </div>
        )}
        {body.endState && (
          <div className="fact">
            <dt>
              End state <span className="tag">Approximation</span>
            </dt>
            <dd>
              Likely end: {END_STATE_TEXT[body.endState]} (approximation; Heger et al. 2003, Doherty
              et al. 2015)
              <span className="sub">
                For a single, non-rotating star of about solar metallicity, from its current mass.
                The run never reaches it: the lab models only the main sequence.
              </span>
            </dd>
          </div>
        )}
      </dl>
      {blocked ? (
        <p className="hint">{blocked}</p>
      ) : (
        <form className="edit-form" noValidate onSubmit={submit}>
          <label htmlFor={`${uid}-range`} className="field-label">
            Age in billions of years (Gyr), from 0 to {maxGyr}
          </label>
          <input
            id={`${uid}-range`}
            type="range"
            min={0}
            max={maxGyr}
            step={maxGyr / 1000}
            value={draft === null ? 0 : Math.min(Math.max(draft, 0), maxGyr)}
            disabled={disabled}
            aria-describedby={`${uid}-note`}
            aria-valuetext={`${draft ?? 0} Gyr`}
            onChange={(e) => {
              setText(String(Number(Number(e.target.value).toPrecision(4))));
              setError(null);
            }}
          />
          <label htmlFor={STAR_AGE_FIELD_ID} className="field-label">
            Age in Gyr
          </label>
          <input
            id={STAR_AGE_FIELD_ID}
            className="field num"
            type="text"
            inputMode="decimal"
            autoComplete="off"
            spellCheck={false}
            value={text}
            disabled={disabled}
            aria-invalid={error ? true : undefined}
            aria-describedby={`${uid}-err ${uid}-note`}
            onChange={(e) => {
              setText(e.target.value);
              setError(null);
            }}
          />
          <p id={`${uid}-err`} className="field-error">
            {error ?? ""}
          </p>
          <p id={`${uid}-note`} className="hint">
            Changing the age restarts the run at day 0, paused. Mass and starting position stay;
            luminosity, temperature and radius follow the star's age.
          </p>
          <div className="form-actions">
            <button
              type="submit"
              className="btn"
              disabled={disabled}
              aria-describedby={gate.reason ? `${uid}-gate` : undefined}
            >
              Apply age and restart
            </button>
          </div>
          {gate.reason && (
            <p id={`${uid}-gate`} className="hint gate">
              {gate.reason}
            </p>
          )}
        </form>
      )}
    </section>
  );
}
