// React side of worker protocol v1.1. Issues commands, mirrors worker events, never computes physics.
//
// Every visible state change is committed from the worker event that confirms it:
// - an edit stays pending until its rebuilt t = 0 snapshot is installed, so indices, selection,
//   controls and the success announcement change together (review M1a #1);
// - Play and Pause stay pending until a snapshot with the matching `running` flag (#2);
// - a fatal `halted`/`load` makes the retained snapshot stale, settles pending edits and ignores
//   any later events until a fresh `ready` arrives after Retry (#3).
import { useCallback, useEffect, useReducer, useRef } from "react";
import type { Body, RateLimit, Snapshot, Vec3 } from "../model";
import type { ExpectedMerge, HistoryEntry, Scenario } from "../persistence/scenario";
import { createSimClient } from "../sim/client";
import type {
  AgeClamped,
  BuilderOption,
  Command,
  FailureCode,
  Limits,
  Merge,
  Preset,
  Rate,
  WorkerEvent,
} from "../sim/protocol";
import {
  DAYS_PER_YEAR,
  daysText,
  elapsedDays,
  rateLimitText,
  rateLong,
  SECONDS_PER_DAY,
} from "./format";

export type Phase = "loading" | "paused" | "running" | "halted" | "load-failed";
export type EditKind =
  | "reset"
  | "setMass"
  | "addPlanet"
  | "removeBody"
  | "loadPreset"
  // worker-v1.3 builder edits (TASK-0030), recorded as scenario-v2 edits (TASK-0038).
  | "addStar"
  | "addCompanion"
  | "addBody"
  | "setState"
  // worker-v1.5 (TASK-0038)
  | "setStarAge"
  // worker-v1.6 (TASK-0044)
  | "replaceStar";
/** Builder edits that append one body; it is the last body of their rebuilt snapshot. */
const APPENDS: ReadonlySet<EditKind> = new Set(["addStar", "addCompanion", "addBody"]);
export type EditResult = { ok: true } | { ok: false; code: FailureCode; message: string };
/**
 * `acked` is set by `edit ok`; the edit completes only when the following snapshot lands.
 * `record` is the edit-log entry this edit adds once it succeeds (scenario v2, TASK-0038): a
 * recipe edit, a preset load or a reset. `quiet` edits (library replay, the first half of a
 * canvas placement) skip their own announcement and focus move.
 */
export type PendingEdit = {
  id: number;
  kind: EditKind;
  subject: string;
  acked: boolean;
  quiet?: boolean;
  record?: HistoryEntry;
  presetId?: number;
  /** worker-v1.5: what the confirmed edit did to an aged star's age, announced with it. */
  ageClamped?: AgeClamped | undefined;
  /** Success announcement override; `{name}` becomes the appended body's name. */
  text?: string | undefined;
  /** TASK-0085: the learner action (undo step) this edit belongs to; see `Recipe.steps`. */
  step?: number;
};
/**
 * The experiment's edit log (scenario v2): the preset in effect before the first entry, then
 * every accepted edit, preset load and reset in order, by body name. The library turns it into
 * a recipe with `recipeFromHistory`. Everything before the latest load or reset is dropped,
 * since it cannot affect the recipe. `rev` counts successful edits so the library can autosave.
 */
export type Recipe = Readonly<{
  preset: number;
  history: readonly HistoryEntry[];
  rev: number;
  /**
   * TASK-0056 (STATE-M1c #2): a merge happened since the last reset or preset load. Undo and redo
   * stay off while it is set (scenario-v2 "Undo").
   */
  merged: boolean;
  /**
   * TASK-0108 (scenario-v2 "Runs with a collision"): the first merge since the last reset or
   * preset load. With no edit after it, replaying the log merges again, so the run is saveable
   * and the save records this merge as its `expectedMerge`.
   */
  firstMerge: Merge | null;
  /**
   * TASK-0108: an edit was accepted after the first merge. It rebuilt from the merged
   * configuration, which no edit records, so the run cannot be saved until the next reset or
   * preset load (STATE-M1c #2, unchanged for this case).
   */
  editedAfterMerge: boolean;
  /**
   * TASK-0108: the merge a library load's scenario recorded, until the next accepted change, and
   * how this run compares with it: "pending" until the run reaches its time or merges, then
   * "matched" (same bodies, same step end), "missing" (the time passed with no merge) or
   * "differs" (another first merge, or a late one). Null when nothing was recorded.
   */
  expected: ExpectedMerge | null;
  check: MergeCheck | null;
  /**
   * TASK-0085, UI only (never saved): the learner action each `history` entry belongs to, one
   * id per entry. Adjacent entries with the same id (a canvas placement's addBody and setState)
   * are one undo step.
   */
  steps: readonly number[];
  /**
   * TASK-0085, UI only: the log the latest Reset, change of starting system or library load
   * (TASK-0098) replaced.
   */
  before: PriorRecipe | null;
}>;
/**
 * What a Reset, change of starting system or library load replaced, so Undo can rebuild it
 * (TASK-0085, TASK-0098).
 */
