// TASK-0044 "What if?" guided experiments (design brief, Learning). Each card asks a question,
// invites a prediction, then runs the experiment through the normal edit paths: load a preset,
// then the same edits a learner could make by hand (replaceStar, setMass, removeBody, addBody +
// setState). The run is therefore undone by Reset, kept in the edit log, and saved and replayed
// by the library. The card then shows measured values (before the edit, and now, live while the
// run plays) next to the science and its limits from the education catalog.
import { memo, useEffect, useId, useRef, useState } from "react";
import { type Entry, getEntry } from "../education/lab";
import type { Body, Snapshot, Vec3 } from "../model";
import { BLACK_HOLE_KIND } from "../persistence/scenario";
import { ConfirmDialog, Tag } from "./bits";
import { G } from "./builderFlow";
import type { Gate } from "./Editors";
import { AU_M, fixed, isNum, norm, significant } from "./format";
import { useSnapshot } from "./snapshotContext";
import type { EditResult, Sim } from "./useSim";

/** Preset ids (wasm-v1.2): 0 Inner System (idealized), 1 Solar System (JPL Horizons). */
const INNER = 0;
const HORIZONS = 1;
/** wasm-v1.3 template 4, Jupiter. */
const JUPITER_TEMPLATE = 4;
const L_SUN_W = 3.828e26;
const DAY_S = 86_400;

/**
 * The rogue planet's illustrative start: 5 au before the Sun along x, 2 au to the side, moving
 * at 30 km/s along +x (relative to the Sun). About 1.65 × escape speed there; a two-body
 * hyperbola with e ≈ 1.9 and perihelion ≈ 1.4 au, between Earth's and Mars's orbits.
 */
export const ROGUE_OFFSET_M: Vec3 = [-5 * AU_M, 2 * AU_M, 0];
export const ROGUE_VELOCITY_MS: Vec3 = [30_000, 0, 0];

type Choice = { id: string; label: string };
/** One measured row: a value read before the edit and the same value read live now. */
type Observation = {
  id: string;
  label: string;
  before: string;
  now: string;
  /** The live value in SI units for tests (data-value); null when there is none. */
  raw: number | null;
};

type Ops = {
  sim: Sim;
  /** Index of a body by name in the newest snapshot, or -1. */
  index: (name: string) => number;
};

type Experiment = {
  id: string;
  entryId: string;
  question: string;
  setup: string;
  preset: number;
  choices: readonly Choice[];
  /** The choice the physics supports. Shown gently, never as a grade. */
  expected: string;
  /** The body selected after the run. */
  focus: (snapshot: Snapshot | null) => string | null;
  apply: (ops: Ops) => Promise<EditResult>;
  observe: (baseline: Snapshot | null, now: Snapshot | null) => Observation[];
  /**
   * TASK-0104 (WALKTHROUGH-0100 M4): the verdict waits until the run has covered this span, so
   * the learner predicts, runs, then compares. `span` completes "…once the run has covered …".
   */
  reveal: { span: string; reached: (now: Snapshot | null) => boolean };
};

const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const refuse = (message: string): EditResult => ({ ok: false, code: "invalid", message });
const find = (s: Snapshot | null, name: string): Body | undefined =>
  s?.bodies.find((b) => b.name === name);
const NOT_THERE = "Not in the system";
const YEAR_DAYS = 365.25;
/** The span is covered once the run (restarted at day 0 by the experiment) has reached `days`. */
const after = (days: number) => (now: Snapshot | null) =>
  now !== null && now.elapsedS >= days * DAY_S;
const EARTH_ORBIT = { span: "one Earth orbit (365 days)", reached: after(YEAR_DAYS) };

const auText = (b: Body | undefined): string =>
  b
    ? isNum(b.derived.semiMajorAxisM)
      ? `${fixed(b.derived.semiMajorAxisM / AU_M, 6)} au`
      : "No bound orbit"
    : NOT_THERE;
const teqText = (b: Body | undefined): string =>
  b
    ? isNum(b.derived.equilibriumK)
      ? `${fixed(b.derived.equilibriumK, 0)} K`
      : "None: no luminous star"
    : NOT_THERE;
const eccText = (b: Body | undefined): string =>
  b ? (isNum(b.derived.eccentricity) ? fixed(b.derived.eccentricity, 5) : "Unbound") : NOT_THERE;
