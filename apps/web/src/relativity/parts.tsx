import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import type { Entry } from "../education";
import type { RelEngine } from "./engine";
import { fmt, fromPos, STEPS, toPos } from "./units";

/** Runs an engine query when its inputs change; stale answers are dropped. */
export function useQuery<T>(
  engine: RelEngine,
  run: (e: RelEngine) => Promise<T>,
  deps: readonly unknown[],
): { value: T | undefined; error: string } {
  const [state, setState] = useState<{ value: T | undefined; error: string }>({
    value: undefined,
    error: "",
  });
  // biome-ignore lint/correctness/useExhaustiveDependencies: deps are the query's inputs
  useEffect(() => {
    let live = true;
    run(engine).then(
      (value) => live && setState({ value, error: "" }),
      (err: unknown) =>
        live &&
        setState((s) => ({
          value: s.value,
          error: err instanceof Error ? err.message : String(err),
        })),
    );
    return () => {
      live = false;
    };
  }, [engine, ...deps]);
  return state;
}

/** A model or provenance label. Every number on the page carries one. */
export function Tag({ children }: { children: ReactNode }) {
  return <span className="tag">{children}</span>;
}

export function Fact(props: { label: ReactNode; tag: string; children: ReactNode }) {
  return (
    <div className="fact">
      <dt>
        <span>{props.label}</span>
        <Tag>{props.tag}</Tag>
      </dt>
      <dd className="num">{props.children}</dd>
    </div>
  );
}

/** Shown once, as an alert, when an engine query fails. */
export function QueryError({ error }: { error: string }) {
  if (!error) return null;
  return (
    <p className="rel-error" role="alert">
      Calculation failed: {error}. The values shown are the last good ones.
    </p>
  );
}

const plain = (v: number, sig: number) => String(Number(v.toPrecision(sig)));

function parse(text: string): number {
  const t = text.trim().replaceAll(",", "").replaceAll(" ", "");
  return t === "" ? Number.NaN : Number(t);
}

type NumberProps = {
  label: string;
  unit: string;
  min: number;
  max: number;
  value: number;
  onChange: (v: number) => void;
  sig?: number;
  hint?: ReactNode;
  /** Appended to the out-of-range correction, e.g. why the limit exists. */
  rangeReason?: string;
};

/**
 * Exact-value text field: an invalid draft stays, with a correction, and the value is kept. The
 * draft and its correction also stay after the field loses focus (HCI-0080 M5) until the entry is
 * corrected, Escape restores the applied value, or the value changes elsewhere. The correction is
 * a polite live region, and leaving the field with an invalid entry says it was not applied.
 */
function ExactField(props: NumberProps & { describedBy?: string }) {
  const sig = props.sig ?? 4;
  const errorId = useId();
  const [draft, setDraft] = useState(plain(props.value, sig));
  const [error, setError] = useState("");
  const editing = useRef(false);
  // A new value from outside (slider, preset) replaces the draft, unless the user is typing.
  useEffect(() => {
    if (!editing.current) {
      setDraft(plain(props.value, sig));
      setError("");
    }
  }, [props.value, sig]);
  const range = `${fmt(props.min)} to ${fmt(props.max)}`;
  // A new range (the page changed min or max but not the value) re-checks a kept invalid draft:
  // its error names the new range, or, if the draft would now be accepted, the field shows the
  // applied value again rather than a false error (CLAUDE-0093 L4). Nothing is applied here.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs only when the range changes
  useEffect(() => {
    if (editing.current || error === "") return;
    const v = parse(draft);
    const still = `Not applied, still ${plain(props.value, sig)}.`;
    if (!Number.isFinite(v)) setError(`${still} Enter a number from ${range}.`);
    else if (v < props.min || v > props.max) {
      const reason = props.rangeReason ? ` ${props.rangeReason}` : "";
      setError(`${still} Use a value from ${range}.${reason}`);
    } else restore();
  }, [props.min, props.max]);
  const restore = () => {
    setDraft(plain(props.value, sig));
    setError("");
  };
  return (
    <label className="field-label rel-exact">
      Exact value ({props.unit})
      <input
        className="field num"
        type="text"
        inputMode="decimal"
        spellCheck={false}
        autoComplete="off"
        aria-label={`${props.label}, exact value (${props.unit})`}
        aria-invalid={error ? "true" : "false"}
        aria-describedby={
          [error ? errorId : "", props.describedBy ?? ""].join(" ").trim() || undefined
        }
        value={draft}
        onFocus={() => {
          editing.current = true;
        }}
        onBlur={() => {
          editing.current = false;
          if (error === "") setDraft(plain(props.value, sig));
          else if (!error.startsWith("Not applied")) {
            setError(`Not applied, still ${plain(props.value, sig)}. ${error}`);
          }
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape" && error !== "") {
            e.preventDefault();
            restore();
          }
        }}
        onChange={(e) => {
          const text = e.target.value;
          setDraft(text);
          const v = parse(text);
          if (!Number.isFinite(v)) setError(`Enter a number from ${range}.`);
          else if (v < props.min || v > props.max) {
            setError(
              `Use a value from ${range}.${props.rangeReason ? ` ${props.rangeReason}` : ""}`,
            );
          } else {
            setError("");
            props.onChange(v);
          }
        }}
      />
      <span className="field-error" id={errorId} aria-live="polite">
        {error}
      </span>
    </label>
  );
}

