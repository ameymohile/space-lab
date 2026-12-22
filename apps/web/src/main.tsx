import { lazy, StrictMode, Suspense, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./styles.css";

// Hash routing (TASK-0042, generalised by the orchestrator): each experience page has a route
// below; everything else renders App. Once App has been shown it stays mounted (hidden) while
// another page is open, so a sandbox run and its unsaved edits survive the visit (App pauses a
// running sandbox when the hash changes).
type Route = {
  pattern: RegExp;
  title: string;
  loading: string;
  Page: React.LazyExoticComponent<() => React.JSX.Element>;
};
const ROUTES: readonly Route[] = [
  {
    pattern: /^#\/relativity(\/|$)/,
    title: "Space Lab · Black hole up close",
    loading: "Loading the relativity lab…",
    Page: lazy(() => import("./relativity/RelativityPage")),
  },
  {
    pattern: /^#\/wormhole(\/|$)/,
    title: "Space Lab · Wormholes (hypothetical)",
    loading: "Loading the wormhole lab…",
    Page: lazy(() => import("./wormhole/WormholePage")),
  },
  {
    pattern: /^#\/stars-life(\/|$)/,
    title: "Space Lab · Life of a star",
    loading: "Loading the life of a star…",
    Page: lazy(() => import("./stellar/StellarPage")),
  },
  {
    pattern: /^#\/galaxies(\/|$)/,
    title: "Space Lab · Galaxy collisions",
    loading: "Loading galaxy collisions…",
    Page: lazy(() => import("./galaxy/GalaxyPage")),
  },
  {
    pattern: /^#\/stars(\/|$)/,
    title: "Space Lab · Nearby stars",
    loading: "Loading nearby stars…",
    Page: lazy(() => import("./stars/StarsPage").then((m) => ({ default: m.StarsPage }))),
  },
];
const APP_TITLE = document.title;
const routeFor = (hash: string) => ROUTES.find((r) => r.pattern.test(hash)) ?? null;

function Root() {
  const [hash, setHash] = useState(window.location.hash);
  const route = routeFor(hash);
  const [appSeen, setAppSeen] = useState(route === null);
  useEffect(() => {
    const onHash = () => setHash(window.location.hash);
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  useEffect(() => {
    if (route === null) setAppSeen(true);
    document.title = route?.title ?? APP_TITLE;
  }, [route]);
  return (
    <>
      {appSeen ? (
        <div hidden={route !== null} style={{ display: route !== null ? "none" : "contents" }}>
          <App />
        </div>
      ) : null}
      {route !== null ? (
        <Suspense fallback={<p role="status">{route.loading}</p>}>
          <route.Page />
        </Suspense>
      ) : null}
    </>
  );
}

const root = document.getElementById("root");
if (!root) throw new Error("Space Lab: #root element is missing from index.html");
createRoot(root).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