const periodText = (b: Body | undefined): string =>
  b
    ? isNum(b.derived.periodS)
      ? `${significant(b.derived.periodS / DAY_S, 6)} days`
      : "No bound orbit"
    : NOT_THERE;

/** The first star or black hole: the catalog Sun, or what replaced it. */
const primary = (s: Snapshot | null): Body | undefined =>
  s?.bodies.find((b) => b.kind === "star" || b.kind === "blackHole");

/** Speed relative to the primary, and the escape speed √(2G(M + m)/r) at the current distance. */
function flyby(s: Snapshot | null, name: string) {
  const rogue = find(s, name);
  const sun = primary(s);
  if (!rogue || !sun) return null;
  const r = norm(sub(rogue.positionM, sun.positionM));
  const v = norm(sub(rogue.velocityMS, sun.velocityMS));
  return { r, v, escape: Math.sqrt((2 * G * (sun.massKg + rogue.massKg)) / r) };
}

/** The rogue is the last body the experiment added: a Jupiter-template body named "Jupiter n". */
const rogueName = (s: Snapshot | null): string | null =>
  s?.bodies.filter((b) => b.generated && b.kind === "planet" && /^Jupiter \d+$/.test(b.name)).at(-1)
    ?.name ?? null;

const auObservation = (baseline: Snapshot | null, now: Snapshot | null): Observation => ({
  id: "earth-a",
  label: "Earth’s semi-major axis",
  before: auText(find(baseline, "Earth")),
  now: auText(find(now, "Earth")),
  raw: find(now, "Earth")?.derived.semiMajorAxisM ?? null,
});

