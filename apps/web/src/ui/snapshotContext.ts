// TASK-0062: the moving snapshot, for small leaf readouts only. Panels that do not show live values
// are memoised and take stable props; a leaf that does reads the snapshot here, so a new snapshot
// re-renders that leaf and not the panel around it.
import { createContext, useContext } from "react";
import type { Snapshot } from "../model";

export const SnapshotContext = createContext<Snapshot | null>(null);

export const useSnapshot = (): Snapshot | null => useContext(SnapshotContext);
