import { type ReactNode, useEffect, useState } from "react";
import type { WhEngine } from "./engine";

/** The sentence shown wherever wormhole physics is used (TASK-0059 spec, verbatim). */
export const HYPOTHETICAL =
  "Hypothetical: requires exotic matter (negative energy density) that has never been observed; no evidence that traversable wormholes exist.";

/** The labelled warning, repeated in every section. */
export function Hypothetical() {
  return (
    <p className="wh-hypothetical">
      <strong>{HYPOTHETICAL.split(":")[0]}:</strong>
      {HYPOTHETICAL.slice(HYPOTHETICAL.indexOf(":") + 1)}
    </p>
  );
}

/** The tag next to every number on this page; `detail` adds the model or provenance. */
export function HypTag({ detail }: { detail?: string }) {
  return <span className="tag wh-tag">{detail ? `Hypothetical · ${detail}` : "Hypothetical"}</span>;
}

export function HypFact(props: { label: ReactNode; detail?: string; children: ReactNode }) {
  return (
    <div className="fact">
      <dt>
        <span>{props.label}</span>
        <HypTag {...(props.detail ? { detail: props.detail } : {})} />
      </dt>
      <dd className="num">{props.children}</dd>
    </div>
  );
}

/** Runs an engine query when its inputs change; stale answers are dropped. */
export function useWhQuery<T>(
  engine: WhEngine,
  run: (e: WhEngine) => Promise<T>,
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

/** A duration with a readable unit. */
export function fmtDuration(s: number, fmt: (x: number, sig?: number) => string): string {
  const YEAR = 365.25 * 86400;
  if (!Number.isFinite(s)) return String(s);
  if (s < 1e-3) return `${fmt(s * 1e6)} µs`;
  if (s < 1) return `${fmt(s * 1e3)} ms`;
  if (s < 120) return `${fmt(s)} s`;
  if (s < 7200) return `${fmt(s / 60)} min`;
  if (s < 2 * 86400) return `${fmt(s / 3600)} h`;
  if (s < YEAR) return `${fmt(s / 86400)} days`;
  return `${fmt(s / YEAR)} years`;
}
