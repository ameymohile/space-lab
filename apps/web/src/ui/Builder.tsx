// Build section (TASK-0030): add stars, companion stars and template bodies. Progressive
// disclosure: one entry button per action opens one form at a time. Every placement has a form
// alternative, so the canvas is never required; the canvas flow lives in App (Viewport.placement).
import {
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { getStarKindEntry, getTemplateEntry } from "../education/lab";
import type { Body, Vec3 } from "../model";
import type { BuilderOption } from "../sim/protocol";
import { Tag } from "./bits";
import {
  auText,
  binaryStars,
  circumbinaryAdvice,
  companionHosts,
  defaultHost,
  groupTemplates,
  isStar,
  MOON_TEMPLATE,
  massHint,
  solarText,
  sTypeWarning,
  unboundAnnouncement,
} from "./builderFlow";
import { pairName, pairOf } from "./Compare";
import type { Gate } from "./Editors";
import {
  AU_M,
  boundText,
  daysText,
  draftText,
  inRange,
  isNum,
  MAX_NUMBER_INPUT,
  parseDecimal,
  SECONDS_PER_DAY,
} from "./format";
import type { EditResult } from "./useSim";

export type BuildMode = "star" | "companion" | "body" | null;
export const BUILD_SECTION_ID = "build";
/** First field of each form, focused when a form opens (also from the App's refusal panel). */
export const buildFieldId = (mode: Exclude<BuildMode, null>) => `build-${mode}-first`;
export const BUILD_STAR_TRIGGER_ID = "build-star-trigger";
export const BUILD_BODY_TRIGGER_ID = "build-body-trigger";
/** Default star kind for the guided start (wasm-v1 star kind 1, Sun-like). */
const SUN_LIKE = 1;

export type BuilderProps = {
  bodies: readonly Body[];
  selected: number;
  starKinds: readonly BuilderOption[];
  templates: readonly BuilderOption[];
  gate: Gate;
  /** Observed-epoch preset: the engine keeps observed initial states, so no canvas placement. */
  epoch: boolean;
  mode: BuildMode;
  onMode: (mode: BuildMode) => void;
  /** What is being placed in the view, if anything. */
  placing: string | null;
  onCancelPlace: () => void;
  onPlaceStar: (kind: BuilderOption) => void;
  onPlaceBody: (template: BuilderOption, host: number, massKg: number | null) => void;
  /**
   * TASK-0103 M2: places a body on a circular orbit around both stars of a binary (addBody, then
   * setState, as one undo step; `placeCircumbinary` in builderFlow). The "Both stars" host is
   * offered only when this is given.
   */
  onPlaceCircumbinary?: (
    template: BuilderOption,
    stars: readonly [number, number],
    orbitM: number,
    massKg: number | null,
  ) => void;
  addStar: (kind: BuilderOption, positionM: Vec3, velocityMS: Vec3) => Promise<EditResult>;
  addCompanion: (kind: BuilderOption, host: number, separationM: number) => Promise<EditResult>;
  addBody: (
    template: BuilderOption,
    host: number,
    orbitM: number,
    massKg: number | null,
  ) => Promise<EditResult>;
  announce: (text: string) => void;
};

/**
 * CODEX-APP-M1c #1: a form keeps its host by name, so an edit that reorders or removes bodies
 * cannot retarget it. The name is resolved against the bodies shown now (render) and again at
 * submit; a host that is gone is said at the field, never skipped silently.
 */
const goneText = (name: string) => `${name} is no longer in the system. Choose another host.`;

/** A select's placeholder for a host that is gone, so the select does not show another body. */
function GoneOption({ name }: { name: string }) {
  return (
    <option value={name} disabled>
      {name} (no longer in the system)
    </option>
  );
}

function lossText(days: number | null): string {
  return isNum(days) && days > 0
    ? `Adding discards the current ${daysText(days)} simulated days and restarts at day 0, paused.`
    : "Adding restarts the run at day 0, paused.";
}

/** A one-line Learn disclosure from the education entry, when there is one. */
function LearnMore({
  entryTitle,
  text,
}: {
  entryTitle: string | undefined;
  text: string | undefined;
}) {
  if (!entryTitle || !text) return null;
  return (
    <details className="build-learn">
      <summary>Learn: {entryTitle}</summary>
      <p>{text}</p>
    </details>
  );
}

function NumberField({
  id,
  label,
  value,
  error,
  onChange,
  inputRef,
  hint,
}: {
  id: string;
  label: ReactNode;
  value: string;
  error: string | undefined;
  onChange: (v: string) => void;
  inputRef?: Ref<HTMLInputElement>;
  /** Guidance under the field (TASK-0103), read with it by screen readers. */
  hint?: ReactNode;
}) {
  return (
    <>
      <label htmlFor={id} className="field-label">
        {label}
      </label>
      <input
        ref={inputRef}
        id={id}
        className="field num"
        type="text"
        inputMode="decimal"
        autoComplete="off"
        spellCheck={false}
        maxLength={MAX_NUMBER_INPUT}
        value={value}
        aria-invalid={error ? true : undefined}
        aria-describedby={hint ? `${id}-err ${id}-hint` : `${id}-err`}
        onChange={(e) => onChange(e.target.value)}
      />
      <p id={`${id}-err`} className="field-error">
        {error}
      </p>
      {hint && (
        <div id={`${id}-hint`} className="hint build-orbit-hint">
          {hint}
        </div>
      )}
    </>
  );
}

/** Star types as radios: name, default mass and the mass limits (recognition, not recall). */
function StarKindPicker({
  kinds,
  value,
  onChange,
  firstId,
}: {
  kinds: readonly BuilderOption[];
  value: number;
  onChange: (id: number) => void;
  firstId: string;
}) {
  const entry = getStarKindEntry(value);
  return (
    <>
      <fieldset className="build-kinds">
        <legend>Star type</legend>
        {kinds.map((k, i) => (
          <label key={k.id} className="pick build-kind">
            <input
              id={i === 0 ? firstId : undefined}
              type="radio"
              name={`${firstId}-kind`}
              checked={k.id === value}
              onChange={() => onChange(k.id)}
            />
            <span className="pick-name">{k.name}</span>
            <span className="pick-note">
              {solarText(k.defaultKg)}; limits {solarText(k.minKg)} to {solarText(k.maxKg)}
            </span>
          </label>
        ))}
      </fieldset>
      <p className="hint">
        A new star gets its type's default mass. Change it afterwards with "Change starting mass",
        within the limits shown.
      </p>
      <LearnMore entryTitle={entry?.title} text={entry?.beginner} />
    </>
  );
}

function FormActions({ children, onCancel }: { children: ReactNode; onCancel: () => void }) {
  return (
    <div className="form-actions">
      {children}
      <button type="button" className="btn" onClick={onCancel}>
        Cancel
      </button>
    </div>
  );
}

function StarForm(p: BuilderProps & { close: () => void }) {
  const uid = useId();
  const first = p.bodies.length === 0;
  const [kind, setKind] = useState(
    p.starKinds.some((k) => k.id === SUN_LIKE) ? SUN_LIKE : (p.starKinds[0]?.id ?? 0),
  );
  const [x, setX] = useState("0");
  const [y, setY] = useState("0");
  const [errors, setErrors] = useState<{ x?: string; y?: string; form?: string }>({});
  const option = p.starKinds.find((k) => k.id === kind);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!option || !p.gate.editable) return;
    const ax = parseDecimal(x);
    const ay = parseDecimal(y);
    const next: typeof errors = {};
    if (ax === null) next.x = "Enter x in au, for example 0 or -1.5.";
    if (ay === null) next.y = "Enter y in au, for example 0 or 2.";
    setErrors(next);
    if (ax === null || ay === null) {
      p.announce(`Not applied. ${[next.x, next.y].filter(Boolean).join(" ")}`);
      document.getElementById(`${uid}-${next.x ? "x" : "y"}`)?.focus();
      return;
    }
    const result = await p.addStar(option, [ax * AU_M, ay * AU_M, 0], [0, 0, 0]);
    if (!result.ok) setErrors({ form: result.message });
  }

  return (
    <form
      className="edit-form build-form"
      noValidate
      onSubmit={submit}
      onKeyDown={closeOnEscape(p.close)}
    >
      <h4>{first ? "Add the first star" : "Add a star"}</h4>
      <StarKindPicker
        kinds={p.starKinds}
        value={kind}
        onChange={setKind}
        firstId={buildFieldId("star")}
      />
      <p className="build-where">Where</p>
      <button
        id="build-star-place"
        type="button"
        className="btn"
        disabled={!p.gate.editable || !option}
        onClick={() => option && p.onPlaceStar(option)}
      >
        Place in view…
      </button>
      <p className="hint">
        Click the view to place it at rest, or press and drag to give it a starting velocity.
      </p>
      <fieldset className="build-alt">
        <legend>Or place by coordinates, at rest</legend>
        <NumberField
          id={`${uid}-x`}
          label="x in au"
          value={x}
          error={errors.x}
          onChange={(v) => {
            setX(v);
            setErrors(({ x: _, ...rest }) => rest);
          }}
        />
        <NumberField
          id={`${uid}-y`}
          label="y in au"
          value={y}
          error={errors.y}
          onChange={(v) => {
            setY(v);
            setErrors(({ y: _, ...rest }) => rest);
          }}
        />
      </fieldset>
      {!first && (
        <p className="hint">
          Two stars at rest fall straight into each other. For a binary, use "Add a companion star".
        </p>
      )}
      <p className="hint">{lossText(p.gate.days)}</p>
      <FormActions onCancel={p.close}>
        <button type="submit" className="btn btn-primary" disabled={!p.gate.editable}>
          Add {option?.name ?? "star"} at these coordinates
        </button>
      </FormActions>
      <p className="field-error">{errors.form}</p>
    </form>
  );
}

