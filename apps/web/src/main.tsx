import { StrictMode, Suspense, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { routeFor, SOLAR } from "./routes";
import { ErrorBoundary } from "./ui/ErrorBoundary";
import "./styles.css";

// Hash routing (TASK-0042, generalised by the orchestrator; the table is routes.ts since
// TASK-0063): each experience page has a route; everything else renders App. Every page,
// App included, is a lazy chunk loaded on first visit (TASK-0091). Once App has been
// shown it stays mounted (hidden) while another page is open, so a sandbox run and its unsaved
// edits survive the visit (App pauses a running sandbox when the hash changes). Error boundaries
// (TASK-0090) keep a render failure in one part from unmounting the others.
const APP_TITLE = document.title;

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
          <ErrorBoundary part="the solar system lab">
            <Suspense fallback={<p role="status">{SOLAR.loading}</p>}>
              <SOLAR.Page />
            </Suspense>
          </ErrorBoundary>
        </div>
      ) : null}
      {route !== null ? (
        // Keyed by route: a failed page recovers when the learner opens another lab.
        <ErrorBoundary key={route.id} part={route.label}>
          <Suspense fallback={<p role="status">{route.loading}</p>}>
            <route.Page />
          </Suspense>
        </ErrorBoundary>
      ) : null}
    </>
  );
}

const root = document.getElementById("root");
if (!root) throw new Error("Space Lab: #root element is missing from index.html");
// Load the first route's chunk before the first render, so it shows without a Suspense
// fallback (see page() in routes.ts). A failed load is retried by the render, whose error
// boundary then shows it.
await (routeFor(window.location.hash) ?? SOLAR).preload().catch(() => undefined);
createRoot(root).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