export const EXPERIMENTS: readonly Experiment[] = [
  {
    id: "black-hole",
    entryId: "what-if-black-hole-sun",
    question: "Replace the Sun with a black hole of the same mass",
    setup:
      "Loads the Solar System (JPL Horizons) and turns the Sun into a black hole with exactly the Sun’s mass, position and velocity.",
    preset: HORIZONS,
    choices: [
      { id: "spiral", label: "Earth spirals into the black hole" },
      { id: "same-orbit", label: "Earth keeps its orbit, but sunlight and heat are gone" },
      { id: "escape", label: "Earth flies off into space" },
    ],
    expected: "same-orbit",
    reveal: EARTH_ORBIT,
    focus: () => "Earth",
    apply: ({ sim, index }) => {
      const i = index("Sun");
      if (i < 0) return Promise.resolve(refuse("The Sun is not in the system."));
      return sim.replaceStar(i, "Sun", BLACK_HOLE_KIND, true);
    },
    observe: (baseline, now) => {
      const before = primary(baseline);
      const after = primary(now);
      return [
        auObservation(baseline, now),
        {
          id: "earth-teq",
          label: "Earth’s equilibrium temperature",
          before: teqText(find(baseline, "Earth")),
          now: teqText(find(now, "Earth")),
          raw: find(now, "Earth")?.derived.equilibriumK ?? null,
        },
        {
          id: "sun-l",
          label: "Central body’s luminosity",
          before: isNum(before?.luminosityW)
            ? `${significant(before.luminosityW / L_SUN_W, 4)} L☉`
            : "None",
          now: isNum(after?.luminosityW)
            ? `${significant(after.luminosityW / L_SUN_W, 4)} L☉`
            : `None (${after?.name ?? "no star"})`,
          raw: after?.luminosityW ?? null,
        },
      ];
    },
  },
  {
    id: "double-jupiter",
    entryId: "what-if-double-jupiter",
    question: "Double Jupiter’s mass",
    setup:
      "Loads the Solar System (JPL Horizons) and doubles Jupiter’s mass. The observed starting positions and velocities are kept.",
    preset: HORIZONS,
    choices: [
      { id: "fling", label: "The inner planets are flung out of the Solar System" },
      { id: "fall", label: "Jupiter falls towards the Sun" },
      { id: "slight", label: "Orbits change only slightly over decades" },
    ],
    expected: "slight",
    reveal: {
      span: "12 years, about one orbit of Jupiter",
      reached: after(12 * YEAR_DAYS),
    },
    focus: () => "Jupiter",
    apply: ({ sim, index }) => {
      const i = index("Jupiter");
      const jupiter = sim.latestSnapshot()?.bodies[i];
      if (!jupiter) return Promise.resolve(refuse("Jupiter is not in the system."));
      return sim.setMass(i, "Jupiter", 2 * jupiter.massKg, true);
    },
    observe: (baseline, now) => {
      const before = find(baseline, "Jupiter");
      const after = find(now, "Jupiter");
      return [
        {
          id: "jupiter-mass",
          label: "Jupiter’s mass",
          before: before ? `${significant(before.massKg, 4)} kg` : NOT_THERE,
          now: after ? `${significant(after.massKg, 4)} kg` : NOT_THERE,
          raw: after?.massKg ?? null,
        },
        {
          id: "jupiter-period",
          label: "Jupiter’s orbital period",
          before: periodText(before),
          now: periodText(after),
          raw: after?.derived.periodS ?? null,
        },
        {
          id: "saturn-e",
          label: "Saturn’s eccentricity",
          before: eccText(find(baseline, "Saturn")),
          now: eccText(find(now, "Saturn")),
          raw: find(now, "Saturn")?.derived.eccentricity ?? null,
        },
      ];
    },
  },
  {
    id: "no-jupiter",
    entryId: "what-if-no-jupiter",
    question: "Remove Jupiter",
    setup: "Loads the Solar System (JPL Horizons) and removes Jupiter.",
    preset: HORIZONS,
    choices: [
      { id: "earth-same", label: "Earth’s orbit stays almost the same" },
      { id: "drift", label: "The other planets drift outward" },
      { id: "saturn", label: "Saturn moves into Jupiter’s place" },
    ],
    expected: "earth-same",
    reveal: EARTH_ORBIT,
    focus: () => "Saturn",
    apply: ({ sim, index }) => {
      const i = index("Jupiter");
      if (i < 0) return Promise.resolve(refuse("Jupiter is not in the system."));
      return sim.removeBody(i, "Jupiter", true);
    },
    observe: (baseline, now) => [
      {
        id: "jupiter",
        label: "Jupiter",
        before: find(baseline, "Jupiter") ? "Present" : NOT_THERE,
        now: find(now, "Jupiter") ? "Present" : "Removed",
        raw: now ? now.bodies.length : null,
      },
      auObservation(baseline, now),
      {
        id: "saturn-e",
        label: "Saturn’s eccentricity",
        before: eccText(find(baseline, "Saturn")),
        now: eccText(find(now, "Saturn")),
        raw: find(now, "Saturn")?.derived.eccentricity ?? null,
      },
    ],
  },
  {
    id: "rogue-planet",
    entryId: "what-if-rogue-planet",
    question: "Send a rogue planet through the inner Solar System",
    setup:
      "Loads the Inner System (idealized), adds a body with Jupiter’s mass, and places it 5 au out and 2 au to the side, moving at 30 km/s relative to the Sun: faster than escape speed. The path is illustrative.",
    preset: INNER,
    choices: [
      { id: "captured", label: "The Sun captures it into an orbit" },
      { id: "passes", label: "It swings past once and leaves" },
      { id: "crash", label: "It falls into the Sun" },
    ],
    expected: "passes",
    reveal: {
      span: "the rogue planet’s closest approach to the Sun",
      // Past closest approach once it moves away from the Sun: (r − r☉) · (v − v☉) > 0.
      reached: (now) => {
        const name = rogueName(now);
        const rogue = name ? find(now, name) : undefined;
        const sun = primary(now);
        if (!rogue || !sun) return false;
        const r = sub(rogue.positionM, sun.positionM);
        const v = sub(rogue.velocityMS, sun.velocityMS);
        return r[0] * v[0] + r[1] * v[1] + r[2] * v[2] > 0;
      },
    },
    focus: rogueName,
    apply: async ({ sim, index }) => {
      const template = sim.state.templates.find((t) => t.id === JUPITER_TEMPLATE);
      if (!template) return refuse("This build does not offer the Jupiter template.");
      const host = index("Sun");
      if (host < 0) return refuse("The Sun is not in the system.");
      const added = await sim.addBody(template, host, 5.2 * AU_M, null, { quiet: true });
      if (!added.ok) return added;
      const snapshot = sim.latestSnapshot();
      const name = rogueName(snapshot);
      const sun = find(snapshot, "Sun");
      if (!name || !sun) return refuse("The added planet could not be found.");
      const at = add(sun.positionM, ROGUE_OFFSET_M);
      const v = add(sun.velocityMS, ROGUE_VELOCITY_MS);
      return sim.setState(index(name), name, at, v, { quiet: true });
    },
    observe: (baseline, now) => {
      const name = rogueName(now);
      const f = name ? flyby(now, name) : null;
      return [
        {
          id: "rogue-distance",
          label: "Rogue planet’s distance from the Sun",
          before: NOT_THERE,
          now: f ? `${fixed(f.r / AU_M, 3)} au` : NOT_THERE,
          raw: f?.r ?? null,
        },
        {
          id: "rogue-speed",
          label: "Its speed / escape speed there",
          before: NOT_THERE,
          now: f
            ? `${fixed(f.v / 1000, 2)} / ${fixed(f.escape / 1000, 2)} km/s (${f.v > f.escape ? "unbound" : "bound"})`
            : NOT_THERE,
          raw: f ? f.v / f.escape : null,
        },
        auObservation(baseline, now),
      ];
    },
  },
];