export type PriorRecipe = Readonly<{
  preset: number;
  history: readonly HistoryEntry[];
  steps: readonly number[];
  merged: boolean;
  before: PriorRecipe | null;
  /**
   * The action that replaced it; `preset` is the system it changed to. A library load (or
   * import) keeps the recipe it applied, so Redo can load it again; the log's first
   * `scenario.edits.length` entries are the load's own (scenario-v2 "Undo: library load").
   */
  cause: Readonly<
    | { kind: "reset" }
    | { kind: "loadPreset"; preset: number }
    | { kind: "load"; name: string; scenario: Scenario }
  >;
}>;
export type MergeCheck = "pending" | "matched" | "missing" | "differs";
export type Transport = "play" | "pause" | null;

/** UI only. Empty space has no catalog removal restrictions. */
export type EditorBody = Body & { readonly catalogAnchor?: boolean };

export type SimState = {
  phase: Phase;
  snapshot: (Omit<Snapshot, "bodies"> & { readonly bodies: readonly EditorBody[] }) | null;
  anchorName: string | null;
  limits: Limits | null;
  presets: readonly Preset[];
  /** worker-v1.3 builder options from `ready`. */
  templates: readonly BuilderOption[];
  starKinds: readonly BuilderOption[];
  /** Rate confirmed by the worker's latest snapshot. */
  rate: Rate;
  /** Rate the user chose that no snapshot has confirmed yet (e.g. changed while paused). */
  pendingRate: Rate | null;
  halt: { code: FailureCode; message: string } | null;
  pending: PendingEdit | null;
  transport: Transport;
  /** The latest edit that completed, so the UI can move focus after it is committed. */
  completed: { id: number; kind: EditKind; subject: string; quiet: boolean } | null;
  /** True after any accepted change away from the default catalog configuration. */
  customized: boolean;
  recipe: Recipe;
  /**
   * TASK-0031: merges reported in this run, oldest first, until dismissed or the run is rebuilt.
   * `seq` increases with every `merged` event so the UI can react to each one once.
   */
  merges: { list: readonly Merge[]; seq: number; latest: readonly Merge[] };
  /** Text for the single polite live region. `seq` lets an identical message be re-announced. */
  announcement: { text: string; seq: number };
  /** TASK-0047 (worker-v1.7): whether the running clock keeps up with the requested rate. */
  rateStatus: RateStatus;
};

/**
 * `short` starts when the 1 s achieved rate drops below 90% of the request and ends at 95%
 * (hysteresis, so a rate hovering near the line is not announced over and over). `limit` is the
 * worker's reason while short. Paused, measuring or freshly changed rates are never short.
 */
export type RateStatus = Readonly<{
  achieved: number | null;
  short: boolean;
  limit: RateLimit | null;
  stepS: number | null;
}>;
const IDLE_RATE: RateStatus = { achieved: null, short: false, limit: null, stepS: null };

type Action =
  | { type: "event"; event: WorkerEvent }
  | { type: "loading" }
  | { type: "transport"; action: "play" | "pause" }
  | { type: "rate"; rate: Rate }
  | { type: "editStart"; edit: PendingEdit }
  | { type: "editAbort"; id: number; message: string }
  | { type: "announce"; text: string }
  | { type: "dismissMerges" }
  | {
      type: "regroup";
      rev: number;
      steps: readonly number[];
      before: PriorRecipe | null;
    }
  | { type: "markLoad"; rev: number; before: PriorRecipe }
  | { type: "expectMerge"; rev: number; expected: ExpectedMerge };

export const initialState: SimState = {
  phase: "loading",
  snapshot: null,
  anchorName: null,
  limits: null,
  presets: [],
  templates: [],
  starKinds: [],
  rate: 5,
  pendingRate: null,
  halt: null,
  pending: null,
  transport: null,
  completed: null,
  customized: false,
  recipe: {
    preset: 0,
    history: [],
    rev: 0,
    merged: false,
    firstMerge: null,
    editedAfterMerge: false,
    expected: null,
    check: null,
    steps: [],
    before: null,
  },
  merges: { list: [], seq: 0, latest: [] },
  announcement: { text: "", seq: 0 },
  rateStatus: IDLE_RATE,
};

/**
 * The log after a confirmed edit. Reset and loadPreset start a fresh log at the preset of the
 * rebuilt snapshot: the engine's reset rebuilds the current preset, which is not necessarily the
 * one the log started from (STATE-M1c #1). Both also clear the merge mark (#2).
 */
function nextRecipe(recipe: Recipe, edit: PendingEdit, preset: number): Recipe {
  const rev = recipe.rev + 1;
  if (edit.kind === "reset" || edit.kind === "loadPreset") {
    // TASK-0085: keep what was replaced for Undo. Rebuilding the same preset with no edits
    // changes nothing Undo could restore (not the elapsed time), so the older record is kept.
    const same = recipe.history.length === 0 && preset === recipe.preset;
    const before: PriorRecipe | null = same
      ? recipe.before
      : {
          preset: recipe.preset,
          history: recipe.history,
          steps: recipe.steps,
          merged: recipe.merged,
          before: recipe.before,
          cause: edit.kind === "reset" ? { kind: "reset" } : { kind: "loadPreset", preset },
        };
    return { ...initialState.recipe, preset, rev, before };
  }
  return edit.record
    ? {
        ...recipe,
        history: [...recipe.history, edit.record],
        steps: [...recipe.steps, edit.step ?? -rev],
        rev,
        // TASK-0108: this edit rebuilt from the merged configuration; a loaded record no longer
        // describes the run.
        editedAfterMerge: recipe.editedAfterMerge || recipe.merged,
        expected: null,
        check: null,
      }
    : recipe;
}

