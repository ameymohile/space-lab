# TASK-0105: click-only nav delay, library status, load redo view (TASK-0099 open 2, TASK-0098 open, WALKTHROUGH-0100 L4)
Base: 7104c69. Sole writer: Claude "followups". Branch task/0105-nav-library, worktree .tools/0105-nav-library.
- A LabsNav click with no prior hover/focus still shows the fallback ≥300 ms: hold the hash change until the chunk arrives (time-limited, e.g. 1 s, then navigate anyway), or restructure Suspense so the old page stays until the new one is ready. Measure with tests/e2e/perf-experiences.mjs --nav=click (medians of ≥5, interleaved, report load).
- Library status line: clear/replace the stale "Loaded “…”" after undo of a load and after later edits; L4: when returning to the lab after auto-pause, show a visible note (not only an announcement).
- Redo of a load re-applies the scenario's saved view (selection, overlays) if that is cheap and safe; otherwise document.
Files: apps/web/src/{main.tsx,routes.ts}, apps/web/src/ui/{LabsNav.tsx,Library.tsx,Undo.tsx}, tests, docs/PERFORMANCE.md, this file. Not useSim.ts/App.tsx (TASK-0102); if the auto-pause note needs App.tsx, write the exact patch in the task file instead. Failing-before tests. Full gate; one commit; no push.

