// React side of worker protocol v1. Issues commands, mirrors worker events, never computes physics.
import { useCallback, useEffect, useReducer, useRef } from "react";
import type { Snapshot } from "../model";
import { createSimClient } from "../sim/client";
import type { Command, FailureCode, Limits, Rate, WorkerEvent } from "../sim/protocol";
import { daysText, elapsedDays } from "./format";

export type Phase = "loading" | "paused" | "running" | "halted" | "load-failed";
export type EditKind = "reset" | "setMass" | "addPlanet" | "removeBody";
export type EditResult = { ok: true } | { ok: false; code: FailureCode; message: string };
export type PendingEdit = { id: number; kind: EditKind; subject: string };

export type SimState = {
  phase: Phase;
  snapshot: Snapshot | null;
  limits: Limits | null;
  rate: Rate;
  halt: { code: FailureCode; message: string } | null;
  /** The edit awaiting a reply, keyed by its correlation id. One at a time prevents duplicates. */
  pending: PendingEdit | null;
  /** True after any accepted change away from the default catalog configuration. */
  customized: boolean;
  /** Text for the single polite live region. `seq` lets an identical message be re-announced. */
  announcement: { text: string; seq: number };
};

type Action =
  | { type: "event"; event: WorkerEvent }
  | { type: "loading" }
  | { type: "play" }
  | { type: "pause" }
  | { type: "rate"; rate: Rate }
  | { type: "editStart"; edit: PendingEdit }
  | { type: "editAbort"; id: number; message: string };

const initialState: SimState = {
  phase: "loading",
  snapshot: null,
  limits: null,
  rate: 5,
  halt: null,
  pending: null,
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
  }
}

function onEvent(state: SimState, e: WorkerEvent): SimState {
  switch (e.type) {
    case "ready":
      return { ...state, limits: e.limits };
    case "snapshot": {
      const first = state.snapshot === null || state.phase === "loading";
      let phase: Phase = state.phase;
      if (state.halt) phase = "halted";
      else if (!e.running) phase = "paused";
      // A running snapshot only confirms the user's Play. It never overrides a Pause already sent.
      else if (state.phase === "running") phase = "running";
      else if (first) phase = "paused";
      return {
        ...state,
        snapshot: e.snapshot,
        phase,
        rate: first ? e.rate : state.rate,
        announcement: first
          ? announce(state, "Simulation ready. Paused at day 0.")
          : state.phase === "running" && phase === "paused"
            ? announce(state, `Paused at day ${daysText(elapsedDays(e.snapshot.elapsedS))}.`)
            : state.announcement,
      };
    }
    case "edit": {
      const edit = state.pending?.id === e.id ? state.pending : null;
      if (!edit) return state;
      if (!e.ok)
        return {
          ...state,
          pending: null,
          announcement: announce(state, `Not applied. ${e.message}`),
        };
      return {
        ...state,
        pending: null,
        halt: null,
        phase: "paused",
        customized: edit.kind !== "reset",
        announcement: announce(state, editSuccessText(edit)),
      };
    }
    case "halted": {
      const loadFailed = e.code === "load" || state.snapshot === null;
      return {
        ...state,
        phase: loadFailed ? "load-failed" : "halted",
        halt: { code: e.code, message: e.message },
        pending: null,
        announcement: announce(
          state,
          loadFailed ? `Could not load the simulation. ${e.message}` : `Run halted. ${e.message}`,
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
        announcement: announce(state, "Loading the simulation engine."),
      };
    case "play":
      return {
        ...state,
        phase: "running",
        announcement: announce(state, `Running at ${state.rate} simulated days per second.`),
      };
    case "pause":
      return {
        ...state,
        phase: "paused",
        announcement: announce(
          state,
          `Paused at day ${daysText(elapsedDays(state.snapshot?.elapsedS))}.`,
        ),
      };
    case "rate":
      return {
        ...state,
        rate: action.rate,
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
  }
}

type Client = ReturnType<typeof createSimClient>;
const ABORTED: EditResult = {
  ok: false,
  code: "notReady",
  message: "The simulation engine restarted before replying. Try again.",
};

export function useSim() {
  const [state, dispatch] = useReducer(reducer, initialState);
  const client = useRef<Client | null>(null);
  const waiting = useRef(new Map<number, (r: EditResult) => void>());
  const nextId = useRef(1);

  useEffect(() => {
    let live = true;
    const pendingReplies = waiting.current;
    const c = createSimClient((event) => {
      if (!live) return;
      if (event.type === "edit") {
        const resolve = pendingReplies.get(event.id);
        pendingReplies.delete(event.id);
        resolve?.(event.ok ? { ok: true } : event);
      }
      dispatch({ type: "event", event });
    });
    client.current = c;
    dispatch({ type: "loading" });
    c.send({ type: "init" });
    // StrictMode mounts twice: the first client must be fully released.
    return () => {
      live = false;
      c.dispose();
      if (client.current === c) client.current = null;
      for (const resolve of pendingReplies.values()) resolve(ABORTED);
      pendingReplies.clear();
    };
  }, []);

  const send = useCallback((cmd: Command) => client.current?.send(cmd), []);

  const edit = useCallback(
    (kind: EditKind, subject: string, build: (id: number) => Command): Promise<EditResult> => {
      const c = client.current;
      if (!c) return Promise.resolve(ABORTED);
      const id = nextId.current++;
      dispatch({ type: "editStart", edit: { id, kind, subject } });
      return new Promise<EditResult>((resolve) => {
        waiting.current.set(id, resolve);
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
      dispatch({ type: "play" });
      send({ type: "play" });
    }, [send]),
    pause: useCallback(() => {
      dispatch({ type: "pause" });
      send({ type: "pause" });
    }, [send]),
    setRate: useCallback(
      (rate: Rate) => {
        dispatch({ type: "rate", rate });
        send({ type: "setRate", daysPerS: rate });
      },
      [send],
    ),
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
    removeBody: useCallback(
      (index: number, name: string) =>
        edit("removeBody", name, (id) => ({ type: "removeBody", id, index })),
      [edit],
    ),
  };
}

export type Sim = ReturnType<typeof useSim>;
