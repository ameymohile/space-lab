import { lazy } from "react";

// The one list of labs (TASK-0063): main.tsx routes the hash with it and LabsNav lists it, in
// this order. The solar system lab has no pattern: any hash no page matches renders App.
export type LabId = "solar" | "relativity" | "stellar" | "stars" | "galaxies" | "wormhole";

type Page = React.LazyExoticComponent<() => React.JSX.Element>;
export type PageRoute = {
  id: Exclude<LabId, "solar">;
  pattern: RegExp;
  hash: string;
  label: string;
  title: string;
  loading: string;
  Page: Page;
};
export type Lab = { id: LabId; hash: string; label: string; pattern: RegExp | null };

/** A page route matches its hash alone or followed by a section, e.g. #/relativity/lensing. */
const at = (hash: string) => new RegExp(`^${hash.replace("/", "\\/")}(\\/|$)`);

export const SOLAR: Lab = { id: "solar", hash: "#/", label: "Solar system lab", pattern: null };

export const ROUTES: readonly PageRoute[] = [
  {
    id: "relativity",
    pattern: at("#/relativity"),
    hash: "#/relativity",
    label: "Black hole lab",
    title: "Space Lab · Black hole up close",
    loading: "Loading the relativity lab…",
    Page: lazy(() => import("./relativity/RelativityPage")),
  },
  {
    id: "stellar",
    pattern: at("#/stars-life"),
    hash: "#/stars-life",
    label: "Life of a star",
    title: "Space Lab · Life of a star",
    loading: "Loading the life of a star…",
    Page: lazy(() => import("./stellar/StellarPage")),
  },
  {
    id: "stars",
    pattern: at("#/stars"),
    hash: "#/stars",
    label: "Nearby stars",
    title: "Space Lab · Nearby stars",
    loading: "Loading nearby stars…",
    Page: lazy(() => import("./stars/StarsPage").then((m) => ({ default: m.StarsPage }))),
  },
  {
    id: "galaxies",
    pattern: at("#/galaxies"),
    hash: "#/galaxies",
    label: "Galaxy collisions",
    title: "Space Lab · Galaxy collisions",
    loading: "Loading galaxy collisions…",
    Page: lazy(() => import("./galaxy/GalaxyPage")),
  },
  {
    id: "wormhole",
    pattern: at("#/wormhole"),
    hash: "#/wormhole",
    label: "Wormholes (hypothetical)",
    title: "Space Lab · Wormholes (hypothetical)",
    loading: "Loading the wormhole lab…",
    Page: lazy(() => import("./wormhole/WormholePage")),
  },
];

/** Every lab in navigation order: the solar system lab first. */
export const LABS: readonly Lab[] = [SOLAR, ...ROUTES];

/** The page route for a hash, or null for the solar system lab. */
export const routeFor = (hash: string) => ROUTES.find((r) => r.pattern.test(hash)) ?? null;

/** The lab a hash shows. */
export const labFor = (hash: string): LabId => routeFor(hash)?.id ?? "solar";