/**
 * STATE-M1c #2, narrowed by TASK-0108: why a run with an edit after a merge cannot be saved,
 * exported or autosaved.
 */
export const MERGED_REASON =
  "This run includes a collision. A saved recipe can't reproduce it yet; Reset or load a system to save again.";

/** TASK-0108: whether the run can be saved, exported and autosaved as far as merges go. */
export const mergeAllowsSave = (recipe: Recipe): boolean => !recipe.editedAfterMerge;

/**
 * TASK-0108: the `expectedMerge` a save of this run records. The run's own first merge when it
 * had one (an edit after it makes the run unsaveable, so null); before that, a loaded record not
 * yet contradicted, so re-saving a loaded collision scenario before playing keeps it.
 */
export function savedMerge(recipe: Recipe): ExpectedMerge | null {
  if (recipe.editedAfterMerge) return null;
  const m = recipe.firstMerge;
  if (m) return { absorbed: m.absorbed, survivor: m.survivor, timeS: m.timeS };
  return recipe.check === "pending" ? recipe.expected : null;
}

/** Same bodies and the same step end (a JSON round trip keeps the f64 exactly). */
const sameMerge = (m: Merge, e: ExpectedMerge): boolean =>
  m.absorbed === e.absorbed &&
  m.survivor === e.survivor &&
  Math.abs(m.timeS - e.timeS) <= 1e-9 * Math.max(1, Math.abs(e.timeS));

/** Text with each body name kept apart, so the UI can isolate names in <bdi>. */
export type NamedText = readonly (string | { name: string })[];

/** "the Sun", "Mars": like `bodyName`, with the name itself as a separate part. */
const who = (name: string): NamedText =>
  /^(Sun|Moon)\b/.test(name) ? ["the ", { name }] : [{ name }];

/** "by day 1.0", rounded up like `mergeText`; with the step end in s when two days look equal. */
const byDay = (timeS: number, seconds: boolean): string => {
  const tenths = Math.ceil((timeS * 10) / SECONDS_PER_DAY - 1e-9);
  const s = seconds ? ` (step ended at ${timeS.toLocaleString("en-US")} s)` : "";
  return `by day ${daysText(tenths / 10)}${s}`;
};

const WHY_DIFFERENT =
  " The step size depends on the simulation rate and this computer's speed, so a collision can come at a different time, or not at all.";

/** TASK-0108: how this run compares with the loaded scenario's recorded collision, or null. */
export function mergeCheckParts(recipe: Recipe): NamedText | null {
  const e = recipe.expected;
  if (!e || !recipe.check) return null;
  const m = recipe.firstMerge;
  switch (recipe.check) {
    case "pending":
      return [
        "This scenario recorded a collision: ",
        ...who(e.absorbed),
        " hit ",
        ...who(e.survivor),
        ` ${byDay(e.timeS, false)}. Play the run to check that it happens again.`,
      ];
    case "matched":
      return [
        "The recorded collision happened again: ",
        ...who(e.absorbed),
        " hit ",
        ...who(e.survivor),
        ` ${byDay(e.timeS, false)}, at the same step end.`,
      ];
    case "missing":
      return [
        "Not as recorded: this scenario recorded ",
        ...who(e.absorbed),
        " hitting ",
        ...who(e.survivor),
        ` ${byDay(e.timeS, false)}, but this run has passed that time with no collision.${WHY_DIFFERENT}`,
      ];
    case "differs": {
      if (!m) return null;
      const seconds = byDay(m.timeS, false) === byDay(e.timeS, false) && m.timeS !== e.timeS;
      return [
        "Not as recorded: this scenario recorded ",
        ...who(e.absorbed),
        " hitting ",
        ...who(e.survivor),
        ` ${byDay(e.timeS, seconds)}, but in this run `,
        ...who(m.absorbed),
        " hit ",
        ...who(m.survivor),
        ` ${byDay(m.timeS, seconds)}.${WHY_DIFFERENT}`,
      ];
    }
  }
}

export const namedText = (parts: NamedText): string =>
  parts.map((p) => (typeof p === "string" ? p : p.name)).join("");

/** TASK-0108: `mergeCheckParts` as plain text (announcements, tests). */
export function mergeCheckText(recipe: Recipe): string | null {
  const parts = mergeCheckParts(recipe);
  return parts ? namedText(parts) : null;
}

/** The recipe edits the log holds: entries after its latest preset load or reset. */
export function recipeEditCount(recipe: Recipe): number {
  let count = 0;
  for (const e of recipe.history) {
    count = e.type === "loadPreset" || e.type === "reset" ? 0 : count + 1;
  }
  return count;
}

