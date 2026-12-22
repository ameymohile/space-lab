import { stellar } from "./stellar";
import { stellarAgeing } from "./stellarAgeing";
import type { Entry } from "./types";

const shown: readonly Entry[] = [...stellar, stellarAgeing];

/** The entries Life of a star shows (TASK-0099: it does not load the rest of the catalog). */
export const getEntry = (id: string): Entry | undefined => shown.find((e) => e.id === id);
