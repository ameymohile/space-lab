import { StrictMode, Suspense, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { routeFor } from "./routes";
import "./styles.css";

// Hash routing (TASK-0042, generalised by the orchestrator; the table is routes.ts since
// TASK-0063): each experience page has a route; everything else renders App. Once App has been
// shown it stays mounted (hidden) while another page is open, so a sandbox run and its unsaved
// edits survive the visit (App pauses a running sandbox when the hash changes).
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
