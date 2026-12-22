import { type FormEvent, useId, useRef, useState } from "react";
import type { Body } from "../model";
import type { Limits } from "../sim/protocol";
import { ConfirmDialog, Tag } from "./bits";
import {
  AU_M,
  daysText,
  draftText,
  isNum,
  parseDecimal,
  sciText,
  significant,
  snapToBounds,
} from "./format";
import type { EditResult } from "./useSim";

type Gate = { editable: boolean; reason: string | null; days: number | null };

function lossText(days: number | null): string {
  return isNum(days) && days > 0
    ? `The current ${daysText(days)} simulated days are discarded and the run restarts at day 0, paused.`
    : "The run restarts at day 0, paused.";
}

function GateNote({ gate, id }: { gate: Gate; id: string }) {
  if (!gate.reason) return null;
  return (
    <p id={id} className="hint gate">
      {gate.reason}
    </p>
  );
}

/** Mass edit with a draft kept apart from live values. Invalid input keeps the draft and the run. */
export function MassEditor({
  body,
  index,
  limits,
  gate,
  onApply,
}: {
  body: Body;
  index: number;
  limits: Limits;
  gate: Gate;
  onApply: (index: number, massKg: number) => Promise<EditResult>;
}) {
  const uid = useId();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(() => draftText(body.massKg));
  const [error, setError] = useState<string | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);

  const catalog = body.catalogMassKg;
  const [min, max] =
    !body.generated && isNum(catalog)
      ? [limits.massScaleMin * catalog, limits.massScaleMax * catalog]
      : [limits.addMassMinKg, limits.addMassMaxKg];
  const presets =
    !body.generated && isNum(catalog)
      ? [
          { label: `× ${limits.massScaleMin}`, kg: min },
          { label: "× 0.5", kg: 0.5 * catalog },
          { label: "Catalog", kg: catalog },
          { label: "× 2", kg: 2 * catalog },
          { label: `× ${limits.massScaleMax}`, kg: max },
        ]
      : [];

  function close() {
    setOpen(false);
    setError(null);
    setDraft(draftText(body.massKg));
    queueMicrotask(() => trigger.current?.focus());
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    const parsed = parseDecimal(draft);
    if (draft.trim() === "") return fail("Enter a mass in kilograms.");
    if (parsed === null) return fail("Enter a number, for example 6.4e23 for 6.4 × 10²³ kg.");
    let kg = snapToBounds(parsed, min, max);
    if (kg < min || kg > max)
      return fail(`Enter a mass from ${sciText(min)} to ${sciText(max)} kg.`);
    // Drafts show 4 significant digits; map a typed catalog value back to the exact catalog mass.
    if (isNum(catalog) && kg === Number(draftText(catalog))) kg = catalog;
    if (kg === body.massKg || kg === Number(draftText(body.massKg)))
      return fail("That is already the current mass. Enter a different value or cancel.");
    setError(null);
    const result = await onApply(index, kg);
    if (result.ok) {
      setOpen(false);
      queueMicrotask(() => trigger.current?.focus());
    } else fail(result.message);
  }

  function fail(message: string) {
    setError(message);
    input.current?.focus();
  }

  const disabled = !gate.editable;
  return (
    <section className="editor" aria-labelledby={`${uid}-h`}>
      <h3 id={`${uid}-h`}>Starting mass</h3>
      {!open && (
        <>
          <button
            ref={trigger}
            type="button"
            className="btn"
            aria-expanded="false"
            disabled={disabled}
            aria-describedby={gate.reason ? `${uid}-gate` : undefined}
            onClick={() => {
              setDraft(draftText(body.massKg));
              setOpen(true);
              queueMicrotask(() => input.current?.focus());
            }}
          >
            Change {body.name}'s mass…
          </button>
          <GateNote gate={gate} id={`${uid}-gate`} />
        </>
      )}
      {open && (
        <form className="edit-form" noValidate onSubmit={submit}>
          <label htmlFor={`${uid}-mass`} className="field-label">
            New mass in kg, from {sciText(min)} to {sciText(max)}
            {!body.generated && isNum(catalog) && (
              <span className="sub">
                {limits.massScaleMin} to {limits.massScaleMax} times the catalog mass
              </span>
            )}
          </label>
          <input
            ref={input}
            id={`${uid}-mass`}
            className="field num"
            type="text"
            inputMode="decimal"
            autoComplete="off"
            spellCheck={false}
            value={draft}
            aria-invalid={error ? true : undefined}
            aria-describedby={`${uid}-err ${uid}-note`}
            onChange={(e) => {
              setDraft(e.target.value);
              setError(null);
            }}
          />
          <p id={`${uid}-err`} className="field-error">
            {error}
          </p>
          {presets.length > 0 && (
            <fieldset className="presets">
              <legend>Fill from the catalog mass</legend>
              {presets.map((p) => (
                <button
                  key={p.label}
                  type="button"
                  className="btn btn-small"
                  onClick={() => {
                    setDraft(draftText(p.kg));
                    setError(null);
                  }}
                >
                  {p.label}
                </button>
              ))}
            </fieldset>
          )}
          <p id={`${uid}-note`} className="hint">
            The radius stays fixed. Every orbit is rebuilt as an idealized circle at its starting
            distance, so starting speeds are recalculated. {lossText(gate.days)}
          </p>
          <div className="form-actions">
            <button type="submit" className="btn btn-primary" disabled={disabled}>
              Apply and restart
            </button>
            <button type="button" className="btn" onClick={close}>
              Cancel
            </button>
          </div>
          <GateNote gate={gate} id={`${uid}-gate`} />
        </form>
      )}
    </section>
  );
}