type Status =
  | { kind: "idle" }
  | { kind: "running" }
  | { kind: "done"; baseline: Snapshot | null; predicted: string | null; revealed: boolean }
  | { kind: "failed"; message: string };

export type ExperimentsProps = {
  /**
   * The current sim, read when an experiment runs (TASK-0062: a stable getter, not the per-render
   * object, so the cards are not re-rendered by every snapshot).
   */
  getSim: () => Sim;
  gate: Pick<Gate, "editable" | "reason">;
  /** Running an experiment replaces the current run: confirm when that loses work. */
  confirmReplace: boolean;
  /**
   * True while the experiment's edits are in flight, so nothing else edits meanwhile. When it
   * ends, `focus` is the id of the element that takes focus (the result heading, or the Run
   * button after a failure), so the host does not move focus elsewhere (TASK-0062 item 3).
   */
  onBusy: (busy: boolean, focus?: string) => void;
  onSelect: (name: string) => void;
};

export const Experiments = memo(function Experiments({
  getSim,
  gate,
  confirmReplace,
  onBusy,
  onSelect,
}: ExperimentsProps) {
  // Running replaces the current run; when that loses work the card asks first, here.
  const [asking, setAsking] = useState(false);
  const confirmed = useRef<(() => void) | null>(null);
  // Stable, so the memoised cards keep their props between renders.
  const [ask] = useState(() => (run: () => void) => {
    confirmed.current = run;
    setAsking(true);
  });
  const [activeId, setActiveId] = useState<string | null>(null);
  return (
    <section className="editor experiments" aria-labelledby="experiments-h">
      <h3 id="experiments-h">What if? experiments</h3>
      <p className="hint">
        Predict, run, then compare. Each experiment loads a starting system and applies ordinary
        edits, so Reset undoes it and the library can save it.
      </p>
      <ul className="experiment-list">
        {EXPERIMENTS.map((x) => (
          <li key={x.id}>
            <ExperimentCard
              experiment={x}
              getSim={getSim}
              gate={gate}
              active={activeId === x.id}
              onActive={setActiveId}
              onBusy={onBusy}
              onSelect={onSelect}
              ask={confirmReplace ? ask : null}
            />
          </li>
        ))}
      </ul>
      <ConfirmDialog
        open={asking}
        title="Replace the current run?"
        confirmLabel="Run experiment"
        onClose={() => setAsking(false)}
        onConfirm={() => {
          const run = confirmed.current;
          confirmed.current = null;
          run?.();
        }}
      >
        <p>
          The experiment loads its own starting system. Your current run and its changes are
          discarded, and the run restarts at day 0, paused.
        </p>
      </ConfirmDialog>
    </section>
  );
});

const runId = (id: string) => `experiment-run-${id}`;
const resultId = (id: string) => `experiment-result-${id}`;

