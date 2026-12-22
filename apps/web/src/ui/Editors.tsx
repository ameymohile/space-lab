import { type FormEvent, type KeyboardEvent, useCallback, useId, useRef, useState } from "react";
import type { Body } from "../model";
import type { Limits } from "../sim/protocol";
import { ConfirmDialog, StableInput, Tag } from "./bits";
import {
  AU_M,
  boundText,
  clampRoundoff,
  daysText,
  draftText,
  EARTH_MASS_KG,
  earthMassesText,
  inRange,
  isNova,
  isNum,
  MAX_NUMBER_INPUT,
  parseDecimal,
  radiusSource,
  SYSTEM_MASS_BODIES,
} from "./format";
import type { EditorBody, EditResult } from "./useSim";

export type Gate = { editable: boolean; reason: string | null; days: number | null };

/**
 * A body's mass draft, held by the App per body name so it survives selection changes.
 * `exact` keeps a preset's full-precision value until the user types (review M1a #5).
 */
export type MassDraft = { open: boolean; text: string; exact: number | null; error: string | null };

/** Stable element ids that the App focuses after an edit completes. */
export const MASS_TRIGGER_ID = "mass-trigger";
export const ADD_PLANET_ID = "add-planet";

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

function massLimits(body: Body, limits: Limits): [number, number] {
  const catalog = body.catalogMassKg;
  return !body.generated && isNum(catalog)
    ? [limits.massScaleMin * catalog, limits.massScaleMax * catalog]
    : [limits.addMassMinKg, limits.addMassMaxKg];
}

/** What a mass edit does to the rest of the run, said before it is applied. */
function massNote(body: Body, epoch: boolean): string {
  // TASK-0101 (H1): the radius rule of this body's own origin; Nova's text is for Nova alone.
  const radius = isNova(body)
    ? "Nova's radius follows Earth's bulk density, so it changes with the mass."
    : !body.generated
      ? "The radius stays fixed."
      : `Radius: ${radiusSource(body).text}`;
  const system =
    epoch && !body.generated && SYSTEM_MASS_BODIES.has(body.name)
      ? ` This is a system mass, so the edit scales ${body.name} and its moons together.`
      : "";
  const orbits = epoch
    ? "The observed starting positions and velocities are kept and not recalculated, so orbits respond to the new mass from day 0."
    : "Every orbit is rebuilt as an idealized circle at its starting distance, so starting speeds are recalculated.";
  return `${radius}${system} ${orbits}`;
}

/** A limit as the chips fill it: 4 significant figures, trailing zeros dropped. */
const limitText = (v: number) => draftText(v).replace(/\.?0+(e|$)/, "$1");

export function closedDraft(body: Body): MassDraft {
  return { open: false, text: draftText(body.massKg), exact: body.massKg, error: null };
}