## Result (Claude "followups")
**Click-only nav (TASK-0099 open).** `routes.ts`: each lab's `page()` exposes `ready()` (its
chunk has loaded). `LabsNav.tsx`: a plain click on a link whose lab is not ready is held:
`preventDefault`, start the load, set `location.hash` when it arrives or after `NAV_HOLD_MS`
(1 s), whichever is first; a failed load navigates at once (the error boundary shows it, as
before). Modifier/middle clicks and loaded labs keep the default. A later click, or any hash
change meanwhile (Back), cancels a held one. The old page stays during the hold; on arrival focus
moves to the new h1 and "<lab> page" is announced exactly as before (nav.mjs `arrived()`
checks both). Holding in LabsNav, not main.tsx, keeps the old page's own hashchange listeners
(App's auto-pause, the section-hash handlers) firing only when the page really changes.
main.tsx unchanged.

**Library status (TASK-0098 open, L4 second half).** `Library.tsx`: the status set at the end of a
load ("Loaded “…”", or "Stopped at step …" for a partial or refused load) records the recipe
revision it describes and is cleared once the revision moves on (a later edit, undo of the load,
reset, preset load). Other lines (Saved, Exported, errors) are unchanged.

**Redo of a load re-applies its view (TASK-0098 open).** Cheap and safe: the same
`applyView` call a load makes (selection, size mode, guides, overlays), view state only, no edit,
no undo step, nothing extra autosaved. `useLibrary` returns `applyView`; `Undo.tsx` calls it after
a complete redone load. `markLoad` now records a partial load without its `view`, since that load
applied none, so its Redo applies none either. Undo of a load still does not restore the view the
learner had before it (not recorded anywhere; left as is).

**Auto-pause note (L4 first half): not done in source; needs App.tsx (TASK-0102 owns it).** App
alone knows it paused the run on leaving. Exact patch below, trial-applied and tested here, then
reverted: with it the test passes; without it, it fails (`note.waitFor` timeout).

```diff
diff --git a/apps/web/src/App.tsx b/apps/web/src/App.tsx
--- a/apps/web/src/App.tsx
+++ b/apps/web/src/App.tsx
@@ -301,6 +301,9 @@ export function App() {
   // TASK-0038: overlay toggles live here so scenario v2 can save and restore them.
   const [overlays, setOverlays] = useState<OverlayToggles>(DEFAULT_OVERLAYS);
   const [confirmReset, setConfirmReset] = useState(false);
+  // TASK-0105 (WALKTHROUGH-0100 L4): the recipe revision at which leaving for another lab paused
+  // the run, so coming back shows a visible note until Play or the next change.
+  const [pausedAway, setPausedAway] = useState<number | null>(null);
   const [askPreset, setAskPreset] = useState<Preset | null>(null);
   const [drafts, setDrafts] = useState<Record<string, MassDraft>>({});
   const [focusTarget, setFocusTarget] = useState<string | null>(null);
@@ -349,18 +352,25 @@ export function App() {
   const runningRef = useRef(false);
   runningRef.current = phase === "running";
   const pauseSim = sim.pause;
+  const revRef = useRef(sim.state.recipe.rev);
+  revRef.current = sim.state.recipe.rev;
   useEffect(() => {
     const onHash = () => {
       if (
         window.location.hash.startsWith("#/") &&
         window.location.hash !== "#/" &&
         runningRef.current
-      )
+      ) {
         pauseSim();
+        setPausedAway(revRef.current);
+      }
     };
     window.addEventListener("hashchange", onHash);
     return () => window.removeEventListener("hashchange", onHash);
   }, [pauseSim]);
+  useEffect(() => {
+    if (phase === "running") setPausedAway(null);
+  }, [phase]);
   const stale = snapshot !== null && (phase === "load-failed" || phase === "loading");
   const days = elapsedDays(snapshot?.elapsedS);
   const presets = sim.state.presets;
@@ -877,6 +887,11 @@ export function App() {
             bodies={bodies}
             rateStatus={sim.state.rateStatus}
           />
+          {pausedAway !== null && pausedAway === sim.state.recipe.rev && phase === "paused" && (
+            <p className="hint away-note">
+              Paused while you were on another lab. Your run is kept; Play continues it.
+            </p>
+          )}
           {narrow && presetField && <div className="narrow-presets">{presetField}</div>}
         </main>
 
```

Its test (append to `tests/e2e/nav.mjs`, before the 320 px step):

```diff
--- a/tests/e2e/nav.mjs	2026-12-22 09:51:28
+++ b/tests/e2e/nav.mjs
@@ -221,6 +221,29 @@
   );
 
   await step(
+    "TASK-0105 (WALKTHROUGH-0100 L4): back from another lab, a visible note says the run paused",
+    async () => {
+      const { context, page, errors } = await open({ width: 1440, height: 900 });
+      try {
+        const note = page.getByText(/^Paused while you were on another lab\./);
+        await page.locator("#play-button").click();
+        await page.getByRole("button", { name: /^\W*pause$/i }).waitFor();
+        await nav(page).getByRole("link", { name: LABS.stellar.label, exact: true }).click();
+        await arrived(page, "stellar");
+        await nav(page).getByRole("link", { name: LABS.solar.label, exact: true }).click();
+        await arrived(page, "solar");
+        await note.waitFor();
+        assert(await note.isVisible(), "the note is not visible");
+        await page.locator("#play-button").click();
+        await note.waitFor({ state: "detached" });
+        assert(errors.length === 0, errors.join(" | "));
+      } finally {
+        await context.close();
+      }
+    },
+  );
+
+  await step(
     "TASK-0052: 320 px Labs disclosure (Escape returns to summary), N9 budget, axe",
     async () => {
       const { context, page } = await open(
```

**Tests, failing before.** Base build (7104c69 + task files) vs after:
- `nav.mjs` "a click-only Labs link shows no loading fallback": base FAIL "to stellar, the fallback
  showed: Loading the life of a star…"; after PASS (#/stars-life, back to #/, #/galaxies).
- `nav.mjs` "a click-only Labs link whose chunk is slow navigates after at most ~1 s" (StellarPage
  chunk delayed 3 s): base FAIL "the hash changed at once"; after PASS, hash changed at 1012 ms,
  fallback shown once after the hold, focus on h1, announced.
- `undo.mjs` "the Library line drops “Loaded …” after a later edit or an undo of the load; Redo
  re-applies the saved view": base FAIL "after an edit: Loaded “Pair”. Run restarted…"; with the
  Undo.tsx `applyView` line removed (mutation) FAIL "Redo did not select Star 2"; after PASS.
- `undo.mjs` TASK-0098 partial-load step, extended: base FAIL "after undoing the partial load:
  Stopped at step 3 of 3…"; with `markLoad` keeping the view (mutation) FAIL "Redo of a partial
  load applied its view"; after PASS.

**Measured** (perf-experiences.mjs nav, 5 runs interleaved, all six routes; details in
docs/PERFORMANCE.md "Click-only lab switching (TASK-0105)"). Click only, median ms base → after:
relativity 395.6 → 67.2 (back 386.6 → 66.0), stars-life 342.9 → 20.3 (391.4 → 76.3), stars
362.0 → 34.8 (396.3 → 84.2), galaxies 353.0 → 34.4 (385.3 → 68.9), wormhole 368.2 → 49.5
(393.8 → 70.0); every after run faster than every base run. Hover runs unchanged (e.g. relativity
92.6 → 92.7). Load average 3.69 → 4.11 (click), 3.86 → 4.01 (hover), 10 cores, shared.
#/ first-load gzip about +0.25 KB (≈ 295.1 KB, under 300).

**Gate:** `node scripts/check.mjs --require-browser`: 23 passed, 0 failed, 0 skipped (e2e smoke in
Chrome 238.5 s; load average 4.4 → 6.0).

**Open.**
- L4 auto-pause note: apply the App.tsx patch and its nav.mjs test above (orchestrator or TASK-0102).
- Undo of a load does not restore the learner's earlier view; only Redo re-applies the scenario's.
- During a hold (≤ 1 s) the old page shows no "loading" cue; the link and URL are unchanged until
  the hash changes. A click-only switch whose chunk takes > 1 s still shows the fallback ≥ 300 ms.
- Back/Forward to a never-visited lab is not held (it changes the hash before any code runs); it
  still shows the fallback. Holding it would need main.tsx to defer `setHash`, with the old page's
  hashchange listeners already fired.
- TASK-0098 open items on `before` growth and the "Loading “name”" progress text during a redone
  load are unchanged.