function CompanionForm(p: BuilderProps & { close: () => void }) {
  const uid = useId();
  const hosts = companionHosts(p.bodies);
  const nameOf = (i: number | undefined) => (i === undefined ? null : (p.bodies[i]?.name ?? null));
  const [hostName, setHostName] = useState<string | null>(() =>
    nameOf(hosts.includes(p.selected) ? p.selected : hosts[0]),
  );
  const found = hostName === null ? -1 : p.bodies.findIndex((b) => b.name === hostName);
  const host = hosts.includes(found) ? found : Number.NaN;
  const gone = hostName !== null && Number.isNaN(host) ? goneText(hostName) : undefined;
  const hostError =
    gone ?? (hostName === null ? "Choose the star the companion orbits." : undefined);
  const [kind, setKind] = useState(p.starKinds[0]?.id ?? 0);
  const [sep, setSep] = useState("1");
  const [errors, setErrors] = useState<{ sep?: string; form?: string }>({});
  const option = p.starKinds.find((k) => k.id === kind);
  const hostBody = p.bodies[host];

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!p.gate.editable) return;
    if (!option || !hostBody || hostError) {
      const message = hostError ?? "Choose a star kind.";
      p.announce(`Not applied. ${message}`);
      document.getElementById(buildFieldId("companion"))?.focus();
      return;
    }
    const au = parseDecimal(sep);
    const minAu = hostBody.radiusM / AU_M;
    if (au === null || !(au > minAu)) {
      const message = `Enter a separation in au greater than ${boundText(minAu, "min")} (${hostBody.name}'s radius).`;
      setErrors({ sep: message });
      p.announce(`Not applied. ${message}`);
      document.getElementById(`${uid}-sep`)?.focus();
      return;
    }
    const result = await p.addCompanion(option, host, au * AU_M);
    if (!result.ok) setErrors({ form: result.message });
  }

  return (
    <form
      className="edit-form build-form"
      noValidate
      onSubmit={submit}
      onKeyDown={closeOnEscape(p.close)}
    >
      <h4>Add a companion star</h4>
      <label htmlFor={buildFieldId("companion")} className="field-label">
        Companion of
      </label>
      <select
        id={buildFieldId("companion")}
        className="field"
        value={hostName ?? ""}
        aria-invalid={hostError ? true : undefined}
        aria-describedby={`${uid}-host-err`}
        onChange={(e) => setHostName(e.target.value)}
      >
        {gone && hostName && <GoneOption name={hostName} />}
        {hosts.map((i) => (
          <option key={p.bodies[i]?.name} value={p.bodies[i]?.name}>
            {p.bodies[i]?.name}
          </option>
        ))}
      </select>
      <p id={`${uid}-host-err`} className="field-error">
        {hostError}
      </p>
      <StarKindPicker kinds={p.starKinds} value={kind} onChange={setKind} firstId={`${uid}-k`} />
      <NumberField
        id={`${uid}-sep`}
        label="Separation in au"
        value={sep}
        error={errors.sep}
        onChange={(v) => {
          setSep(v);
          setErrors({});
        }}
      />
      <p className="hint">
        The pair starts on a mutual circular orbit about their centre of mass, which keeps{" "}
        {hostBody?.name ?? "the host"}'s current position and velocity. No placement is needed.{" "}
        {lossText(p.gate.days)}
      </p>
      <FormActions onCancel={p.close}>
        <button type="submit" className="btn btn-primary" disabled={!p.gate.editable}>
          Add companion and restart
        </button>
      </FormActions>
      <p className="field-error">{errors.form}</p>
    </form>
  );
}

