// React side of worker protocol v1.1. Issues commands, mirrors worker events, never computes physics.
//
// Every visible state change is committed from the worker event that confirms it:
// - an edit stays pending until its rebuilt t = 0 snapshot is installed, so indices, selection,
//   controls and the success announcement change together (review M1a #1);
// - Play and Pause stay pending until a snapshot with the matching `running` flag (#2);
// - a fatal `halted`/`load` makes the retained snapshot stale, settles pending edits and ignores
//   any later events until a fresh `ready` arrives after Retry (#3).
import { useCallback, useEffect, useReducer, useRef } from "react";
import type { Snapshot } from "../model";
import { createSimClient } from "../sim/client";
import type { Command, FailureCode, Limits, Preset, Rate, WorkerEvent } from "../sim/protocol";
import { daysText, elapsedDays } from "./format";

export type Phase = "loading" | "paused" | "running" | "halted" | "load-failed";
export type EditKind = "reset" | "setMass" | "addPlanet" | "removeBody" | "loadPreset";
export type EditResult = { ok: true } | { ok: false; code: FailureCode; message: string };
/** `acked` is set by `edit ok`; the edit completes only when the following snapshot lands. */
export type PendingEdit = { id: number; kind: EditKind; subject: string; acked: boolean };
export type Transport = "play" | "pause" | null;

export type SimState = {
  phase: Phase;
  snapshot: Snapshot | null;
  limits: Limits | null;
  presets: readonly Preset[];
  /** Rate confirmed by the worker's latest snapshot. */
  rate: Rate;
  /** Rate the user chose that no snapshot has confirmed yet (e.g. changed while paused). */
  pendingRate: Rate | null;
  halt: { code: FailureCode; message: string } | null;
  pending: PendingEdit | null;
  transport: Transport;
  /** The latest edit that completed, so the UI can move focus after it is committed. */
  completed: { id: number; kind: EditKind; subject: string } | null;
  /** True after any accepted change away from the default catalog configuration. */
  customized: boolean;
  /** Text for the single polite live region. `seq` lets an identical message be re-announced. */
  announcement: { text: string; seq: number };
};

type Action =
  | { type: "event"; event: WorkerEvent }
  | { type: "loading" }
  | { type: "transport"; action: "play" | "pause" }
  | { type: "rate"; rate: Rate }
  | { type: "editStart"; edit: PendingEdit }
  | { type: "editAbort"; id: number; message: string }
  | { type: "announce"; text: string };

const initialState: SimState = {
  phase: "loading",
  snapshot: null,
  limits: null,
  presets: [],
  rate: 5,
  pendingRate: null,
  halt: null,
  pending: null,
  transport: null,
  completed: null,
  customized: false,
  announcement: { text: "", seq: 0 },
};

function announce(state: SimState, text: string): SimState["announcement"] {
  return { text, seq: state.announcement.seq + 1 };
}

function editSuccessText(edit: PendingEdit): string {
  switch (edit.kind) {
    case "reset":
      return "Catalog system restored. Run restarted at day 0, paused.";
    case "setMass":
      return `${edit.subject} mass applied. Run restarted at day 0, paused.`;
    case "addPlanet":
      return "Nova added. Run restarted at day 0, paused.";
    case "removeBody":
      return `${edit.subject} removed. Run restarted at day 0, paused.`;
    case "loadPreset":
      return `${edit.subject} loaded. Run restarted at day 0, paused.`;
  }
}

function onSnapshot(state: SimState, e: Extract<WorkerEvent, { type: "snapshot" }>): SimState {
  const first = state.phase === "loading";
  const days = daysText(elapsedDays(e.snapshot.elapsedS));
  const next: SimState = {
    ...state,
    snapshot: e.snapshot,
    rate: e.rate,
    pendingRate: state.pendingRate === e.rate ? null : state.pendingRate,
  };

  // The rebuilt snapshot of an acknowledged edit: commit everything at once.
  if (state.pending?.acked) {
    const edit = state.pending;
    return {
      ...next,
      phase: "paused",
      halt: null,
      pending: null,
      transport: null,
      completed: { id: edit.id, kind: edit.kind, subject: edit.subject },
      // A freshly loaded preset is its own default; Reset restores the current preset.
      customized: edit.kind !== "reset" && edit.kind !== "loadPreset",
      announcement: announce(state, editSuccessText(edit)),
    };
  }

  if (first)
    return {
      ...next,
      phase: e.running ? "running" : "paused",
      halt: null,
      transport: null,
      announcement: announce(state, `Simulation ready. Paused at day ${days}.`),
    };

  // A stopped run stays halted until an edit succeeds; its final snapshot only updates data.
  if (state.phase === "halted") return { ...next, transport: null };

  const phase: Phase = e.running ? "running" : "paused";
  const settled =
    (state.transport === "play" && e.running) || (state.transport === "pause" && !e.running);
  return {
    ...next,
    phase,
    transport: settled ? null : state.transport,
    announcement:
      state.transport === "pause" && !e.running
        ? announce(state, `Paused at day ${days}.`)
        : state.transport === "play" && e.running
          ? announce(state, `Running at ${e.rate} simulated days per second.`)
          : state.announcement,
  };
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
        phase: "loading",
        halt: null,
        pending: null,
        transport: null,
        pendingRate: null,
        customized: false,
      };
    case "snapshot":
      return onSnapshot(state, e);
    case "edit": {
      const edit = state.pending?.id === e.id ? state.pending : null;
      if (!edit) return state;
      if (e.ok) return { ...state, pending: { ...edit, acked: true } };
      return {
        ...state,
        pending: null,
        announcement: announce(state, `Not applied. ${e.message}`),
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
  }
}

function reducer(state: SimState, action: Action): SimState {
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
        announcement: announce(state, `Rate set to ${action.rate} simulated days per second.`),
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
    (kind: EditKind, subject: string, build: (id: number) => Command): Promise<EditResult> => {
      const c = client.current;
      if (!c || failed.current) return Promise.resolve(ABORTED);
      const id = nextId.current++;
      dispatch({ type: "editStart", edit: { id, kind, subject, acked: false } });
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
      dispatch({ type: "transport", action: "play" });
      send({ type: "play" });
    }, [send]),
    pause: useCallback(() => {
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
    reset: useCallback(() => edit("reset", "", (id) => ({ type: "reset", id })), [edit]),
    setMass: useCallback(
      (index: number, name: string, massKg: number) =>
        edit("setMass", name, (id) => ({ type: "setMass", id, index, massKg })),
      [edit],
    ),
    addPlanet: useCallback(
      (orbitM: number, massKg: number) =>
        edit("addPlanet", "Nova", (id) => ({ type: "addPlanet", id, orbitM, massKg })),
      [edit],
    ),
    loadPreset: useCallback(
      (preset: Preset) =>
        edit("loadPreset", preset.name, (id) => ({ type: "loadPreset", id, preset: preset.id })),
      [edit],
    ),
    removeBody: useCallback(
      (index: number, name: string) =>
        edit("removeBody", name, (id) => ({ type: "removeBody", id, index })),
      [edit],
    ),
  };
}

export type Sim = ReturnType<typeof useSim>;
