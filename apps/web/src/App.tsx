import {
  memo,
  type MouseEvent as ReactMouseEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { Body, OverlayToggles, Placement, Vec3 } from "./model";
import { DEFAULT_OVERLAYS } from "./scene/overlays";
import { Viewport } from "./scene/Viewport";
import type { Preset } from "./sim/protocol";
import {
  BUILD_SECTION_ID,
  Builder,
  type BuilderProps,
  type BuildMode,
  buildFieldId,
} from "./ui/Builder";
import { ConfirmDialog, Tag } from "./ui/bits";
import { isStar, placeBody, placeCircumbinary, previewMu } from "./ui/builderFlow";
import { Compare } from "./ui/Compare";
import {
  ADD_PLANET_ID,
  closedDraft,
  type Gate,
  MASS_TRIGGER_ID,
  type MassDraft,
  MassEditor,
  NovaPanel,
  RemoveBody,
} from "./ui/Editors";
import { Experiments } from "./ui/Experiments";
import { FieldHelp } from "./ui/FieldHelp";
import { daysText, elapsedDays, isNova, tdbCalendar } from "./ui/format";
import { GRAPHS_HEADING_ID, Graphs } from "./ui/Graphs";
import { LabsNav } from "./ui/LabsNav";
import { LEARN_HEADING_ID, Learn } from "./ui/Learn";
import {
  LIBRARY_HEADING_ID,
  Library,
  type LibraryDeps,
  RestoreBanner,
  useLibrary,
} from "./ui/Library";
import { Merges } from "./ui/Merges";
import { DerivedFacts, Diagnostics, Readout } from "./ui/Readout";
import { SOUND_HEADING_ID, Sound } from "./ui/Sound";
import { StarAge } from "./ui/StarAge";
import { SnapshotContext } from "./ui/snapshotContext";
import { Tour } from "./ui/Tour";
import { PLAY_BUTTON_ID, Transport } from "./ui/Transport";
import { UndoBar, useUndo } from "./ui/Undo";
import { type Phase, type Sim, useSim } from "./ui/useSim";

const BODY_HEADING_ID = "body-heading";

function gateReason(phase: Phase, busy: boolean): string | null {
  if (busy) return "Applying the previous change…";
  switch (phase) {
    case "running":
      return "Pause the run to edit starting conditions.";
    case "loading":
      return "Waiting for the simulation engine to load.";
    case "load-failed":
      return "The simulation engine stopped. Use Retry to reload it.";
    default:
      return null;
  }
}

const NO_BODIES: readonly Body[] = [];

const radioId = (name: string) => `body-${name.replace(/\W+/g, "-")}`;

/**
 * A canvas placement in progress (TASK-0030). The host is kept by name, not index, and resolved
 * against the current bodies on every render and again at commit (STATE-M1c #3).
 */
type Placing = Readonly<{
  label: string;
  host: string | null;
  /** Mass (kg) of the body being placed, for the preview mu only. */
  previewKg: number;
  place: (host: number | null, positionM: Vec3, velocityMS: Vec3) => void;
}>;

/** wasm-v1.3 lists the builder's starting point as an idealized preset named "Empty space". */
const isEmptyPreset = (p: Preset) => p.epochJdTdb === null && /^empty\b/i.test(p.name);

/** Same breakpoint as the one-column layout in styles.css. */
const NARROW_QUERY = "(max-width: 900px)";
const subscribeNarrow = (onChange: () => void) => {
  const query = window.matchMedia(NARROW_QUERY);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
};
const useNarrow = () =>
  useSyncExternalStore(subscribeNarrow, () => window.matchMedia(NARROW_QUERY).matches);

/** HCI-M1b N8: moves focus (and so the inner scroll) to a section heading of the inspector. */
function jumpTo(e: ReactMouseEvent<HTMLAnchorElement>, id: string) {
  const target = document.getElementById(id);
  if (!target) return;
  e.preventDefault();
  target.focus();
  target.scrollIntoView({ block: "start" });
}

/** LabsNav takes one constant prop; memoised here, since LabsNav.tsx is outside TASK-0062. */
const StableLabsNav = memo(LabsNav);

type BodyPick = Readonly<{ name: string; generated: boolean }>;

/**
 * The body picker (TASK-0062). It takes names, not bodies, so a snapshot that only moves the
 * bodies does not re-render its radios (React re-sets each re-rendered input's name and type).
 */
const BodyPicker = memo(function BodyPicker({
  picks,
  selected,
  loaded,
  onSelect,
}: {
  picks: readonly BodyPick[];
  selected: string | undefined;
  loaded: boolean;
  onSelect: (name: string) => void;
}) {
  return (
    <fieldset className="picker" disabled={picks.length === 0}>
      <legend>Bodies</legend>
      {picks.length === 0 && (
        <p className="hint">
          {loaded
            ? "No bodies yet. Add a star below to begin."
            : "Bodies appear once the engine loads."}
        </p>
      )}
      <ul>
        {picks.map((b) => (
          <li key={b.name}>
            <label className="pick">
              <input
                id={radioId(b.name)}
                type="radio"
                name="body"
                checked={b.name === selected}
                onChange={() => onSelect(b.name)}
              />
              <span className="pick-name">{b.name}</span>
              {b.generated && <span className="pick-note">Generated</span>}
            </label>
          </li>
        ))}
      </ul>
    </fieldset>
  );
});

/** Body size and reference circles: view state only, so no snapshot re-renders them. */
const SizeAndGuides = memo(function SizeAndGuides({
  trueScale,
  onTrueScale,
  guides,
  onGuides,
}: {
  trueScale: boolean;
  onTrueScale: (on: boolean) => void;
  guides: boolean;
  onGuides: (on: boolean) => void;
}) {
  return (
    <>
      <fieldset className="segmented-field">
        <legend>Body size</legend>
        <div className="segmented">
          <label className="seg">
            <input
              type="radio"
              name="size"
              checked={!trueScale}
              onChange={() => onTrueScale(false)}
            />
            <span>Enhanced</span>
          </label>
          <label className="seg">
            <input
              type="radio"
              name="size"
              checked={trueScale}
              onChange={() => onTrueScale(true)}
            />
            <span>True scale</span>
          </label>
        </div>
        {/* TASK-0109: at every width the exaggeration tag sits on the control it labels (the
            mode bar no longer repeats the size mode; the legend explains it, with Help). */}
        {!trueScale && <Tag kind="Visual exaggeration" />}
      </fieldset>
      <label className="check">
        <input type="checkbox" checked={guides} onChange={(e) => onGuides(e.target.checked)} />
        <span>Starting reference circles</span>
      </label>
    </>
  );
});

/**
 * HCI-M1b N2: loading a system commits (with a dialog), so it is a set of buttons, not
 * selection-follows-focus radios. N10: the current system is text, not a disabled control, so it
 * stays readable while running. Memoised (TASK-0062).
 */
const PresetField = memo(function PresetField({
  presets,
  current,
  editable,
  reason,
  onAsk,
}: {
  presets: readonly Preset[];
  current: Preset | null;
  editable: boolean;
  reason: string | null;
  onAsk: (preset: Preset) => void;
}) {
  return (
    <fieldset className="preset-field" aria-describedby={reason ? "preset-why" : undefined}>
      <legend>Starting system</legend>
      <div className="preset-row">
        {current && (
          <span className="preset-current" id="preset-current">
            <span aria-hidden="true">✓ </span>
            <span className="sr-only">Current: </span>
            {current.name}
          </span>
        )}
        {presets
          .filter((p) => p.id !== current?.id)
          .map((p) => (
            <button
              key={p.id}
              type="button"
              className="btn btn-small"
              disabled={!editable}
              onClick={() => onAsk(p)}
            >
              Load {p.name}…
            </button>
          ))}
      </div>
      {reason && (
        <span id="preset-why" className="sr-only">
          {reason}
        </span>
      )}
    </fieldset>
  );
});

/** HCI-M1b N8: the inspector's section index. */
const SectionIndex = memo(function SectionIndex({ hasBody }: { hasBody: boolean }) {
  return (
    <nav className="section-index" aria-label="Inspector sections">
      <ul>
        {(
          [
            [BODY_HEADING_ID, hasBody ? "Selected body" : "Empty space"],
            [BUILD_SECTION_ID, "Build"],
            ...(hasBody ? [[GRAPHS_HEADING_ID, "Graphs"]] : []),
            ...(hasBody ? [[LEARN_HEADING_ID, "Learn"]] : []),
            [LIBRARY_HEADING_ID, "Library"],
            [SOUND_HEADING_ID, "Sound"],
          ] as const
        ).map(([id, text]) => (
          <li key={id}>
            <a href={`#${id}`} onClick={(e) => jumpTo(e, id)}>
              {text}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
});

/** Builder templates below this id start from a catalog body's measured mass and radius. */
const MEASURED_TEMPLATES = 10;
/**
 * TASK-0102 (WALKTHROUGH-0100 L7): the Bodies list tags generated data. A builder body made from
 * a measured template (Earth, Jupiter, the Moon...) keeps that body's catalog values, so it is not
 * tagged; zero-age stars, archetypes and Nova are.
 */
const generatedData = (b: Body) =>
  b.generated &&
  !(
    b.kind !== "star" &&
    b.kind !== "blackHole" &&
    b.originId !== null &&
    b.originId < MEASURED_TEMPLATES
  );

/** Body names and the Generated tag, as one string: equal strings mean an equal picker. */
const pickKey = (bodies: readonly Body[]) =>
  bodies.map((b) => `${b.name}\u0000${generatedData(b) ? 1 : 0}`).join("\u0001");

export function App() {
  const sim = useSim();
  const narrow = useNarrow();
  const { phase, snapshot, limits, halt, pending, transport, completed, customized } = sim.state;
  const rate = sim.state.pendingRate ?? sim.state.rate;
  const [selectedName, setSelectedName] = useState("Earth");
  const [trueScale, setTrueScale] = useState(false);
  const [guides, setGuides] = useState(true);
  // TASK-0038: overlay toggles live here so scenario v2 can save and restore them.
  const [overlays, setOverlays] = useState<OverlayToggles>(DEFAULT_OVERLAYS);
  const [confirmReset, setConfirmReset] = useState(false);
  // TASK-0105 (WALKTHROUGH-0100 L4): the recipe revision at which leaving for another lab paused
  // the run, so coming back shows a visible note until Play or the next change.
  const [pausedAway, setPausedAway] = useState<number | null>(null);
  const [askPreset, setAskPreset] = useState<Preset | null>(null);
  const [drafts, setDrafts] = useState<Record<string, MassDraft>>({});
  const [focusTarget, setFocusTarget] = useState<string | null>(null);
  const afterRemove = useRef<string | null>(null);
  const retrying = useRef(false);
  // TASK-0030 builder: the open form, the canvas placement, and a two-step add in progress.
  const [buildMode, setBuildMode] = useState<BuildMode>(null);
  const [placing, setPlacing] = useState<Placing | undefined>(undefined);
  const [building, setBuilding] = useState(false);
  const placeTrigger = useRef<string | null>(null);
  /** A placement an edit or experiment ended: its notice and focus wait until that settles. */
  const placementEnded = useRef<{ text: string; back: string | null; seq: number } | null>(null);
  /** Set by an experiment as it ends: the element its result put focus on. */
  const busyFocus = useRef<string | null>(null);
  const onExperimentBusy = useCallback((on: boolean, focus?: string) => {
    busyFocus.current = on ? null : (focus ?? null);
    setBuilding(on);
  }, []);
  /** Where focus goes if the focus target is missing when it is applied. */
  const focusFallback = useRef<string | null>(null);
  const selectedRef = useRef(selectedName);
  selectedRef.current = selectedName;
  // TASK-0062: memoised panels read the newest sim through this stable getter.
  const simRef = useRef<Sim>(sim);
  simRef.current = sim;
  const getSim = useCallback(() => simRef.current, []);

  const bodies = snapshot?.bodies ?? NO_BODIES;
  const bodiesRef = useRef(bodies);
  bodiesRef.current = bodies;
  // Same identity while the names and Generated flags are unchanged (TASK-0062).
  const key = pickKey(bodies);
  // biome-ignore lint/correctness/useExhaustiveDependencies: key is the content of the list
  const picks = useMemo<readonly BodyPick[]>(
    () => bodiesRef.current.map((b) => ({ name: b.name, generated: generatedData(b) })),
    [key],
  );
  const found = bodies.findIndex((b) => b.name === selectedName);
  const selected = Math.max(found, 0);
  const body = bodies[selected];
  const busy = pending !== null;
  // Leaving for another experience (hash route) pauses a running sandbox: App stays mounted but
  // hidden, and a run nobody can see should not keep advancing.
  const runningRef = useRef(false);
  runningRef.current = phase === "running";
  const pauseSim = sim.pause;
  const revRef = useRef(sim.state.recipe.rev);
  revRef.current = sim.state.recipe.rev;
  useEffect(() => {
    const onHash = () => {
      if (
        window.location.hash.startsWith("#/") &&
        window.location.hash !== "#/" &&
        runningRef.current
      ) {
        pauseSim();
        setPausedAway(revRef.current);
      }
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, [pauseSim]);
  useEffect(() => {
    if (phase === "running") setPausedAway(null);
  }, [phase]);
  const stale = snapshot !== null && (phase === "load-failed" || phase === "loading");
  const days = elapsedDays(snapshot?.elapsedS);
  const presets = sim.state.presets;
  const preset = presets.find((p) => p.id === snapshot?.preset) ?? null;
  const epochJd = snapshot?.epochJdTdb ?? null;
  const epoch = epochJd !== null;
  const epochDate = tdbCalendar(epochJd).slice(0, 10);
  // HCI-M1b N4: an empty system, or one built only from the builder, is neither idealized
  // circular orbits nor synthetic phases of a catalog system; the mode bar says what it is.
  const built = snapshot !== null && !epoch && bodies.every((b) => b.generated);
  const canEdit = (phase === "paused" || phase === "halted") && !busy && transport === null;
  // TASK-0023: the library replays a recipe as a series of edits; nothing else edits meanwhile.
  const libraryDeps: LibraryDeps = {
    sim,
    presetName: (id) => presets.find((p) => p.id === id)?.name ?? `Starting system ${id}`,
    view: () => ({ selected: selectedRef.current, trueScale, guides, overlays: { ...overlays } }),
    applyView: (view) => {
      if (view.selected) setSelectedName(view.selected);
      if (view.trueScale !== undefined) setTrueScale(view.trueScale);
      if (view.guides !== undefined) setGuides(view.guides);
      if (view.overlays !== undefined) setOverlays(view.overlays);
    },
    // An experiment chain or a placed add (building) holds the same gate as a pending edit.
    canLoad: canEdit && !building,
    loadReason: gateReason(phase, busy || building),
    confirmLoad: customized || (days !== null && days > 0),
    // STATE-M1c #3, #5: a load ends a placement first and says so in its loading message.
    beforeLoad: () => {
      if (!placing) return null;
      endPlacement(null);
      return `Placement of ${placing.label} cancelled.`;
    },
  };
  const library = useLibrary(libraryDeps);
  const replaying = library.replaying;
  const editable = canEdit && !replaying && !building;
  const reason = replaying
    ? library.progress?.undo
      ? "Undoing the last change…"
      : "A saved scenario is loading…"
    : gateReason(phase, busy || building);
  // TASK-0074: undo and redo. A running run is paused by the undo itself, so running is no block.
  const undo = useUndo({
    sim,
    lib: library,
    blocked: replaying
      ? "A saved scenario is loading…"
      : phase === "loading" || phase === "load-failed"
        ? gateReason(phase, false)
        : busy || building
          ? "Applying the previous change…"
          : null,
    beforeRebuild: libraryDeps.beforeLoad ?? (() => null),
  });
  const gate: Gate = useMemo(() => ({ editable, reason, days }), [editable, reason, days]);
  /** The gate without the day count, which changes with every snapshot while running. */
  const editGate = useMemo(() => ({ editable, reason }), [editable, reason]);

  // An edit is complete only once its rebuilt snapshot is installed (useSim). Commit the
  // selection, drafts and focus destination before paint so no stale index map is ever shown.
  useLayoutEffect(() => {
    if (!completed) return;
    setDrafts({});
    // Library replay steps are quiet: the library moves focus and announces once at the end.
    if (completed.quiet) return;
    switch (completed.kind) {
      case "setMass":
        setFocusTarget(MASS_TRIGGER_ID);
        break;
      case "addPlanet":
        setSelectedName("Nova");
        setFocusTarget(radioId("Nova"));
        break;
      case "removeBody": {
        const fallback = afterRemove.current;
        afterRemove.current = null;
        // Restore a valid selection only if the removed body is still the one selected; a body
        // the learner picked while the removal was pending is kept.
        const keep = selectedRef.current !== completed.subject ? selectedRef.current : null;
        const next = keep ?? fallback;
        if (next) {
          setSelectedName(next);
          setFocusTarget(radioId(next));
        } else setFocusTarget(BODY_HEADING_ID);
        break;
      }
      case "reset":
      case "loadPreset":
        setFocusTarget(BODY_HEADING_ID);
        break;
      // TASK-0030: the new (or placed) body is selected and its radio takes focus.
      case "addStar":
      case "addCompanion":
      case "addBody":
      case "setState":
        setBuildMode(null);
        setSelectedName(completed.subject);
        setFocusTarget(radioId(completed.subject));
        break;
    }
  }, [completed]);

  // TASK-0031: a merge that absorbed the selected body moves the selection to its survivor.
  // Runs once per merged event (or when the notice is cleared, with nothing to do).
  const latestMerges = sim.state.merges.latest;
  useLayoutEffect(() => {
    let name = selectedRef.current;
    for (const m of latestMerges) if (m.absorbed === name) name = m.survivor;
    if (name !== selectedRef.current) setSelectedName(name);
  }, [latestMerges]);
  // Leaving the editable state ends a canvas placement; nothing was sent for it yet. An edit or
  // an experiment (STATE-M1c #3) ends it at once, so it cannot commit against the old system;
  // the reason is announced with that change's outcome and focus returns once it settles.
  useEffect(() => {
    if (!placing) return;
    if (gate.editable) {
      const gone = placing.host !== null && !bodies.some((b) => b.name === placing.host);
      if (gone) endPlacement(`Placement cancelled. ${placing.host} is no longer in the system.`);
      return;
    }
    if (busy || building) {
      placementEnded.current = {
        text: `Placement of ${placing.label} cancelled because the system changed.`,
        back: placeTrigger.current,
        seq: sim.state.announcement.seq,
      };
      placeTrigger.current = null;
      setPlacing(undefined);
      return;
    }
    const why =
      phase === "loading" || phase === "load-failed"
        ? gate.reason
        : "Pause the run to place bodies.";
    endPlacement(
      replaying
        ? "Placement cancelled. A saved scenario is loading."
        : `Placement cancelled. ${why}`,
    );
  });
  useEffect(() => {
    if (busy || building) return;
    // An experiment that ended names where its focus went (its result heading); it keeps focus,
    // and only the cancellation is added to the announcement (TASK-0062 item 3).
    const claimed = busyFocus.current;
    busyFocus.current = null;
    const ended = placementEnded.current;
    if (!ended) return;
    placementEnded.current = null;
    const said = sim.state.announcement;
    sim.announce(said.seq === ended.seq ? ended.text : `${said.text} ${ended.text}`);
    focusFallback.current = BUILD_SECTION_ID;
    setFocusTarget(claimed ?? ended.back ?? BUILD_SECTION_ID);
  });

  // After Retry, land on Play once the engine is ready again.
  useEffect(() => {
    if (retrying.current && phase === "paused") {
      retrying.current = false;
      setFocusTarget(PLAY_BUTTON_ID);
    }
  }, [phase]);

  useEffect(() => {
    if (!focusTarget) return;
    const fallback = focusFallback.current;
    focusFallback.current = null;
    const target = document.getElementById(focusTarget);
    // A placement trigger can be gone (its form closed); the Build section stands in for it.
    (target ?? (fallback ? document.getElementById(fallback) : null))?.focus();
    setFocusTarget(null);
  }, [focusTarget]);

  // Reads the bodies through a ref, so the callback (a Viewport prop) keeps its identity.
  const select = useCallback((index: number) => {
    const name = bodiesRef.current[index]?.name;
    if (name) setSelectedName(name);
  }, []);

  const doReset = () => {
    void sim.reset();
  };
  const retry = () => {
    retrying.current = true;
    sim.retry();
  };
  const askReset = () => (customized ? setConfirmReset(true) : doReset());

  const draft = body ? (drafts[body.name] ?? closedDraft(body)) : null;

  function endPlacement(text: string | null) {
    setPlacing(undefined);
    if (text) sim.announce(text);
    const back = placeTrigger.current;
    placeTrigger.current = null;
    if (back) {
      focusFallback.current = BUILD_SECTION_ID;
      setFocusTarget(back);
    }
  }
  const startPlacement = (p: Placing) => {
    placeTrigger.current =
      document.activeElement instanceof HTMLElement && document.activeElement.id
        ? document.activeElement.id
        : BUILD_SECTION_ID;
    setPlacing(p);
  };
  // The host index is read from the bodies shown now; a host that is gone ends the placement.
  const placingHost =
    placing?.host == null ? null : bodies.findIndex((b) => b.name === placing.host);
  const placement: Placement | undefined =
    placing && placingHost !== -1
      ? {
          label: placing.label,
          host: placingHost,
          muM3S2: placingHost === null ? null : previewMu(bodies, placingHost, placing.previewKg),
          onPlace: (positionM, velocityMS) => {
            // Resolved again from the newest snapshot, in case it changed since this render.
            const now = sim.latestSnapshot()?.bodies ?? [];
            const host =
              placing.host === null ? null : now.findIndex((b) => b.name === placing.host);
            if (host === -1) {
              endPlacement(`Not applied. ${placing.host} is no longer in the system.`);
              return;
            }
            placing.place(host, positionM, velocityMS);
          },
          onCancel: () => endPlacement("Placement cancelled."),
        }
      : undefined;
  /** Runs a placed add with the builder busy, so nothing else edits between its steps. */
  const runPlaced = async (work: () => Promise<{ ok: boolean; added?: string }>) => {
    setPlacing(undefined);
    placeTrigger.current = null;
    setBuilding(true);
    try {
      const result = await work();
      if (!result.ok && result.added) {
        setSelectedName(result.added);
        setFocusTarget(radioId(result.added));
      } else if (!result.ok) setFocusTarget(BUILD_SECTION_ID);
    } finally {
      setBuilding(false);
    }
  };
  const builderProps: BuilderProps = {
    bodies,
    selected,
    starKinds: sim.state.starKinds,
    templates: sim.state.templates,
    gate,
    epoch,
    mode: buildMode,
    onMode: setBuildMode,
    placing: placement?.label ?? null,
    onCancelPlace: () => placement?.onCancel(),
    onPlaceStar: (kind) =>
      startPlacement({
        label: kind.name,
        host: null,
        previewKg: 0,
        place: (_host, positionM, velocityMS) =>
          void runPlaced(async () => {
            const r = await sim.addStar(kind, positionM, velocityMS);
            return { ok: r.ok };
          }),
      }),
    onPlaceBody: (template, host, massKg) =>
      startPlacement({
        label: template.name,
        host: bodies[host]?.name ?? null,
        previewKg: massKg ?? template.defaultKg,
        place: (at, positionM, velocityMS) => {
          if (at === null) return;
          // TASK-0085: the addBody and setState of one placement are one undo step.
          void runPlaced(() =>
            sim.asOneStep(() =>
              placeBody(sim, { template, host: at, massKg }, positionM, velocityMS),
            ),
          );
        },
      }),
    // TASK-0103 M2: addBody, then setState about the binary's centre of mass, as one undo step.
    onPlaceCircumbinary: (template, stars, orbitM, massKg) =>
      void runPlaced(() =>
        sim.asOneStep(() => placeCircumbinary(sim, { template, stars, massKg }, orbitM)),
      ),
    addStar: (kind, positionM, velocityMS) => sim.addStar(kind, positionM, velocityMS),
    addCompanion: (kind, host, separationM) => sim.addCompanion(kind, host, separationM),
    addBody: (template, host, orbitM, massKg) => sim.addBody(template, host, orbitM, massKg),
    announce: sim.announce,
  };
  /** The Play refusal's way forward: open the right Build form. */
  const openBuild = () => {
    const next = bodies.some((b) => isStar(b)) ? "body" : "star";
    setBuildMode(next);
    setFocusTarget(buildFieldId(next));
  };

  // TASK-0109 (WALKTHROUGH-0100 M6): plain words first; the technical label, which the model
  // labelling rules require, stays one click away in each label's Help.
  const modelLabels =
    built && bodies.length === 0 ? (
      <li>Empty system, no bodies yet</li>
    ) : built ? (
      <>
        <li>
          Bodies you built, starting the way you set them up <Tag kind="Generated" />
          <FieldHelp field="builtStart" label="bodies you built" />
        </li>
        <li>No calendar date</li>
      </>
    ) : epoch ? (
      <>
        <li>
          Starts where NASA JPL's data put every body on {epochDate}{" "}
          <Tag kind="Observed (JPL Horizons)" />
          <FieldHelp label="the starting positions">
            Technical label: initial state, JPL Horizons DE441 vectors at {epochDate} TDB. The
            vectors are each body's position and velocity; TDB (Barycentric Dynamical Time) is the
            time scale they are given in.
          </FieldHelp>
        </li>
        <li>
          After that, Newton's gravity moves them <Tag kind="Simulated" />
          <FieldHelp field="newtonian" label="how the bodies move" />
        </li>
      </>
    ) : (
      <li>
        Planets start on perfect circles, at made-up places on them; no calendar date{" "}
        <Tag kind="Idealized" />
        <FieldHelp field="idealizedStart" label="how the planets start" />
      </li>
    );
  const presetField = presets.length > 1 && (
    <PresetField
      presets={presets}
      current={preset}
      editable={gate.editable}
      reason={gate.reason}
      onAsk={setAskPreset}
    />
  );

  // The dialogs' day count is read only while one is open, so a closed dialog is not updated
  // with every snapshot (TASK-0062).
  const dialogDays = confirmReset || askPreset !== null ? days : null;
  // CLAUDE-0093 L3: Undo replays the log a Reset or change of system replaced (TASK-0085), unless
  // that run had a collision. It never restores elapsed time.
  const undoNote =
    sim.state.recipe.history.length > 0 && !sim.state.recipe.merged
      ? " Undo can bring your changes back afterwards, at day 0."
      : "";

  return (
    <SnapshotContext value={snapshot}>
      <div className="app">
        <header className="masthead">
          <h1>
            Space Lab <span className="masthead-sub">{preset?.name ?? "Solar system lab"}</span>
          </h1>
          <StableLabsNav current="solar" />
        </header>

        <main className="stage" aria-label="Simulation">
          <div className="modebar">
            {narrow ? (
              // HCI-M1b N9: at narrow widths the first screen keeps the mode, and the size mode with
              // its tag at the Body size control; the provenance labels fold into a disclosure and
              // the starting systems move below the transport, so the orbit view starts higher.
              <>
                <ul className="mode-labels" aria-label="Model and view labels">
                  <li className="mode-name">Sandbox</li>
                </ul>
                <details className="mode-more">
                  <summary>Model labels</summary>
                  <ul className="mode-labels" aria-label="Model labels">
                    {modelLabels}
                  </ul>
                </details>
              </>
            ) : (
              <ul className="mode-labels" aria-label="Model and view labels">
                <li className="mode-name">Sandbox</li>
                {modelLabels}
              </ul>
            )}
            <div className="view-toggles">
              {!narrow && presetField}
              <SizeAndGuides
                trueScale={trueScale}
                onTrueScale={setTrueScale}
                guides={guides}
                onGuides={setGuides}
              />
            </div>
          </div>

          <RestoreBanner lib={library} deps={libraryDeps} />

          <div className="viewport-frame">
            {snapshot ? (
              <Viewport
                snapshot={snapshot}
                selected={selected}
                onSelect={select}
                trueScale={trueScale}
                guides={guides}
                overlays={overlays}
                onOverlaysChange={setOverlays}
                {...(placement ? { placement } : {})}
              />
            ) : phase === "load-failed" ? (
              <div className="frame-state">
                <h2>Simulation engine unavailable</h2>
                <p>{halt?.message}</p>
                <button type="button" className="btn btn-primary" onClick={retry}>
                  Retry
                </button>
              </div>
            ) : (
              <div className="frame-state">
                <p className="loading">Loading the simulation engine…</p>
              </div>
            )}
            {/* TASK-0102 (WALKTHROUGH-0100 H3): over the view, so a merge never moves the layout. */}
            <Merges
              merges={sim.state.merges.list}
              onDismiss={() => {
                sim.dismissMerges();
                // HCI-M1b N5: the notice (and its button) unmount; land on the next frequent target.
                setFocusTarget(PLAY_BUTTON_ID);
              }}
            />
          </div>
          {snapshot && (
            <p className="frame-caption">
              Circles are starting references, not measured orbits. Trails are this run's simulated
              history. Size mode never changes the simulated values.
            </p>
          )}

          {/* With retained data, the fatal state still gets its own persistent recovery panel. */}
          {snapshot && phase === "load-failed" && (
            <div className="halted">
              <h2>The simulation engine stopped</h2>
              <p>{halt?.message}</p>
              <p className="hint">
                The view and readings show the last values received. They are stale and will not
                change until the engine is reloaded.
              </p>
              <button type="button" className="btn btn-primary" onClick={retry}>
                Retry
              </button>
            </div>
          )}
          {snapshot && phase === "loading" && (
            <div className="halted halted-info">
              <h2>Reloading the simulation engine…</h2>
              <p className="hint">The readings shown are stale until it is ready.</p>
            </div>
          )}

          {/* TASK-0030: Play refused (or a merge left one body) is not a failure; say what to do. */}
          {phase === "halted" && halt?.code === "notReady" && (
            <div className="halted halted-info build-refusal">
              <h2>Add another body to run</h2>
              <p>{halt.message}</p>
              <p className="hint">
                A run needs at least two bodies, so that something can orbit. Nothing was lost.
              </p>
              <button
                type="button"
                className="btn btn-primary"
                disabled={!gate.editable}
                onClick={openBuild}
              >
                {bodies.some((b) => isStar(b))
                  ? "Add a planet, moon or small body…"
                  : "Add a star…"}
              </button>
            </div>
          )}
          {phase === "halted" && halt && halt.code !== "notReady" && (
            <div className="halted">
              <h2>Run halted at day {daysText(days)}</h2>
              <p>{halt.message}</p>
              <p className="hint">
                The values shown are the last valid state. Reset, or change a starting value, to run
                again.
              </p>
              <button
                type="button"
                className="btn btn-primary"
                disabled={busy || replaying}
                onClick={askReset}
              >
                {customized ? "Reset to the starting system…" : "Reset to the starting system"}
              </button>
            </div>
          )}

          <Transport
            phase={phase}
            elapsedS={snapshot?.elapsedS ?? null}
            epochJdTdb={epochJd}
            rate={rate}
            transport={transport}
            busy={busy || replaying}
            stale={stale}
            needsBodies={phase === "halted" && halt?.code === "notReady"}
            onPlay={sim.play}
            onPause={sim.pause}
            onRate={sim.setRate}
            onReset={askReset}
            resetNeedsConfirm={customized}
            selected={body}
            bodies={bodies}
            rateStatus={sim.state.rateStatus}
            undatedText={built ? "No calendar date (bodies you built)" : undefined}
          />
          {pausedAway !== null && pausedAway === sim.state.recipe.rev && phase === "paused" && (
            <p className="hint away-note">
              Paused while you were on another lab. Your run is kept; Play continues it.
            </p>
          )}
          {narrow && presetField && <div className="narrow-presets">{presetField}</div>}
        </main>

        <aside className="inspector" aria-label="Inspector">
          <BodyPicker
            picks={picks}
            selected={body?.name}
            loaded={snapshot !== null}
            onSelect={setSelectedName}
          />
          {snapshot && <SectionIndex hasBody={body !== undefined} />}
          {/* TASK-0061: first-visit card and the way back to the tour, under the section index. */}
          {snapshot && <Tour />}
          {/* TASK-0074: one fixed place, so focus survives a rebuild that empties the system. */}
          {snapshot && (
            <UndoBar
              error={undo.error}
              confirm={undo.confirm}
              undoLabel={undo.undoLabel}
              redoLabel={undo.redoLabel}
              undoReason={undo.undoReason}
              redoReason={undo.redoReason}
              onUndo={undo.onUndo}
              onRedo={undo.onRedo}
            />
          )}
          <Compare
            bodies={bodies}
            selected={body?.name ?? null}
            onSelect={setSelectedName}
            running={phase === "running"}
          />

          {body && draft ? (
            <>
              <h2 className="body-name" id={BODY_HEADING_ID} tabIndex={-1}>
                {body.name}
                {stale && <span className="stale-note">Stale</span>}
              </h2>
              {limits && (
                <section className="editor conditions" aria-labelledby="conditions-h">
                  <h3 id="conditions-h">Change starting conditions</h3>
                  <MassEditor
                    body={body}
                    index={selected}
                    limits={limits}
                    gate={gate}
                    draft={draft}
                    onDraft={(next) => setDrafts((all) => ({ ...all, [body.name]: next }))}
                    onCancel={() => {
                      setDrafts(({ [body.name]: _, ...rest }) => rest);
                      setFocusTarget(MASS_TRIGGER_ID);
                    }}
                    onApply={(index, kg) => sim.setMass(index, body.name, kg)}
                    epoch={epoch}
                    announce={sim.announce}
                  />
                  <RemoveBody
                    key={`remove-${body.name}`}
                    body={body}
                    index={selected}
                    count={bodies.length}
                    gate={gate}
                    onRemove={async (index) => {
                      afterRemove.current = bodies[index - 1]?.name ?? bodies[0]?.name ?? null;
                      const result = await sim.removeBody(index, body.name);
                      if (!result.ok) afterRemove.current = null;
                      return result;
                    }}
                  />
                  <p className="hint">
                    <a href={`#${ADD_PLANET_ID}`}>Add a generated planet</a> further down.
                  </p>
                </section>
              )}
              <Builder {...builderProps} />
              <Readout body={body} bodies={bodies} epoch={epoch} />
              <DerivedFacts
                body={body}
                bodies={bodies}
                starAge={
                  body.kind === "star" || body.kind === "blackHole" ? (
                    <StarAge
                      key={`age-${body.name}-${body.ageS ?? "none"}-${body.msLifetimeS ?? "none"}`}
                      body={body}
                      index={selected}
                      gate={gate}
                      onApply={(index, name, ageS) => sim.setStarAge(index, name, ageS)}
                    />
                  ) : undefined
                }
              />
              <Graphs
                snapshot={snapshot}
                body={body.name}
                rebuild={completed?.id ?? 0}
                merges={sim.state.merges}
              />
              {limits && (
                <NovaPanel
                  bodies={bodies}
                  limits={limits}
                  gate={gate}
                  onAdd={(orbitM, kg) => sim.addPlanet(orbitM, kg)}
                  onSelectNova={() => {
                    const nova = bodies.find(isNova);
                    if (nova) {
                      setSelectedName(nova.name);
                      setFocusTarget(radioId(nova.name));
                    }
                  }}
                  announce={sim.announce}
                  epoch={epoch}
                />
              )}
              <Learn key={`learn-${body.name}`} body={body} templates={sim.state.templates} />
            </>
          ) : snapshot && bodies.length === 0 ? (
            <>
              <h2 className="body-name" id={BODY_HEADING_ID} tabIndex={-1}>
                Empty space
              </h2>
              <Builder {...builderProps} />
            </>
          ) : (
            <>
              <h2 className="body-name">No body selected</h2>
              <p className="hint">Values appear here once the simulation has loaded.</p>
            </>
          )}
          <Diagnostics snapshot={snapshot} />
          <Experiments
            getSim={getSim}
            gate={editGate}
            confirmReplace={customized || (days !== null && days > 0)}
            onBusy={onExperimentBusy}
            onSelect={setSelectedName}
          />
          <Library lib={library} deps={libraryDeps} />
          <Sound running={phase === "running"} rate={sim.state.rate} announce={sim.announce} />
        </aside>

        <ConfirmDialog
          open={confirmReset}
          title="Reset to the starting system?"
          confirmLabel="Reset and restart"
          onClose={() => setConfirmReset(false)}
          onConfirm={doReset}
        >
          <p>
            Your changes (edited masses and star ages, added, placed or removed bodies) are cleared.
            Every body returns to this system's starting mass and position.{undoNote}
          </p>
          <p>
            {dialogDays !== null && dialogDays > 0
              ? `The current ${daysText(dialogDays)} simulated days are discarded and the run restarts at day 0, paused.`
              : "The run restarts at day 0, paused."}
          </p>
        </ConfirmDialog>

        <ConfirmDialog
          open={askPreset !== null}
          title={`Load ${askPreset?.name ?? "this system"}?`}
          confirmLabel="Load and restart"
          onClose={() => setAskPreset(null)}
          onConfirm={() => {
            if (askPreset) void sim.loadPreset(askPreset);
          }}
        >
          <p>
            {askPreset?.epochJdTdb != null
              ? `Starts from JPL Horizons state vectors at ${tdbCalendar(askPreset.epochJdTdb).slice(0, 10)} TDB, then simulates Newtonian point masses. Mars, the giant planets and Pluto carry system masses that include their moons.`
              : askPreset && isEmptyPreset(askPreset)
                ? "Starts with no bodies. Add a star, then planets, moons or small bodies, with the Build section of the inspector."
                : "Planets start on perfect circles at made-up places on them (idealized circular orbits with synthetic phases), so there is no calendar date."}
          </p>
          <p>
            Your current run and its changes (edited masses and star ages, added, placed or removed
            bodies) are replaced.{undoNote}{" "}
            {dialogDays !== null && dialogDays > 0
              ? `The current ${daysText(dialogDays)} simulated days are lost and the run restarts at day 0, paused.`
              : "The run restarts at day 0, paused."}
          </p>
        </ConfirmDialog>

        <p className="sr-only" aria-live="polite" aria-atomic="true">
          {sim.state.announcement.text}
          {sim.state.announcement.seq % 2 === 1 ? "\u00a0" : ""}
        </p>
      </div>
    </SnapshotContext>
  );
}
