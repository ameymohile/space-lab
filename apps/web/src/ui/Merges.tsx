import { useId } from "react";
import type { Merge } from "../sim/protocol";
import { mergeText } from "./useSim";

/**
 * TASK-0031: the merges of this run (worker-v1.3 `merged`), kept on screen until dismissed or
 * the run is rebuilt. Not a live region: each merge is announced once through the app's single
 * polite region when its event arrives.
 */
export function Merges({ merges, onDismiss }: { merges: readonly Merge[]; onDismiss: () => void }) {
  const headingId = useId();
  if (merges.length === 0) return null;
  return (
    <section className="merges" aria-labelledby={headingId}>
      <h2 id={headingId}>
        {merges.length === 1 ? "A merge happened in this run" : "Merges in this run"}
      </h2>
      <ul>
        {merges.map((m, i) => (
          // The same pair can merge again only after a rebuild, which clears the list.
          // biome-ignore lint/suspicious/noArrayIndexKey: the list only grows, in order.
          <li key={i}>{mergeText(m)}</li>
        ))}
      </ul>
      <p className="hint">
        Bodies that touch merge into one, the more massive one surviving (a black hole always
        survives). Mass and linear momentum are conserved exactly; orbital angular momentum is not,
        and energy is lost to the impact. Radii assume equal density; a black hole's is 2GM/c². The
        view, readings and compare table now show the survivor only.
      </p>
      <button type="button" className="btn btn-small" onClick={onDismiss}>
        Dismiss<span className="sr-only"> the merge notice</span>
      </button>
    </section>
  );
}