function BodyForm(p: BuilderProps & { close: () => void }) {
  const uid = useId();
  const groups = groupTemplates(p.templates);
  const [template, setTemplate] = useState(
    p.templates.find((t) => t.name === "Super-Earth")?.id ?? p.templates[0]?.id ?? 0,
  );
  const option = p.templates.find((t) => t.id === template);
  // null: follow the default for the selection and template; a body name once the learner picks.
  const [hostPick, setHostPick] = useState<string | null>(null);
  // TASK-0103 M2: "Both stars (circumbinary)" when the system has exactly two stars.
  const pair = p.onPlaceCircumbinary ? binaryStars(p.bodies) : null;
  const both = hostPick === BOTH_STARS ? pair : null;
  const bothGone =
    hostPick === BOTH_STARS && !pair
      ? "The system no longer has exactly two stars. Choose another host."
      : undefined;
  const picked =
    hostPick === null || hostPick === BOTH_STARS
      ? null
      : p.bodies.findIndex((b) => b.name === hostPick);
  const gone = bothGone ?? (picked === -1 && hostPick !== null ? goneText(hostPick) : undefined);
  const host = picked === null ? (defaultHost(p.bodies, p.selected, template) ?? 0) : picked;
  const hostBody = gone ? undefined : p.bodies[host];
  const hostError = gone ?? (both || hostBody ? undefined : "There is no body to orbit yet.");
  const pairNames = both ? both.map((i) => p.bodies[i]?.name ?? "a star") : null;
  const [mass, setMass] = useState(option ? draftText(option.defaultKg) : "");
  const [orbit, setOrbit] = useState<string | null>(null);
  const suggested = both ? circumbinaryAdvice(p.bodies, both, Number.NaN).suggestedM : Number.NaN;
  const orbitText = orbit ?? (both ? auText(suggested) : isStar(hostBody) ? "1" : "0.003");
  const orbitAu = parseDecimal(orbitText);
  const orbitM = orbitAu === null ? Number.NaN : orbitAu * AU_M;
  // Rules of thumb after Holman & Wiegert 1999 (builderFlow): guidance, never a refusal.
  const advice = both ? circumbinaryAdvice(p.bodies, both, orbitM) : null;
  const sWarning = !both && isNum(orbitM) ? sTypeWarning(p.bodies, host, orbitM) : null;
  const orbitHint = advice ? (
    <>
      <p>{advice.text}</p>
      {advice.warning && <p className="build-warning">{advice.warning}</p>}
    </>
  ) : sWarning ? (
    <p className="build-warning">{sWarning}</p>
  ) : undefined;
  const [errors, setErrors] = useState<{ mass?: string; orbit?: string; form?: string }>({});
  const entry = getTemplateEntry(template);

  /** The mass to send (null for the untouched default), or an error already shown. */
  function readMass(): number | null | false {
    if (!option) return false;
    if (mass === draftText(option.defaultKg)) return null;
    const kg = parseDecimal(mass);
    if (kg === null || !inRange(kg, option.minKg, option.maxKg)) {
      const message = `Enter a mass from ${boundText(option.minKg, "min")} to ${boundText(option.maxKg, "max")} kg.`;
      setErrors({ mass: message });
      p.announce(`Not applied. ${message}`);
      document.getElementById(`${uid}-mass`)?.focus();
      return false;
    }
    return kg;
  }

  /** Says why the host cannot be used, at the field and in the live region; false if it can. */
  function hostRefused(): boolean {
    if (!hostError) return false;
    p.announce(`Not applied. ${hostError}`);
    document.getElementById(`${uid}-host`)?.focus();
    return true;
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!option || !p.gate.editable || hostRefused()) return;
    if (both && advice && p.onPlaceCircumbinary) {
      const kg = readMass();
      if (kg === false) return;
      const au = parseDecimal(orbitText);
      const minAu = advice.separationM / AU_M;
      if (au === null || !(au > minAu)) {
        const message = `Enter an orbit radius in au greater than ${boundText(minAu, "min")} (the stars' separation).`;
        setErrors({ orbit: message });
        p.announce(`Not applied. ${message}`);
        document.getElementById(`${uid}-orbit`)?.focus();
        return;
      }
      p.onPlaceCircumbinary(option, both, au * AU_M, kg);
      return;
    }
    if (!hostBody) return;
    const kg = readMass();
    if (kg === false) return;
    const au = parseDecimal(orbitText);
    const minAu = hostBody.radiusM / AU_M;
    if (au === null || !(au > minAu)) {
      const message = `Enter an orbit radius in au greater than ${boundText(minAu, "min")} (${hostBody.name}'s radius).`;
      setErrors({ orbit: message });
      p.announce(`Not applied. ${message}`);
      document.getElementById(`${uid}-orbit`)?.focus();
      return;
    }
    const result = await p.addBody(option, host, au * AU_M, kg);
    if (!result.ok) setErrors({ form: result.message });
  }

  function placeInView() {
    if (!option || hostRefused() || !hostBody || both) return;
    const kg = readMass();
    if (kg !== false) p.onPlaceBody(option, host, kg);
  }

  const shownKg = parseDecimal(mass);
  return (
    <form
      className="edit-form build-form"
      noValidate
      onSubmit={submit}
      onKeyDown={closeOnEscape(p.close)}
    >
      <h4>Add a planet, moon or small body</h4>
      <label htmlFor={buildFieldId("body")} className="field-label">
        Body
      </label>
      <select
        id={buildFieldId("body")}
        className="field"
        value={template}
        onChange={(e) => {
          const id = Number(e.target.value);
          const next = p.templates.find((t) => t.id === id);
          setTemplate(id);
          if (next) setMass(draftText(next.defaultKg));
          setErrors({});
        }}
      >
        {groups.map((g) => (
          <optgroup key={g.label} label={g.label}>
            {g.options.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
      {option && (
        <p className="hint">
          {option.id <= 9 ? <Tag kind="Measured (JPL/NASA)" /> : <Tag kind="Generated" />}{" "}
          {option.id <= 9
            ? `Starts from ${option.name}'s catalog mass and radius.`
            : "A representative body for this class, not a specific observed object."}
        </p>
      )}
      <LearnMore entryTitle={entry?.title} text={entry?.beginner} />
      <label htmlFor={`${uid}-host`} className="field-label">
        Orbits
      </label>
      <select
        id={`${uid}-host`}
        className="field"
        value={gone ? (hostPick ?? "") : both ? BOTH_STARS : (hostBody?.name ?? "")}
        aria-invalid={hostError ? true : undefined}
        aria-describedby={`${uid}-host-err`}
        onChange={(e) => {
          setHostPick(e.target.value);
          setOrbit(null);
        }}
      >
        {gone && hostPick && hostPick !== BOTH_STARS && <GoneOption name={hostPick} />}
        {bothGone && (
          <option value={BOTH_STARS} disabled>
            Both stars (no longer two stars)
          </option>
        )}
        {p.bodies.map((b) => (
          <option key={b.name} value={b.name}>
            {b.name}
            {isStar(b) ? " (star)" : ""}
          </option>
        ))}
        {pair && <option value={BOTH_STARS}>Both stars (circumbinary)</option>}
      </select>
      <p id={`${uid}-host-err`} className="field-error">
        {hostError}
      </p>
      {template === MOON_TEMPLATE && !both && isStar(hostBody) && (
        <p className="hint">To add a moon, choose the planet it orbits.</p>
      )}
      {option && (
        <NumberField
          id={`${uid}-mass`}
          label={
            <>
              Mass in kg, from {boundText(option.minKg, "min")} to {boundText(option.maxKg, "max")}
              <span className="sub">
                Default {draftText(option.defaultKg)} kg
                {isNum(shownKg) ? ` (${massHint(shownKg)})` : ""}
              </span>
            </>
          }
          value={mass}
          error={errors.mass}
          onChange={(v) => {
            setMass(v);
            setErrors(({ mass: _, ...rest }) => rest);
          }}
        />
      )}
      <p className="build-where">Where</p>
      <NumberField
        id={`${uid}-orbit`}
        label={
          pairNames
            ? `Circular orbit radius in au around the centre of mass of ${pairNames[0]} and ${pairNames[1]}`
            : `Circular orbit radius in au around ${hostBody?.name ?? "the host"}`
        }
        value={orbitText}
        error={errors.orbit}
        hint={orbitHint}
        onChange={(v) => {
          setOrbit(v);
          setErrors(({ orbit: _, ...rest }) => rest);
        }}
      />
      <p className="hint">{lossText(p.gate.days)}</p>
      <FormActions onCancel={p.close}>
        <button type="submit" className="btn btn-primary" disabled={!p.gate.editable}>
          Place on circular orbit at {orbitText.trim() || "…"} au
        </button>
        <button
          id="build-body-place"
          type="button"
          className="btn"
          disabled={!p.gate.editable || p.epoch || both !== null}
          aria-describedby={p.epoch ? `${uid}-epoch` : both ? `${uid}-both` : undefined}
          onClick={placeInView}
        >
          Place in view instead…
        </button>
      </FormActions>
      {both && !p.epoch && (
        <p id={`${uid}-both`} className="hint gate">
          Placing in the view orbits one body. Use this form for an orbit around both stars.
        </p>
      )}
      {p.epoch && (
        <p id={`${uid}-epoch`} className="hint gate">
          This system starts from observed positions, so new bodies go on a circular orbit here.
          Placing in the view works in the other starting systems.
        </p>
      )}
      <p className="field-error">{errors.form}</p>
    </form>
  );
}

/** Select value of the circumbinary host; never a body name (names come from the engine). */
const BOTH_STARS = "__both-stars__";

const closeOnEscape = (close: () => void) => (e: KeyboardEvent) => {
  if (e.key === "Escape") {
    e.preventDefault();
    close();
  }
};

/** Built bodies' derived orbits: confirms after an add (and during a run) what was made. */
function BuiltList({ bodies }: { bodies: readonly Body[] }) {
  const built = bodies.filter((b) => b.generated && !isStar(b));
  if (built.length === 0) return null;
  return (
    <div className="build-built">
      <p className="build-where" id="built-h">
        Bodies you added <Tag kind="Simulated" />
      </p>
      <ul aria-labelledby="built-h">
        {built.map((b) => {
          // wasm-v1.16: a circumbinary body's host is the pair, named for both stars.
          const pair = pairOf(bodies, b);
          const host = pair
            ? pairName(pair[0], pair[1])
            : b.derived.host === null
              ? null
              : bodies[b.derived.host]?.name;
          const period = b.derived.periodS;
          return (
            <li key={b.name}>
              <span className="pick-name">{b.name}</span>{" "}
              {host && isNum(b.derived.semiMajorAxisM)
                ? `orbits ${host}, a ${auText(b.derived.semiMajorAxisM)} au, period ${isNum(period) ? daysText(period / SECONDS_PER_DAY) : "—"} days`
                : "not bound to a host (no period)"}
            </li>
          );
        })}
      </ul>
      <p className="hint">
        Osculating values from the current state, relative to the host (for both stars, their centre
        of mass and combined mass).
      </p>
    </div>
  );
}

export function Builder(p: BuilderProps) {
  const uid = useId();
  const gateId = `${uid}-gate`;
  const trigger = useRef<string | null>(null);
  const { bodies, mode, gate } = p;
  const ready = p.starKinds.length > 0 && p.templates.length > 0;
  const hasStar = bodies.some((b) => isStar(b));
  const hasCompanionHost = companionHosts(bodies).length > 0;
  // TASK-0103 M2: say once per run, politely, when a body is no longer bound to any star.
  const unbound = useRef<Set<string> | null>(null);
  const { announce } = p;
  useEffect(() => {
    const next = unboundAnnouncement(unbound.current, bodies, gate.days);
    unbound.current = next.known;
    if (next.text) announce(next.text);
  }, [bodies, gate.days, announce]);

  function open(next: Exclude<BuildMode, null>, from: string) {
    trigger.current = from;
    p.onMode(next);
    queueMicrotask(() => document.getElementById(buildFieldId(next))?.focus());
  }
  function close() {
    p.onMode(null);
    const back = trigger.current;
    queueMicrotask(() => back && document.getElementById(back)?.focus());
  }

  const describedBy = gate.reason ? gateId : undefined;
  const entry = (id: string, next: Exclude<BuildMode, null>, label: string, why?: string) => (
    <div className="editor-entry">
      <button
        id={id}
        type="button"
        className="btn"
        aria-expanded={mode === next}
        disabled={!gate.editable || why !== undefined}
        aria-describedby={why ? `${id}-why` : describedBy}
        onClick={() => (mode === next ? close() : open(next, id))}
      >
        {label}
      </button>
      {why && (
        <p id={`${id}-why`} className="hint gate">
          {why}
        </p>
      )}
    </div>
  );

  // While placing, the open form keeps its draft but takes no second action.
  const formProps = p.placing ? { ...p, gate: { ...gate, editable: false, reason: null } } : p;
  const form =
    mode === "star" ? (
      <StarForm {...formProps} close={close} />
    ) : mode === "companion" ? (
      <CompanionForm {...formProps} close={close} />
    ) : mode === "body" ? (
      <BodyForm {...formProps} close={close} />
    ) : null;

  return (
    <section
      className="editor builder"
      aria-labelledby={`${uid}-h`}
      id={BUILD_SECTION_ID}
      tabIndex={-1}
    >
      <h3 id={`${uid}-h`}>{bodies.length === 0 ? "Start with a star" : "Build"}</h3>
      {p.placing && (
        <div className="build-placing">
          <p>
            Placing {p.placing} in the view. Click or drag on the view, or use the arrow keys in its
            placement panel.
          </p>
          <button type="button" className="btn" onClick={p.onCancelPlace}>
            Cancel placing
          </button>
        </div>
      )}
      {!ready ? (
        <p className="hint">The builder options appear once the engine loads.</p>
      ) : bodies.length === 0 && mode === null ? (
        <>
          <p className="hint">
            Empty space has no bodies yet. Add a star first; planets and moons need something to
            orbit, and a run needs at least two bodies.
          </p>
          <button
            id={BUILD_STAR_TRIGGER_ID}
            type="button"
            className="btn btn-primary"
            disabled={!gate.editable}
            aria-describedby={describedBy}
            onClick={() => open("star", BUILD_STAR_TRIGGER_ID)}
          >
            Add a star…
          </button>
        </>
      ) : mode !== null ? (
        form
      ) : (
        <>
          {bodies.length === 1 && hasStar && (
            <p className="hint build-next">Next: add a planet. A run needs at least two bodies.</p>
          )}
          {entry(
            BUILD_BODY_TRIGGER_ID,
            "body",
            "Add a planet, moon or small body…",
            hasStar ? undefined : "Add a star first, so the new body has something to orbit.",
          )}
          {entry(BUILD_STAR_TRIGGER_ID, "star", "Add a star…")}
          {entry(
            "build-companion-trigger",
            "companion",
            "Add a companion star…",
            hasCompanionHost ? undefined : "Companions orbit a star you added with Add a star.",
          )}
        </>
      )}
      {gate.reason && !p.placing && (
        <p id={gateId} className="hint gate">
          {gate.reason}
        </p>
      )}
      <BuiltList bodies={bodies} />
    </section>
  );
}