/** Removal with confirmation. Selection is restored by the caller. */
export function RemoveBody({
  body,
  index,
  count,
  gate,
  onRemove,
}: {
  body: Body;
  index: number;
  count: number;
  gate: Gate;
  onRemove: (index: number) => Promise<EditResult>;
}) {
  const uid = useId();
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const blocked =
    index === 0
      ? `${body.name} anchors this system and cannot be removed.`
      : count <= 2
        ? "At least two bodies must remain."
        : null;
  const reason = blocked ?? gate.reason;
  return (
    <section className="editor" aria-labelledby={`${uid}-h`}>
      <h3 id={`${uid}-h`}>Remove</h3>
      <button
        type="button"
        className="btn btn-danger"
        disabled={!gate.editable || blocked !== null}
        aria-describedby={`${uid}-why ${uid}-err`}
        onClick={() => {
          setError(null);
          setConfirming(true);
        }}
      >
        Remove {body.name}…
      </button>
      <p id={`${uid}-why`} className="hint">
        {reason ?? "Reset to catalog system brings removed catalog bodies back."}
      </p>
      <p id={`${uid}-err`} className="field-error">
        {error}
      </p>
      <ConfirmDialog
        open={confirming}
        title={`Remove ${body.name}?`}
        confirmLabel={`Remove ${body.name} and restart`}
        onClose={() => setConfirming(false)}
        onConfirm={async () => {
          const result = await onRemove(index);
          if (!result.ok) setError(result.message);
        }}
      >
        <p>{lossText(gate.days)}</p>
        <p>
          {body.generated
            ? "Your Nova settings are discarded. You can add Nova again afterwards."
            : "Reset to catalog system brings it back."}
        </p>
      </ConfirmDialog>
    </section>
  );
}