/** worker-v1.5: what a mass edit or merge did to an aged star's age, as a sentence. */
export function ageClampedText(code: AgeClamped, star: string): string {
  return code === "clamped"
    ? `${star}'s age was shortened to its main-sequence lifetime at the new mass.`
    : `${star}'s age was reset to 0 because its mass is now outside the model's range (0.1 to 100 solar masses).`;
}

/**
 * "1 simulated day per second", "5 simulated days per second" (HCI-M1b N12), and from one year
 * on (TASK-0047) "1 simulated year per second", "10 thousand simulated years per second".
 */
export function rateText(rate: number): string {
  if (rate < DAYS_PER_YEAR) return `${rate} simulated ${rate === 1 ? "day" : "days"} per second`;
  return rateLong(rate).replace(/ (years?) per second$/, " simulated $1 per second");
}

/** Folds one snapshot into the rate status (see RateStatus). */
export function nextRateStatus(
  prev: RateStatus,
  snapshot: Snapshot,
  running: boolean,
  rate: number,
): RateStatus {
  const stepS = Number.isFinite(snapshot.stepS) ? snapshot.stepS : null;
  const achieved = running ? (snapshot.achievedDaysPerS ?? null) : null;
  if (achieved === null) return { achieved: null, short: false, limit: null, stepS };
  const short = prev.short ? achieved < 0.95 * rate : achieved < 0.9 * rate;
  return { achieved, short, limit: short ? (snapshot.limit ?? null) : null, stepS };
}

/** The sentence for a change of rate status, or null when nothing worth saying changed. */
export function rateStatusText(
  prev: RateStatus,
  next: RateStatus,
  snapshot: Snapshot,
  rate: number,
): string | null {
  if (next.achieved === null) return null;
  if (next.short && (!prev.short || prev.limit !== next.limit)) {
    const reason = rateLimitText(next.limit, snapshot.bodies, next.stepS ?? 3600);
    return `Requested ${rateLong(rate)}, achieving ${rateLong(next.achieved)}${reason ? `, ${reason}` : ""}.`;
  }
  if (!next.short && prev.short) return `Now achieving the requested ${rateLong(rate)}.`;
  return null;
}

function announce(state: SimState, text: string): SimState["announcement"] {
  return { text, seq: state.announcement.seq + 1 };
}

function editSuccessText(edit: PendingEdit, added: string): string {
  const text = baseSuccessText(edit, added);
  return edit.ageClamped ? `${text} ${ageClampedText(edit.ageClamped, edit.subject)}` : text;
}

function baseSuccessText(edit: PendingEdit, added: string): string {
  if (edit.text) return edit.text.replaceAll("{name}", added);
  switch (edit.kind) {
    case "reset":
      return "Starting system restored. Run restarted at day 0, paused.";
    case "setMass":
      return `${edit.subject} mass applied. Run restarted at day 0, paused.`;
    case "addPlanet":
      return "Nova added. Run restarted at day 0, paused.";
    case "removeBody":
      return `${edit.subject} removed. Run restarted at day 0, paused.`;
    case "loadPreset":
      return `${edit.subject} loaded. Run restarted at day 0, paused.`;
    case "addStar":
    case "addCompanion":
    case "addBody":
      return `${added} added. Run restarted at day 0, paused.`;
    case "setState":
      return `${edit.subject} placed. Run restarted at day 0, paused.`;
    case "setStarAge":
      return `${edit.subject}'s age applied. Run restarted at day 0, paused.`;
    case "replaceStar":
      return `${edit.subject} replaced. Run restarted at day 0, paused.`;
  }
}

/** "the Sun", "the Moon", "the Sun (black hole)"; other names stand alone. */
const bodyName = (name: string) => (/^(Sun|Moon)\b/.test(name) ? `the ${name}` : name);

/**
 * TASK-0102 (WALKTHROUGH-0100 H3): what hit what, and by which day. The time is the end of the
 * step that merged them (a later survivor may never have touched this body), so it is an upper
 * bound: rounded up to the next tenth of a day, never down. The exact seconds are in the merge
 * notice's "Why?" disclosure.
 */
export function mergeText(m: Merge): string {
  const tenths = Math.ceil((m.timeS * 10) / SECONDS_PER_DAY - 1e-9);
  return `By day ${daysText(tenths / 10)}: ${bodyName(m.absorbed)} hit ${bodyName(m.survivor)} and merged into it.`;
}

const clearMerges = (state: SimState): SimState["merges"] =>
  state.merges.list.length === 0 ? state.merges : { ...state.merges, list: [], latest: [] };

