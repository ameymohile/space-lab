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
          // biome-ignore lint/suspicious/noArrayIndexKey: the list only grows, in order.
          <li key={i}>{mergeText(m)}</li>
        ))}
      </ul>
      <p className="hint">
        Times mark the end of each simulation step. At contact the heavier body survives unless only
        the lighter one is a black hole. Merges conserve mass and linear momentum. They lose energy
        and can change orbital angular momentum. Radii assume equal density except for black holes
        (2GM/c²).
      </p>
      <button type="button" className="btn btn-small" onClick={onDismiss}>
        Dismiss<span className="sr-only"> the merge notice</span>
      </button>
    </section>
  );
}