/** Add the single generated planet. Earth's catalog mass defines the Earth-mass unit. */
export function NovaPanel({
  bodies,
  limits,
  earthKg,
  gate,
  onAdd,
  onSelectNova,
}: {
  bodies: readonly Body[];
  limits: Limits;
  earthKg: number | null;
  gate: Gate;
  onAdd: (orbitM: number, massKg: number) => Promise<EditResult>;
  onSelectNova: () => void;
}) {
  const uid = useId();
  const [orbit, setOrbit] = useState("1.25");
  const [mass, setMass] = useState("1");
  const [errors, setErrors] = useState<{ orbit?: string; mass?: string; form?: string }>({});
  const orbitInput = useRef<HTMLInputElement>(null);
  const massInput = useRef<HTMLInputElement>(null);
  const hasNova = bodies.some((b) => b.generated);

  const minAu = limits.addOrbitMinM / AU_M;
  const maxAu = limits.addOrbitMaxM / AU_M;
  const minE = earthKg === null ? null : limits.addMassMinKg / earthKg;
  const maxE = earthKg === null ? null : limits.addMassMaxKg / earthKg;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (earthKg === null) return;
    const next: typeof errors = {};
    const au = parseDecimal(orbit);
    const earths = parseDecimal(mass);
    let orbitM =
      au === null ? null : snapToBounds(au * AU_M, limits.addOrbitMinM, limits.addOrbitMaxM);
    let massKg =
      earths === null
        ? null
        : snapToBounds(earths * earthKg, limits.addMassMinKg, limits.addMassMaxKg);
    if (orbitM === null || orbitM < limits.addOrbitMinM || orbitM > limits.addOrbitMaxM) {
      next.orbit = `Enter an orbit radius from ${significant(minAu)} to ${significant(maxAu)} AU.`;
      orbitM = null;
    }
    if (massKg === null || massKg < limits.addMassMinKg || massKg > limits.addMassMaxKg) {
      next.mass = `Enter a mass from ${significant(minE)} to ${significant(maxE)} Earth masses.`;
      massKg = null;
    }
    setErrors(next);
    if (orbitM === null || massKg === null) {
      (next.orbit ? orbitInput : massInput).current?.focus();
      return;
    }
    const result = await onAdd(orbitM, massKg);
    if (!result.ok) setErrors({ form: result.message });
  }

  return (
    <section className="editor nova" aria-labelledby={`${uid}-h`}>
      <h3 id={`${uid}-h`}>
        Add a planet <Tag kind="Generated" />
      </h3>
      <p className="hint">
        You can add one generated planet, Nova. It starts on an idealized circular orbit at a
        synthetic phase. This lab keeps to one added planet so every run stays small enough to
        compare.
      </p>
      {hasNova ? (
        <>
          <p className="hint">Nova is already in the system. Remove it to add a different one.</p>
          <button type="button" className="btn btn-small" onClick={onSelectNova}>
            Select Nova
          </button>
        </>
      ) : earthKg === null ? (
        <p className="hint gate">
          Adding Nova is unavailable: its mass is entered in Earth masses, and Earth is not in this
          run. Reset to catalog system to bring Earth back.
        </p>
      ) : (
        <form className="edit-form" noValidate onSubmit={submit}>
          <label htmlFor={`${uid}-orbit`} className="field-label">
            Orbit radius in AU, from {significant(minAu)} to {significant(maxAu)}
          </label>
          <input
            ref={orbitInput}
            id={`${uid}-orbit`}
            className="field num"
            type="text"
            inputMode="decimal"
            autoComplete="off"
            value={orbit}
            aria-invalid={errors.orbit ? true : undefined}
            aria-describedby={`${uid}-orbit-err`}
            onChange={(e) => {
              setOrbit(e.target.value);
              setErrors(({ orbit: _, ...rest }) => rest);
            }}
          />
          <p id={`${uid}-orbit-err`} className="field-error">
            {errors.orbit}
          </p>
          <label htmlFor={`${uid}-mass`} className="field-label">
            Mass in Earth masses, from {significant(minE)} to {significant(maxE)}
          </label>
          <input
            ref={massInput}
            id={`${uid}-mass`}
            className="field num"
            type="text"
            inputMode="decimal"
            autoComplete="off"
            value={mass}
            aria-invalid={errors.mass ? true : undefined}
            aria-describedby={`${uid}-mass-err`}
            onChange={(e) => {
              setMass(e.target.value);
              setErrors(({ mass: _, ...rest }) => rest);
            }}
          />
          <p id={`${uid}-mass-err`} className="field-error">
            {errors.mass}
          </p>
          <p className="hint" id={`${uid}-note`}>
            {lossText(gate.days)}
          </p>
          <div className="form-actions">
            <button
              type="submit"
              className="btn btn-primary"
              disabled={!gate.editable}
              aria-describedby={`${uid}-note ${uid}-form-err${gate.reason ? ` ${uid}-gate` : ""}`}
            >
              Add Nova and restart
            </button>
          </div>
          <p id={`${uid}-form-err`} className="field-error">
            {errors.form}
          </p>
          <GateNote gate={gate} id={`${uid}-gate`} />
        </form>
      )}
    </section>
  );
}