function onSnapshot(state: SimState, e: Extract<WorkerEvent, { type: "snapshot" }>): SimState {
  const first = state.phase === "loading";
  const editKind = state.pending?.acked ? state.pending.kind : null;
  const { bodies, preset } = e.snapshot;
  let anchorName = state.anchorName;
  if (first || editKind === "reset" || editKind === "loadPreset") {
    anchorName = preset === 2 ? null : (bodies[0]?.name ?? null);
  } else if (editKind === "replaceStar" && state.snapshot && anchorName !== null) {
    // Replacement can rename the anchor but preserves order.
    const index = state.snapshot.bodies.findIndex((b) => b.name === anchorName);
    anchorName = bodies[index]?.name ?? null;
  }
  const days = daysText(elapsedDays(e.snapshot.elapsedS));
  const next: SimState = {
    ...state,
    anchorName,
    snapshot:
      e.running || anchorName === null
        ? e.snapshot
        : {
            ...e.snapshot,
            bodies: bodies.map((b) => ({ ...b, catalogAnchor: b.name === anchorName })),
          },
    rate: e.rate,
    pendingRate: state.pendingRate === e.rate ? null : state.pendingRate,
    rateStatus: nextRateStatus(state.rateStatus, e.snapshot, e.running, e.rate),
  };

  // The rebuilt snapshot of an acknowledged edit: commit everything at once.
  if (state.pending?.acked) {
    const edit = state.pending;
    // An appended body is named by the engine ("Star 1"); the UI selects it by that name.
    const added = APPENDS.has(edit.kind)
      ? (e.snapshot.bodies.at(-1)?.name ?? edit.subject)
      : edit.subject;
    return {
      ...next,
      phase: "paused",
      halt: null,
      pending: null,
      transport: null,
      completed: { id: edit.id, kind: edit.kind, subject: added, quiet: !!edit.quiet },
      // A freshly loaded preset is its own default; Reset restores the current preset.
      customized: edit.kind !== "reset" && edit.kind !== "loadPreset",
      recipe: nextRecipe(state.recipe, edit, e.snapshot.preset),
      // The merges belonged to the run this edit replaced.
      merges: clearMerges(state),
      announcement: edit.quiet ? state.announcement : announce(state, editSuccessText(edit, added)),
    };
  }

  if (first)
    return {
      ...next,
      phase: e.running ? "running" : "paused",
      halt: null,
      transport: null,
      // Retry clears the merge flag, but the fresh defaults are not a user edit.
      recipe: { ...initialState.recipe, preset: e.snapshot.preset },
      announcement: announce(state, `Simulation ready. Paused at day ${days}.`),
    };

  // A stopped run stays halted until an edit succeeds; its final snapshot only updates data.
  if (state.phase === "halted") return { ...next, transport: null };

  const phase: Phase = e.running ? "running" : "paused";
  const settled =
    (state.transport === "play" && e.running) || (state.transport === "pause" && !e.running);
  // TASK-0047: a shortfall is announced once when it starts, changes reason or ends.
  const shortfall = rateStatusText(state.rateStatus, next.rateStatus, e.snapshot, e.rate);
  const said =
    state.transport === "pause" && !e.running
      ? `Paused at day ${days}.`
      : state.transport === "play" && e.running
        ? // HCI-M1b N12: a rate chosen while Play was pending is the one in effect.
          `Running at ${rateText(next.pendingRate ?? e.rate)}.`
        : shortfall;
  // TASK-0108: the run passed the recorded collision's step end without merging. A merge in that
  // step would have arrived first (worker-v1.3 sends `merged` before its snapshot).
  const r = state.recipe;
  const missed =
    r.check === "pending" && r.expected !== null && e.snapshot.elapsedS >= r.expected.timeS;
  const recipe: Recipe = missed ? { ...r, check: "missing" } : r;
  const checkText = missed ? mergeCheckText(recipe) : null;
  const text = [said, checkText].filter(Boolean).join(" ");
  return {
    ...next,
    phase,
    transport: settled ? null : state.transport,
    recipe,
    announcement: text ? announce(state, text) : state.announcement,
  };
}

/** TASK-0108: the log after a merge event whose first merge is `first`. */
function withMerge(recipe: Recipe, first: Merge): Recipe {
  if (recipe.firstMerge) return recipe.merged ? recipe : { ...recipe, merged: true };
  const { expected, check } = recipe;
  const compared =
    expected && (check === "pending" || check === "missing")
      ? check === "pending" && sameMerge(first, expected)
        ? "matched"
        : "differs"
      : check;
  return { ...recipe, merged: true, firstMerge: first, check: compared };
}

