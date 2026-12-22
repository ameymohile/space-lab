import { lazy, StrictMode, Suspense, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./styles.css";

// Hash routing (TASK-0042): #/relativity[/<section>] renders the relativity page, everything else
// renders App. Once App has been shown it stays mounted (hidden) while the relativity page is
// open, so a sandbox run and its unsaved edits survive a visit to the other page.
const RelativityPage = lazy(() => import("./relativity/RelativityPage"));
const isRelativity = (hash: string) => /^#\/relativity(\/|$)/.test(hash);
const TITLES = { app: document.title, relativity: "Space Lab · Black hole up close" };

function Root() {
  const [hash, setHash] = useState(window.location.hash);
  const relativity = isRelativity(hash);
  const [appSeen, setAppSeen] = useState(!relativity);
  useEffect(() => {
    const onHash = () => setHash(window.location.hash);
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  useEffect(() => {
    if (!relativity) setAppSeen(true);
    document.title = relativity ? TITLES.relativity : TITLES.app;
  }, [relativity]);
  return (
    <>
      {appSeen ? (
        <div hidden={relativity} style={{ display: relativity ? "none" : "contents" }}>
          <App />
        </div>
      ) : null}
      {relativity ? (
        <Suspense fallback={<p role="status">Loading the relativity lab…</p>}>
          <RelativityPage />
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