/** A slider (logarithmic unless `linear`) paired with an exact-value field. */
export function LogField(
  props: NumberProps & { linear?: boolean; valueText?: (v: number) => string },
) {
  const hintId = useId();
  const { linear, valueText, ...field } = props;
  const pos = linear
    ? Math.round((STEPS * (props.value - props.min)) / (props.max - props.min))
    : toPos(props.value, props.min, props.max);
  const val = (p: number) =>
    linear ? props.min + ((props.max - props.min) * p) / STEPS : fromPos(p, props.min, props.max);
  return (
    <fieldset className="rel-field">
      <legend>
        {props.label} ({props.unit}), {fmt(props.min)} to {fmt(props.max)}
        {linear ? "" : ", logarithmic"}
      </legend>
      <div className="rel-field-row">
        <input
          type="range"
          className="rel-range"
          min={0}
          max={STEPS}
          step={1}
          aria-label={`${props.label} (slider)`}
          aria-valuetext={valueText ? valueText(props.value) : `${fmt(props.value)} ${props.unit}`}
          aria-describedby={props.hint ? hintId : undefined}
          value={pos}
          onChange={(e) => props.onChange(val(Number(e.target.value)))}
        />
        <ExactField {...field} {...(props.hint ? { describedBy: hintId } : {})} />
      </div>
      {props.hint ? (
        <p className="hint" id={hintId}>
          {props.hint}
        </p>
      ) : null}
    </fieldset>
  );
}

/** A plain (linear) number field with the same validation. */
export function NumberField(props: NumberProps) {
  const hintId = useId();
  return (
    <div className="rel-field">
      <p className="rel-field-title">
        {props.label} ({props.unit}), {fmt(props.min)} to {fmt(props.max)}
      </p>
      <ExactField {...props} {...(props.hint ? { describedBy: hintId } : {})} />
      {props.hint ? (
        <p className="hint" id={hintId}>
          {props.hint}
        </p>
      ) : null}
    </div>
  );
}

/** The education entry for a section, folded by default. */
export function LearnMore({ entry }: { entry: Entry | undefined }) {
  if (!entry) return null;
  return (
    <details className="rel-learn">
      <summary>Learn more: {entry.title}</summary>
      <div className="rel-learn-body">
        <p>{entry.beginner}</p>
        <p>{entry.advanced}</p>
        {entry.equations?.length ? (
          <ul className="rel-equations">
            {entry.equations.map((eq) => (
              <li key={eq.plain}>
                <code className="equation">{eq.plain}</code>
                <span className="hint">{eq.meaning}</span>
              </li>
            ))}
          </ul>
        ) : null}
        <h3>Known</h3>
        <ul>
          {entry.established.map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ul>
        <h3>Limits of this model</h3>
        <ul>
          {entry.limitations.map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ul>
        <h3>Sources</h3>
        <ul>
          {entry.sources.map((s) => (
            <li key={s.url}>
              <a href={s.url} rel="noreferrer noopener" target="_blank">
                {s.title}
              </a>{" "}
              ({s.publisher}
              {s.accessed ? `, read ${s.accessed}` : ""})
            </li>
          ))}
        </ul>
      </div>
    </details>
  );
}