function onEvent(state: SimState, e: WorkerEvent): SimState {
  // After a fatal failure, only a fresh `ready` (following Retry) is accepted.
  if (state.phase === "load-failed" && e.type !== "ready") return state;
  switch (e.type) {
    case "ready":
      return {
        ...state,
        limits: e.limits,
        presets: e.presets,
        templates: e.templates,
        starKinds: e.starKinds,
        phase: "loading",
        halt: null,
        pending: null,
        transport: null,
        pendingRate: null,
        customized: false,
        merges: clearMerges(state),
      };
    case "snapshot":
      return onSnapshot(state, e);
    case "edit": {
      const edit = state.pending?.id === e.id ? state.pending : null;
      if (!edit) return state;
      if (e.ok) return { ...state, pending: { ...edit, acked: true, ageClamped: e.ageClamped } };
      return {
        ...state,
        pending: null,
        announcement: edit.quiet
          ? state.announcement
          : announce(state, `Not applied. ${e.message}`),
      };
    }
    case "halted": {
      const fatal = e.code === "load" || state.snapshot === null;
      return {
        ...state,
        phase: fatal ? "load-failed" : "halted",
        halt: { code: e.code, message: e.message },
        pending: null,
        transport: null,
        announcement: announce(
          state,
          fatal ? `The simulation engine stopped. ${e.message}` : `Run halted. ${e.message}`,
        ),
      };
    }
    case "merged": {
      // TASK-0031: kept for the persistent notice; announced once here, never again.
      if (e.merges.length === 0) return state;
      // Worker-v1.3 sends these before the snapshot. Keep the identity even
      // after dismissal or an edit clears the notices.
      let anchorName = state.anchorName;
      for (const m of e.merges) if (m.absorbed === anchorName) anchorName = m.survivor;
      const recipe = withMerge(state.recipe, e.merges[0] as Merge);
      const checkText = recipe.check !== state.recipe.check ? mergeCheckText(recipe) : null;
      return {
        ...state,
        anchorName,
        // TASK-0108: later edits rebuild from the merged configuration; until one does, replaying
        // the log merges again (scenario-v2 "Runs with a collision").
        recipe,
        merges: {
          list: [...state.merges.list, ...e.merges],
          latest: e.merges,
          seq: state.merges.seq + 1,
        },
        announcement: announce(
          state,
          [
            ...e.merges.map(mergeText),
            ...(e.ageClamped ? [ageClampedText(e.ageClamped, "The merged star")] : []),
            ...(checkText ? [checkText] : []),
          ].join(" "),
        ),
      };
    }
  }
}

/** Exposed for tests (TASK-0031 derived.mjs); the app uses it only through useSim. */
export function reducer(state: SimState, action: Action): SimState {
  switch (action.type) {
    case "event":
      return onEvent(state, action.event);
    case "loading":
      return {
        ...state,
        phase: "loading",
        halt: null,
        pending: null,
        transport: null,
        announcement: announce(state, "Loading the simulation engine."),
      };
    case "transport":
      return { ...state, transport: action.action };
    case "rate":
      return {
        ...state,
        pendingRate: action.rate === state.rate ? null : action.rate,
        // The worker measures the new request afresh; the old shortfall no longer applies.
        rateStatus: IDLE_RATE,
        announcement: announce(state, `Rate set to ${rateText(action.rate)}.`),
      };
    case "editStart":
      return { ...state, pending: action.edit };
    case "editAbort":
      return state.pending?.id === action.id
        ? {
            ...state,
            pending: null,
            announcement: announce(state, `Not applied. ${action.message}`),
          }
        : state;
    case "announce":
      return { ...state, announcement: announce(state, action.text) };
    case "dismissMerges":
      return { ...state, merges: clearMerges(state) };
    case "regroup": {
      // TASK-0085: an undo replay records each edit on its own; restore the steps it rebuilt.
      const r = state.recipe;
      if (r.rev !== action.rev || r.history.length !== action.steps.length) return state;
      return { ...state, recipe: { ...r, steps: action.steps, before: action.before } };
    }
    case "markLoad": {
      // TASK-0098: the log a library load's replay left is the load's own, as one undo step.
      const r = state.recipe;
      const cause = action.before.cause;
      if (cause.kind !== "load") return state;
      if (r.rev !== action.rev || r.history.length !== cause.scenario.edits.length) return state;
      return { ...state, recipe: { ...r, before: action.before } };
    }
    case "expectMerge": {
      // TASK-0108: a loaded scenario's recorded collision, for the run its replay left at `rev`.
      const r = state.recipe;
      if (r.rev !== action.rev || r.firstMerge) return state;
      return { ...state, recipe: { ...r, expected: action.expected, check: "pending" } };
    }
  }
}

type Client = ReturnType<typeof createSimClient>;
type Waiter = { resolve: (r: EditResult) => void; acked: boolean };
const ABORTED: EditResult = {
  ok: false,
  code: "notReady",
  message:
    "The simulation engine stopped before the change was applied. Use Retry, then try again.",
};