const ExperimentCard = memo(function ExperimentCard({
  experiment: x,
  getSim,
  gate,
  active,
  onActive,
  onBusy,
  onSelect,
  ask,
}: {
  experiment: Experiment;
  getSim: () => Sim;
  gate: Pick<Gate, "editable" | "reason">;
  active: boolean;
  onActive: (id: string) => void;
  onBusy: (busy: boolean, focus?: string) => void;
  onSelect: (name: string) => void;
  ask: ((run: () => void) => void) | null;
}) {
  const uid = useId();
  const [prediction, setPrediction] = useState<string | null>(null);
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const entry = getEntry(x.entryId);
  const running = status.kind === "running";
  // Land on the result once it is committed (the Run button was disabled meanwhile).
  const focusResult = useRef(false);
  useEffect(() => {
    if (status.kind !== "done" || !focusResult.current) return;
    focusResult.current = false;
    document.getElementById(resultId(x.id))?.focus();
  }, [status, x.id]);

  const run = async () => {
    const sim = getSim();
    const preset = sim.state.presets.find((p) => p.id === x.preset);
    if (!preset) {
      setStatus({ kind: "failed", message: "This build does not offer the starting system." });
      return;
    }
    onActive(x.id);
    setStatus({ kind: "running" });
    onBusy(true);
    // Where focus lands when the experiment ends; the host is told with onBusy(false).
    let landing = runId(x.id);
    const fail = (message: string) => {
      setStatus({ kind: "failed", message });
      sim.announce(`Experiment not completed. ${message}`);
      document.getElementById(runId(x.id))?.focus();
    };
    try {
      const loaded = await sim.loadPreset(preset, true);
      if (!loaded.ok) return fail(loaded.message);
      const baseline = sim.latestSnapshot();
      const index = (name: string) =>
        sim.latestSnapshot()?.bodies.findIndex((b) => b.name === name) ?? -1;
      const applied = await x.apply({ sim, index });
      if (!applied.ok) {
        return fail(`${applied.message} ${preset.name} is loaded without the experiment’s change.`);
      }
      focusResult.current = true;
      landing = resultId(x.id);
      setStatus({ kind: "done", baseline, predicted: prediction, revealed: false });
      const focus = x.focus(sim.latestSnapshot());
      if (focus) onSelect(focus);
      sim.announce(
        `Experiment ready: ${x.question}. Run restarted at day 0, paused. The verdict appears once the run has covered ${x.reveal.span}. Press Play to watch, or Reset to undo.`,
      );
    } finally {
      onBusy(false, landing);
    }
  };

  // Once shown, the verdict stays for this run. `focus` moves focus to it (an early compare: the
  // button that was pressed goes away); a span reached during playback only announces it.
  const focusVerdict = useRef(false);
  const reveal = (focus: boolean) => {
    focusVerdict.current = focus;
    setStatus((s) => (s.kind === "done" && !s.revealed ? { ...s, revealed: true } : s));
    if (!focus) {
      const predicted = status.kind === "done" ? status.predicted : prediction;
      getSim().announce(`${x.question}: ${feedback(x, predicted)}`);
    }
  };
  const revealed = status.kind === "done" && status.revealed;
  useEffect(() => {
    if (!revealed || !focusVerdict.current) return;
    focusVerdict.current = false;
    document.getElementById(verdictId(x.id))?.focus();
  }, [revealed, x.id]);

  const gateId = `${uid}-gate`;
  const disabled = !gate.editable || running;

  return (
    <details className="experiment" open={active || undefined}>
      <summary>{x.question}</summary>
      <p>{x.setup}</p>
      <fieldset className="experiment-predict" disabled={running}>
        <legend>What do you think will happen?</legend>
        {x.choices.map((c) => (
          <label key={c.id} className="experiment-choice">
            <input
              type="radio"
              name={`${uid}-prediction`}
              value={c.id}
              checked={prediction === c.id}
              onChange={() => setPrediction(c.id)}
            />
            {c.label}
          </label>
        ))}
        <p className="hint">Optional, and not graded: it is there so you can compare.</p>
      </fieldset>
      <button
        type="button"
        id={runId(x.id)}
        className="btn btn-primary"
        disabled={disabled}
        aria-describedby={gate.reason && !running ? gateId : undefined}
        onClick={() => (ask ? ask(() => void run()) : void run())}
      >
        {running ? "Running experiment…" : "Run experiment"}
      </button>
      {gate.reason && !running && (
        <p id={gateId} className="hint gate">
          {gate.reason}
        </p>
      )}
      {status.kind === "failed" && (
        <p className="experiment-error" role="alert">
          {status.message}
        </p>
      )}
      {status.kind === "done" && active && (
        <div className="experiment-result">
          <h4 id={resultId(x.id)} tabIndex={-1}>
            What happened
          </h4>
          {status.revealed ? (
            <p id={verdictId(x.id)} className="experiment-verdict" tabIndex={-1}>
              {feedback(x, status.predicted)}
            </p>
          ) : (
            <Pending experiment={x} onReveal={reveal} />
          )}
          <p className="hint">
            Values below update while the run plays. Press Play to watch, or Reset to undo.
          </p>
          <Observations experiment={x} baseline={status.baseline} />
          {entry && status.revealed && <Science entry={entry} />}
        </div>
      )}
    </details>
  );
});

