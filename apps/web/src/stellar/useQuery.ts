import { useEffect, useState } from "react";
import type { StellarEngine } from "./engine";

/** Runs an engine query when its inputs change; stale answers are dropped (relativity/parts). */
export function useQuery<T>(
  engine: StellarEngine,
  run: (e: StellarEngine) => Promise<T>,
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