export function useSim() {
  const [state, dispatch] = useReducer(reducer, initialState);
  const client = useRef<Client | null>(null);
  const waiting = useRef(new Map<number, Waiter>());
  const nextId = useRef(1);
  const failed = useRef(false);
  // The newest snapshot, readable synchronously when an awaited edit resolves (library replay
  // resolves each name against it). Set before waiters resolve.
  const latest = useRef<Snapshot | null>(null);
  // CODEX-0074 L2: the last Play or Pause sent, readable in the same task (state lags a render),
  // so Undo can pause a run whose Play is still on its way. Cleared when the worker stops itself.
  const lastTransport = useRef<"play" | "pause" | null>(null);
  // TASK-0085: the undo step of edits started inside `asOneStep`, else null (one step each).
  const stepToken = useRef<number | null>(null);
  const stepSeq = useRef(0);

  useEffect(() => {
    let live = true;
    const waiters = waiting.current;
    const settleAll = (result: EditResult) => {
      for (const w of waiters.values()) w.resolve(result);
      waiters.clear();
    };
    let c: Client;
    try {
      c = createSimClient((event) => {
        if (!live) return;
        if (failed.current && event.type !== "ready") return;
        // The reducer runs first so state is committed before any awaiting caller continues.
        dispatch({ type: "event", event });
        if (event.type === "snapshot") latest.current = event.snapshot;
        if (event.type === "ready" || event.type === "halted") lastTransport.current = null;
        if (event.type === "ready") failed.current = false;
        else if (event.type === "edit") {
          const w = waiters.get(event.id);
          if (w && event.ok) w.acked = true;
          else if (w && !event.ok) {
            waiters.delete(event.id);
            w.resolve(event);
          }
        } else if (event.type === "snapshot") {
          for (const [id, w] of waiters)
            if (w.acked) {
              waiters.delete(id);
              w.resolve({ ok: true });
            }
        } else if (event.type === "halted" && event.code === "load") {
          failed.current = true;
          settleAll(ABORTED);
        }
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      dispatch({
        type: "event",
        event: {
          type: "halted",
          code: "load",
          message: `The simulation worker could not be created (${message}). Reload the page.`,
        },
      });
      return;
    }
    client.current = c;
    failed.current = false;
    dispatch({ type: "loading" });
    c.send({ type: "init" });
    // StrictMode mounts twice: the first client must be fully released.
    return () => {
      live = false;
      c.dispose();
      if (client.current === c) client.current = null;
      settleAll(ABORTED);
    };
  }, []);

  const send = useCallback((cmd: Command) => client.current?.send(cmd), []);

  const edit = useCallback(
    (
      kind: EditKind,
      subject: string,
      build: (id: number) => Command,
      extra: Pick<PendingEdit, "quiet" | "record" | "presetId" | "text"> = {},
    ): Promise<EditResult> => {
      const c = client.current;
      if (!c || failed.current) return Promise.resolve(ABORTED);
      const id = nextId.current++;
      const step = stepToken.current ?? ++stepSeq.current;
      dispatch({ type: "editStart", edit: { id, kind, subject, acked: false, step, ...extra } });
      return new Promise<EditResult>((resolve) => {
        waiting.current.set(id, { resolve, acked: false });
        try {
          c.send(build(id));
        } catch (error) {
          waiting.current.delete(id);
          const message = error instanceof Error ? error.message : String(error);
          dispatch({ type: "editAbort", id, message });
          resolve({ ok: false, code: "notReady", message });
        }
      });
    },
    [],
  );

  return {
    state,
    retry: useCallback(() => {
      dispatch({ type: "loading" });
      send({ type: "init" });
    }, [send]),
    play: useCallback(() => {
      lastTransport.current = "play";
      dispatch({ type: "transport", action: "play" });
      send({ type: "play" });
    }, [send]),
    pause: useCallback(() => {
      lastTransport.current = "pause";
      dispatch({ type: "transport", action: "pause" });
      send({ type: "pause" });
    }, [send]),
    setRate: useCallback(
      (rate: Rate) => {
        dispatch({ type: "rate", rate });
        send({ type: "setRate", daysPerS: rate });
      },
      [send],
    ),
    /** Routes a local message (e.g. a field validation error) through the single live region. */
    announce: useCallback((text: string) => dispatch({ type: "announce", text }), []),
    /** TASK-0031: hides the merge notice until the next merge. */
    dismissMerges: useCallback(() => dispatch({ type: "dismissMerges" }), []),
    reset: useCallback(
      (quiet = false) =>
        edit("reset", "", (id) => ({ type: "reset", id }), { quiet, record: { type: "reset" } }),
      [edit],
    ),
    // `quiet` is for library replay: it announces and moves focus once, for the whole recipe.
    setMass: useCallback(
      (index: number, name: string, massKg: number, quiet = false) =>
        edit("setMass", name, (id) => ({ type: "setMass", id, index, massKg }), {
          quiet,
          record: { type: "setMass", name, massKg },
        }),
      [edit],
    ),
    addPlanet: useCallback(
      (orbitM: number, massKg: number, quiet = false) =>
        edit("addPlanet", "Nova", (id) => ({ type: "addPlanet", id, orbitM, massKg }), {
          quiet,
          record: { type: "addPlanet", orbitM, massKg },
        }),
      [edit],
    ),
    loadPreset: useCallback(
      (preset: Preset, quiet = false) =>
        edit("loadPreset", preset.name, (id) => ({ type: "loadPreset", id, preset: preset.id }), {
          quiet,
          presetId: preset.id,
          record: { type: "loadPreset", preset: preset.id },
        }),
      [edit],
    ),
    removeBody: useCallback(
      (index: number, name: string, quiet = false) =>
        edit("removeBody", name, (id) => ({ type: "removeBody", id, index }), {
          quiet,
          record: { type: "removeBody", name },
        }),
      [edit],
    ),
    // worker-v1.3 builder edits (TASK-0030). Subjects are option names; the appended body's
    // engine name arrives with the rebuilt snapshot (`completed.subject`). Each is recorded as a
    // scenario-v2 edit with body names read from the newest snapshot (TASK-0038).
    addStar: useCallback(
      (kind: BuilderOption, positionM: Vec3, velocityMS: Vec3, opts: EditOpts = {}) =>
        edit(
          "addStar",
          kind.name,
          (id) => ({ type: "addStar", id, kind: kind.id, positionM, velocityMS }),
          { ...opts, record: { type: "addStar", kind: kind.id, positionM, velocityMS } },
        ),
      [edit],
    ),
    addCompanion: useCallback(
      (kind: BuilderOption, host: number, separationM: number, opts: EditOpts = {}) =>
        edit(
          "addCompanion",
          kind.name,
          (id) => ({ type: "addCompanion", id, kind: kind.id, host, separationM }),
          withRecord(opts, nameAt(latest.current, host), (hostName) => ({
            type: "addCompanion",
            kind: kind.id,
            host: hostName,
            separationM,
          })),
        ),
      [edit],
    ),
    addBody: useCallback(
      (
        template: BuilderOption,
        host: number,
        orbitM: number,
        massKg: number | null,
        opts: EditOpts = {},
      ) =>
        edit(
          "addBody",
          template.name,
          (id) => ({ type: "addBody", id, template: template.id, host, orbitM, massKg }),
          withRecord(opts, nameAt(latest.current, host), (hostName) => ({
            type: "addBody",
            template: template.id,
            host: hostName,
            orbitM,
            massKg,
          })),
        ),
      [edit],
    ),
    setState: useCallback(
      (index: number, name: string, positionM: Vec3, velocityMS: Vec3, opts: EditOpts = {}) =>
        edit("setState", name, (id) => ({ type: "setState", id, index, positionM, velocityMS }), {
          ...opts,
          record: { type: "setState", name, positionM, velocityMS },
        }),
      [edit],
    ),
    /** worker-v1.5: ages a generated main-sequence star (s). Rebuilds the run from day 0. */
    setStarAge: useCallback(
      (index: number, name: string, ageS: number, quiet = false) =>
        edit("setStarAge", name, (id) => ({ type: "setStarAge", id, index, ageS }), {
          quiet,
          record: { type: "setStarAge", name, ageS },
        }),
      [edit],
    ),
    /**
     * worker-v1.6: turns a star into star kind `kind` with the same mass, position and velocity.
     * Kind 5 makes a black hole named "<name> (black hole)". Rebuilds the run from day 0.
     */
    replaceStar: useCallback(
      (index: number, name: string, kind: number, quiet = false) =>
        edit("replaceStar", name, (id) => ({ type: "replaceStar", id, index, kind }), {
          quiet,
          record: { type: "replaceStar", name, kind },
        }),
      [edit],
    ),
    /**
     * TASK-0085: runs `work`, recording every edit it starts as one undo step (a canvas
     * placement, a redone placement). Callers hold the edit gate meanwhile, so nothing else edits.
     */
    asOneStep: useCallback(async <T>(work: () => Promise<T>): Promise<T> => {
      const outer = stepToken.current;
      if (outer === null) stepToken.current = ++stepSeq.current;
      try {
        return await work();
      } finally {
        if (outer === null) stepToken.current = null;
      }
    }, []),
    /** TASK-0085: restores the undo steps an undo replay rebuilt, if the log is still at `rev`. */
    regroup: useCallback(
      (rev: number, steps: readonly number[], before: PriorRecipe | null) =>
        dispatch({ type: "regroup", rev, steps, before }),
      [],
    ),
    /**
     * TASK-0098: makes the library load whose replay left the log at `rev` one undo step. `prior`
     * is the log before the load and `scenario` the recipe as far as it applied. A load that
     * changes nothing (an empty log, the same preset, no edits) keeps the older record, like a
     * same-preset load.
     */
    markLoad: useCallback((prior: Recipe, rev: number, name: string, scenario: Scenario) => {
      if (
        prior.history.length === 0 &&
        prior.preset === scenario.preset &&
        scenario.edits.length === 0
      )
        return;
      const before: PriorRecipe = {
        preset: prior.preset,
        history: prior.history,
        steps: prior.steps,
        merged: prior.merged,
        before: prior.before,
        cause: { kind: "load", name, scenario },
      };
      dispatch({ type: "markLoad", rev, before });
    }, []),
    /**
     * TASK-0108: checks the run a library load's replay left at `rev` against the collision its
     * scenario recorded (scenario-v2 "Runs with a collision").
     */
    expectMerge: useCallback(
      (rev: number, expected: ExpectedMerge) => dispatch({ type: "expectMerge", rev, expected }),
      [],
    ),
    /** Whether the last transport command sent was Play (read synchronously, TASK-0079). */
    playSent: useCallback(() => lastTransport.current === "play", []),
    /** The newest snapshot received, read synchronously (not a render value). */
    latestSnapshot: useCallback(() => latest.current, []),
  };
}

export type Sim = ReturnType<typeof useSim>;

/** Options for builder edits: `quiet` skips the announcement, `text` overrides it. */
export type EditOpts = { quiet?: boolean; text?: string | undefined };

const nameAt = (snapshot: Snapshot | null, index: number): string | null =>
  snapshot?.bodies[index]?.name ?? null;

/**
 * Adds the log entry for an edit that refers to a host by index. Without a resolvable name
 * (no snapshot yet) the edit still runs but is not recorded; the worker would refuse it anyway.
 */
function withRecord(
  opts: EditOpts,
  host: string | null,
  make: (host: string) => HistoryEntry,
): EditOpts & { record?: HistoryEntry } {
  return host === null ? opts : { ...opts, record: make(host) };
}