/** Mass edit with a draft kept apart from live values. Invalid input keeps the draft and the run. */
export function MassEditor({
  body,
  index,
  limits,
  gate,
  draft,
  onDraft,
  onCancel,
  onApply,
  announce,
  epoch,
}: {
  body: Body;
  index: number;
  limits: Limits;
  gate: Gate;
  epoch: boolean;
  draft: MassDraft;
  onDraft: (draft: MassDraft) => void;
  onCancel: () => void;
  onApply: (index: number, massKg: number) => Promise<EditResult>;
  announce: (text: string) => void;
}) {
  const uid = useId();
  const input = useRef<HTMLInputElement>(null);
  const catalog = body.catalogMassKg;
  const [min, max] = massLimits(body, limits);
  const lo = limitText(min);
  const hi = limitText(max);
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

  function fail(message: string) {
    onDraft({ ...draft, error: message });
    announce(`Not applied. ${message}`);
    input.current?.focus();
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!gate.editable) return;
    const text = draft.text;
    // A preset's exact value is used only while the field still shows that preset.
    let kg =
      draft.exact !== null && text === draftText(draft.exact) ? draft.exact : parseDecimal(text);
    // HCI-M1b N13: the label shows each limit to 4 significant figures, as the × chips fill it;
    // typing that shown limit means the exact limit, so label, chip and typed value agree.
    if (kg !== null && kg < min && draftText(kg) === draftText(min)) kg = min;
    if (kg !== null && kg > max && draftText(kg) === draftText(max)) kg = max;
    if (text.trim() === "") return fail("Enter a mass in kilograms.");
    if (kg === null) return fail("Enter a number, for example 6.4e23 for 6.4 × 10²³ kg.");
    if (kg < min || kg > max) return fail(`Enter a mass from ${lo} to ${hi} kg.`);
    if (kg === body.massKg)
      return fail("That is already the current mass. Enter a different value or cancel.");
    onDraft({ ...draft, error: null });
    const result = await onApply(index, kg);
    // On success the App discards drafts and moves focus once the rebuilt snapshot is installed.
    if (!result.ok) onDraft({ ...draft, error: result.message });
  }

  function onKeyDown(e: KeyboardEvent) {
    if (e.key === "Escape") {
      e.preventDefault();
      onCancel();
    }
  }

  const disabled = !gate.editable;
  if (!draft.open)
    return (
      <div className="editor-entry">
        <button
          id={MASS_TRIGGER_ID}
          type="button"
          className="btn"
          aria-expanded="false"
          disabled={disabled}
          aria-describedby={gate.reason ? `${uid}-gate` : undefined}
          onClick={() => {
            onDraft({ ...closedDraft(body), open: true });
            queueMicrotask(() => input.current?.focus());
          }}
        >
          Change {body.name}'s starting mass…
        </button>
        <GateNote gate={gate} id={`${uid}-gate`} />
      </div>
    );

  return (
    <form className="edit-form" noValidate onSubmit={submit} onKeyDown={onKeyDown}>
      <label htmlFor={`${uid}-mass`} className="field-label">
        New starting mass in kg, from {lo} to {hi}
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
        maxLength={MAX_NUMBER_INPUT}
        value={draft.text}
        aria-invalid={draft.error ? true : undefined}
        aria-describedby={`${uid}-err ${uid}-note`}
        onChange={(e) => onDraft({ ...draft, text: e.target.value, exact: null, error: null })}
      />
      <p id={`${uid}-err`} className="field-error">
        {draft.error}
      </p>
      {presets.length > 0 && (
        <fieldset className="presets">
          <legend>Fill from the catalog mass</legend>
          {presets.map((p) => (
            <button
              key={p.label}
              type="button"
              className="btn btn-small"
              onClick={() => onDraft({ ...draft, text: draftText(p.kg), exact: p.kg, error: null })}
            >
              {p.label}
            </button>
          ))}
        </fieldset>
      )}
      <p id={`${uid}-note`} className="hint">
        {massNote(body, epoch)} {lossText(gate.days)}
      </p>
      <div className="form-actions">
        <button type="submit" className="btn btn-primary" disabled={disabled}>
          Apply and restart
        </button>
        <button type="button" className="btn" onClick={onCancel}>
          Cancel
        </button>
      </div>
      <p className="hint">Escape also cancels.</p>
      <GateNote gate={gate} id={`${uid}-gate`} />
    </form>
  );
}

/** Removal with confirmation. Selection and focus are restored by the App. */
export function RemoveBody({
  body,
  index,
  count,
  gate,
  onRemove,
}: {
  body: EditorBody;
  index: number;
  count: number;
  gate: Gate;
  onRemove: (index: number) => Promise<EditResult>;
}) {
  const uid = useId();
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const blocked = body.catalogAnchor
    ? `${body.name} anchors this system and cannot be removed.`
    : body.catalogAnchor === false && count <= 2
      ? "At least two bodies must remain."
      : null;
  const reason = blocked ?? gate.reason;
  return (
    <div className="editor-entry">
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
      <p id={`${uid}-why`} className={reason ? "hint gate" : "hint"}>
        {reason ?? "Reset to the starting system brings removed bodies back."}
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
          {isNova(body)
            ? "Your Nova settings are discarded. You can add Nova again afterwards."
            : body.generated
              ? "Undo brings it back."
              : "Reset to the starting system brings it back."}
        </p>
      </ConfirmDialog>
    </div>
  );
}

/**
 * Add the single generated planet, Nova, to a catalog system. TASK-0101: the Earth-mass unit is the
 * fixed EARTH_MASS_KG, so Nova no longer needs a body named "Earth".
 */
