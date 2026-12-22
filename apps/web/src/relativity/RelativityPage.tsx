import { useCallback, useEffect, useState } from "react";
import { Clocks } from "./Clocks";
import { createRelEngine, type RelEngine } from "./engine";
import { Lensing } from "./Lensing";
import { NearLight } from "./NearLight";
import { Tides } from "./Tides";
import "./relativity.css";

// TASK-0042 "Black hole up close" (#/relativity). One stacked page, four sections, in reading
// order; the rationale is in docs/tasks/TASK-0042-black-hole-lab.md. In-page links use
// #/relativity/<section> so they never leave the route.
export const SECTIONS = [
  { id: "lensing", label: "Lensing" },
  { id: "clocks", label: "Clocks" },
  { id: "tides", label: "Tides" },
  { id: "speed", label: "Near light speed" },
] as const;

type State =
  | { status: "loading" }
  | { status: "ready"; engine: RelEngine }
  | { status: "error"; message: string };

function useEngine(): [State, () => void] {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<State>({ status: "loading" });
  // biome-ignore lint/correctness/useExhaustiveDependencies: attempt restarts the engine
  useEffect(() => {
    let live = true;
    let engine: RelEngine | null = null;
    setState({ status: "loading" });
    createRelEngine().then(
      (e) => {
        engine = e;
        if (live) setState({ status: "ready", engine: e });
        else e.dispose();
      },
      (err: unknown) =>
        live &&
        setState({ status: "error", message: err instanceof Error ? err.message : String(err) }),
    );
    return () => {
      live = false;
      engine?.dispose();
    };
  }, [attempt]);
  return [state, useCallback(() => setAttempt((n) => n + 1), [])];
}

/** Scrolls to and focuses the section named in #/relativity/<id>. */
function useSectionHash(ready: boolean) {
  useEffect(() => {
    const go = () => {
      const id = /^#\/relativity\/([a-z]+)/.exec(window.location.hash)?.[1];
      const heading = id ? document.getElementById(`rel-${id}`) : null;
      if (heading) {
        heading.scrollIntoView({ block: "start" });
        heading.focus({ preventScroll: true });
      }
    };
    if (ready) go();
    window.addEventListener("hashchange", go);
    return () => window.removeEventListener("hashchange", go);
  }, [ready]);
}

export default function RelativityPage() {
  const [state, retry] = useEngine();
  useSectionHash(state.status === "ready");
  return (
    <div className="rel-page">
      <header className="rel-masthead">
        <h1>
          Space Lab <span className="masthead-sub">Black hole up close</span>
        </h1>
        <nav aria-label="Labs">
          <ul className="rel-nav">
            <li>
              <a href="#/">Inner solar system</a>
            </li>
            <li>
              <a href="#/relativity" aria-current="page">
                Relativity lab
              </a>
            </li>
          </ul>
        </nav>
      </header>
      <nav className="rel-toc" aria-label="On this page">
        <ul className="rel-nav">
          {SECTIONS.map((s) => (
            <li key={s.id}>
              <a href={`#/relativity/${s.id}`}>{s.label}</a>
            </li>
          ))}
        </ul>
      </nav>
      <main className="rel-main">
        <p className="rel-intro">
          Gravitational lensing, time dilation and tidal stretching near a non-rotating
          (Schwarzschild) black hole. Every number is computed by the Rust relativity crate in a
          background worker and carries its model label; the background starfield is art.
        </p>
        {state.status === "loading" ? (
          <p className="rel-state" role="status">
            Starting the relativity engine…
          </p>
        ) : state.status === "error" ? (
          <div className="rel-state" role="alert">
            <h2>The relativity engine did not start</h2>
            <p>{state.message}</p>
            <button type="button" className="btn btn-primary" onClick={retry}>
              Try again
            </button>
          </div>
        ) : (
          <>
            <Lensing engine={state.engine} />
            <Clocks engine={state.engine} />
            <Tides engine={state.engine} />
          </>
        )}
        {/* Needs no engine: its readouts use the gate-checked mirrors. */}
        <NearLight />
      </main>
    </div>
  );
}