const verdictId = (id: string) => `experiment-verdict-${id}`;

/**
 * Before the verdict (M4): names the span the run has to cover and offers an early compare.
 * Reads the snapshot to notice when the span is reached, then reveals without moving focus.
 */
function Pending({
  experiment: x,
  onReveal,
}: {
  experiment: Experiment;
  onReveal: (focus: boolean) => void;
}) {
  const now = useSnapshot();
  const reached = x.reveal.reached(now);
  // Armed by a snapshot that has not reached the span, so a snapshot left over from the run
  // before the experiment can never reveal it.
  const armed = useRef(false);
  if (!reached) armed.current = true;
  useEffect(() => {
    if (reached && armed.current) onReveal(false);
  }, [reached, onReveal]);
  return (
    <div className="experiment-pending">
      <p>
        The verdict and the explanation appear once the run has covered {x.reveal.span}. Press Play
        to watch it happen, or compare now.
      </p>
      <button type="button" className="btn" onClick={() => onReveal(true)}>
        Compare with my prediction
      </button>
    </div>
  );
}

/** The live values of a finished experiment: the only part of a card that reads the snapshot. */
function Observations({
  experiment: x,
  baseline,
}: {
  experiment: Experiment;
  baseline: Snapshot | null;
}) {
  const now = useSnapshot();
  return (
    <dl className="facts experiment-facts">
      {x.observe(baseline, now).map((o) => (
        <div className="fact" key={o.id}>
          <dt>
            {o.label} <Tag kind="Simulated" />
          </dt>
          <dd data-observation={o.id} data-value={o.raw ?? ""}>
            <span className="experiment-now">Now: {o.now}</span>
            <span className="sub">Before the change: {o.before}</span>
          </dd>
        </div>
      ))}
    </dl>
  );
}

function feedback(x: Experiment, predicted: string | null): string {
  const best = x.choices.find((c) => c.id === x.expected)?.label ?? "";
  if (predicted === null) return `You skipped the prediction. The physics says: ${best}.`;
  if (predicted === x.expected) return `Your prediction matches the physics: ${best}.`;
  const yours = x.choices.find((c) => c.id === predicted)?.label ?? predicted;
  return `You predicted: ${yours}. The physics points another way: ${best}. That is a common first guess; here is why.`;
}

const CLASS_TEXT: Record<Entry["classification"], string> = {
  observed: "Observed",
  "established-theory": "Established theory",
  approximation: "Approximation",
  generated: "Generated",
  hypothetical: "Hypothetical scenario",
  artistic: "Artistic",
};

function Science({ entry }: { entry: Entry }) {
  return (
    <div className="experiment-science">
      <p>
        <span className="tag">
          <span className="sr-only">Classification: </span>
          {CLASS_TEXT[entry.classification]}
        </span>
      </p>
      <p>{entry.beginner}</p>
      <details>
        <summary>The science and its limits</summary>
        <p>{entry.advanced}</p>
        {entry.equations?.map((eq) => (
          <p key={eq.plain}>
            <code className="equation">{eq.plain}</code>
            <span className="hint"> {eq.meaning}</span>
          </p>
        ))}
        <p className="learn-label">Established</p>
        <ul>
          {entry.established.map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ul>
        <p className="learn-label">Limitations</p>
        <ul>
          {entry.limitations.map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ul>
        <p className="learn-label">Sources</p>
        <ul className="learn-sources">
          {entry.sources.map((src) => (
            <li key={src.url}>
              <a href={src.url} target="_blank" rel="noopener noreferrer">
                {src.title}
                <span aria-hidden="true"> ↗</span>
                <span className="sr-only"> (external site, opens in a new tab)</span>
              </a>
              <span className="hint"> {src.publisher}</span>
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}
