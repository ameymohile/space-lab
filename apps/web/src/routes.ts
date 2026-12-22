import { type ComponentType, createElement, lazy, useState } from "react";

// The one list of labs (TASK-0063): main.tsx routes the hash with it and LabsNav lists it, in
// this order. The solar system lab has no pattern: any hash no page matches renders App.
// Every lab's page is a lazy chunk, App included (TASK-0091): an experience route then loads
// neither the solar system lab nor three, and #/ does not load the experience pages.
export type LabId = "solar" | "relativity" | "stellar" | "stars" | "galaxies" | "wormhole";

type Page = {
  /** Renders the page; suspends (React.lazy) only if its chunk has not loaded yet. */
  Page: () => React.JSX.Element;
  /** Starts loading the chunk; main.tsx awaits this for the first route before rendering. */
  preload: () => Promise<unknown>;
  /** Whether the chunk has loaded, so the page renders without suspending (LabsNav, TASK-0105). */
  ready: () => boolean;
};

/**
 * A lazily loaded page. React 19 keeps a Suspense fallback up for at least 300 ms once shown
 * (FALLBACK_THROTTLE_MS), so suspending on a chunk that arrives in 20 ms would still delay the
 * page by 300 ms. A page whose chunk has already loaded (main.tsx preloads the first route's)
 * renders the component directly and never suspends; otherwise it renders the React.lazy
 * component. Each mounted instance keeps the type it started with, so it never remounts.
 */
function page(load: () => Promise<ComponentType>): Page {
  let loaded: ComponentType | undefined;
  let pending: Promise<ComponentType> | undefined;
  const preload = () => {
    pending ??= load().then(
      (c) => (loaded = c),
      (err) => {
        pending = undefined; // a failed chunk is fetched again (and fails visibly) on render
        throw err;
      },
    );
    return pending;
  };
  const Lazy = lazy(() => preload().then((c) => ({ default: c })));
  // biome-ignore lint/correctness/noComponentHookFactories: called once per route at module load
  const Page = () => {
    const [Component] = useState<ComponentType>(() => loaded ?? Lazy);
    return createElement(Component);
  };
  return { Page, preload, ready: () => loaded !== undefined };
}

export type PageRoute = Page & {
  id: Exclude<LabId, "solar">;
  pattern: RegExp;
  hash: string;
  label: string;
  title: string;
  loading: string;
};
export type Lab = {
  id: LabId;
  hash: string;
  label: string;
  pattern: RegExp | null;
  /** Starts loading the lab's chunk (LabsNav, on hover, focus or touch of its link). */
  preload: () => Promise<unknown>;
  /** Whether the chunk has loaded (LabsNav holds a click on a link until it has, TASK-0105). */
  ready: () => boolean;
};

/** A page route matches its hash alone or followed by a section, e.g. #/relativity/lensing. */
const at = (hash: string) => new RegExp(`^${hash.replace("/", "\\/")}(\\/|$)`);

export type SolarLab = Lab & Page & { loading: string };
export const SOLAR: SolarLab = {
  id: "solar",
  hash: "#/",
  label: "Solar system lab",
  pattern: null,
  loading: "Loading the solar system lab…",
  ...page(() => import("./App").then((m) => m.App)),
};

export const ROUTES: readonly PageRoute[] = [
  {
    id: "relativity",
    pattern: at("#/relativity"),
    hash: "#/relativity",
    label: "Black hole lab",
    title: "Space Lab · Black hole up close",
    loading: "Loading the relativity lab…",
    ...page(() => import("./relativity/RelativityPage").then((m) => m.default)),
  },
  {
    id: "stellar",
    pattern: at("#/stars-life"),
    hash: "#/stars-life",
    label: "Life of a star",
    title: "Space Lab · Life of a star",
    loading: "Loading the life of a star…",
    ...page(() => import("./stellar/StellarPage").then((m) => m.default)),
  },
  {
    id: "stars",
    pattern: at("#/stars"),
    hash: "#/stars",
    label: "Nearby stars",
    title: "Space Lab · Nearby stars",
    loading: "Loading nearby stars…",
    ...page(() => import("./stars/StarsPage").then((m) => m.StarsPage)),
  },
  {
    id: "galaxies",
    pattern: at("#/galaxies"),
    hash: "#/galaxies",
    label: "Galaxy collisions",
    title: "Space Lab · Galaxy collisions",
    loading: "Loading galaxy collisions…",
    ...page(() => import("./galaxy/GalaxyPage").then((m) => m.default)),
  },
  {
    id: "wormhole",
    pattern: at("#/wormhole"),
    hash: "#/wormhole",
    label: "Wormholes (hypothetical)",
    title: "Space Lab · Wormholes (hypothetical)",
    loading: "Loading the wormhole lab…",
    ...page(() => import("./wormhole/WormholePage").then((m) => m.default)),
  },
];

/** Every lab in navigation order: the solar system lab first. */
export const LABS: readonly Lab[] = [SOLAR, ...ROUTES];

/** The page route for a hash, or null for the solar system lab. */
export const routeFor = (hash: string) => ROUTES.find((r) => r.pattern.test(hash)) ?? null;

/** The lab a hash shows. */
export const labFor = (hash: string): LabId => routeFor(hash)?.id ?? "solar";