export function NovaPanel({
  bodies,
  limits,
  gate,
  onAdd,
  onSelectNova,
  announce,
  epoch,
}: {
  epoch: boolean;
  bodies: readonly Body[];
  limits: Limits;
  /** TASK-0101: unused (fixed unit). Kept so App's call stays valid. */
  earthKg?: number | null;
  gate: Gate;
  onAdd: (orbitM: number, massKg: number) => Promise<EditResult>;
  onSelectNova: () => void;
  announce: (text: string) => void;
}) {
  const uid = useId();
  const [orbit, setOrbit] = useState("1.25");
  const [mass, setMass] = useState("1");
  const [errors, setErrors] = useState<{ orbit?: string; mass?: string; form?: string }>({});
  const orbitInput = useRef<HTMLInputElement>(null);
  const massInput = useRef<HTMLInputElement>(null);
  const hasNova = bodies.some(isNova);
  // The engine adds Nova only to a system of catalog bodies (lab.rs `add_planet`).
  const built = !hasNova && bodies.some((b) => b.generated);
  const earthKg = EARTH_MASS_KG;
  // Stable handlers for the StableInputs, so a snapshot does not re-render them (TASK-0062).
  const onOrbit = useCallback((e: { target: HTMLInputElement }) => {
    setOrbit(e.target.value);
    setErrors(({ orbit: _, ...rest }) => rest);
  }, []);
  const onMass = useCallback((e: { target: HTMLInputElement }) => {
    setMass(e.target.value);
    setErrors(({ mass: _, ...rest }) => rest);
  }, []);

  // Validation happens in the units the learner typed; conversion roundoff alone is absorbed.
  const minAu = limits.addOrbitMinM / AU_M;
  const maxAu = limits.addOrbitMaxM / AU_M;
  const minE = limits.addMassMinKg / earthKg;
  const maxE = limits.addMassMaxKg / earthKg;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!gate.editable) return;
    const next: typeof errors = {};
    const au = parseDecimal(orbit);
    const earths = parseDecimal(mass);
    if (au === null || !inRange(au, minAu, maxAu))
      next.orbit = `Enter an orbit radius from ${boundText(minAu, "min")} to ${boundText(maxAu, "max")} AU.`;
    if (earths === null || !inRange(earths, minE, maxE))
      next.mass = `Enter a mass from ${boundText(minE, "min")} to ${earthMassesText(boundText(maxE, "max"))}.`;
    setErrors(next);
    if (au === null || earths === null || next.orbit || next.mass) {
      announce(`Not applied. ${[next.orbit, next.mass].filter(Boolean).join(" ")}`);
      (next.orbit ? orbitInput : massInput).current?.focus();
      return;
    }
    const orbitM = clampRoundoff(au * AU_M, limits.addOrbitMinM, limits.addOrbitMaxM);
    const massKg = clampRoundoff(earths * earthKg, limits.addMassMinKg, limits.addMassMaxKg);
    const result = await onAdd(orbitM, massKg);
    if (!result.ok) setErrors({ form: result.message });
  }

  return (
    <section className="editor nova" aria-labelledby={`${uid}-h`} id={ADD_PLANET_ID} tabIndex={-1}>
      <h3 id={`${uid}-h`}>
        Add a planet <Tag kind="Generated" />
      </h3>
      <p className="hint">
        {`You can add one generated planet, Nova. It starts on an idealized circular orbit ${
          epoch
            ? "around the Sun in the reference plane, not from observations"
            : "at a synthetic phase"
        }. Its radius follows Earth's bulk density. This panel adds one Nova to a system of catalog bodies; for more bodies, or in a system made with Build, use the Build panel.`}
      </p>
      {hasNova ? (
        <>
          <p className="hint">Nova is already in the system. Remove it to add a different one.</p>
          <button type="button" className="btn btn-small" onClick={onSelectNova}>
            Select Nova
          </button>
        </>
      ) : built ? (
        <p className="hint gate">
          Nova can't be added here: this system has bodies added with Build. Use the Build panel to
          add more planets, moons or small bodies.
        </p>
      ) : (
        <form className="edit-form" noValidate onSubmit={submit}>
          <label htmlFor={`${uid}-orbit`} className="field-label">
            Orbit radius in AU, from {boundText(minAu, "min")} to {boundText(maxAu, "max")}
          </label>
          <StableInput
            ref={orbitInput}
            id={`${uid}-orbit`}
            className="field num"
            type="text"
            inputMode="decimal"
            autoComplete="off"
            maxLength={MAX_NUMBER_INPUT}
            value={orbit}
            aria-invalid={errors.orbit ? true : undefined}
            aria-describedby={`${uid}-orbit-err`}
            onChange={onOrbit}
          />
          <p id={`${uid}-orbit-err`} className="field-error">
            {errors.orbit}
          </p>
          <label htmlFor={`${uid}-mass`} className="field-label">
            Mass in Earth masses, from {boundText(minE, "min")} to {boundText(maxE, "max")}
          </label>
          <StableInput
            ref={massInput}
            id={`${uid}-mass`}
            className="field num"
            type="text"
            inputMode="decimal"
            autoComplete="off"
            maxLength={MAX_NUMBER_INPUT}
            value={mass}
            aria-invalid={errors.mass ? true : undefined}
            aria-describedby={`${uid}-mass-err`}
            onChange={onMass}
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
