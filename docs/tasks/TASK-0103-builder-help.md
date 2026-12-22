# TASK-0103: builder help for binaries and placement (WALKTHROUGH-0100 M2, M3, L8)
Base: 7104c69. Sole writer: Claude "builder". Branch task/0103-builder-help, worktree .tools/0103-builder-help.
- M2: add a "Both stars (circumbinary)" host option centred on the barycentre, with a suggested minimum radius (rule of thumb after Holman & Wiegert 1999, ~3–4× separation, labelled as such, cited). Warn when an S-type orbit exceeds ~1/3 of the binary separation. Announce once (polite live region) when a body becomes unbound from every star. Physics stays in Rust (ADR-0003): if the circumbinary initial velocity needs a new edit type or wasm export, stop and write a contract proposal in the task file instead of changing the ABI; first check whether existing edits (position+velocity add) can express it computed in TS from values the core already reports — orbital-element-to-state conversion that already exists in TS is acceptable only if it already lives there.
- M3: placing a body on top of another must not half-apply: check (or roll back) before addBody; message "Not placed: that point is inside Jupiter 1. Pick a spot further away." Undo log must stay consistent (one step or nothing).
- L8: placement preview at v≈0 says "falls straight in"; when periapsis is inside the host, lead with "Hits <host> in about N days".
Files: apps/web/src/ui/{builderFlow.ts,Builder.tsx}, apps/web/src/scene/Viewport.tsx (placement preview text only; TASK-0102 may edit layout there — keep your diff to the preview text function), tests, this file. Read docs/reviews/WALKTHROUGH-0100.md, docs/contracts/scenario-v2.md and wasm-v1.md edit types. Failing-before tests. Full gate; one commit; no push.

## Outcome (Claude "builder", 2026-12-22)
No ABI, worker message or contract text changed. Files: `ui/builderFlow.ts`, `ui/Builder.tsx`, `scene/Viewport.tsx` (only `orbitText`/`orbitWord`, now one-line delegates, plus their import), `tests/e2e/{state-fixes,conic-unit,builder}.mjs`, this file.

### M3: placement is whole or not at all
- `placeBody` refuses a point inside any existing body **before any edit**, with "Not placed: that point is inside Jupiter 1. Pick a spot further away." The run, the edit log and the undo steps are untouched.
- Root cause, found while testing: every builder rebuild re-centres the system on its barycentre, so the `addBody` moves every existing body by about m/M·Δr (≈1.1e8 m for a Jupiter, more than a Jupiter radius). The point picked in the pre-add snapshot then landed off target relative to the others. `placeBody` now shifts the placed position and velocity by the host's offset across the add, so a placement lands exactly where it was placed relative to the other bodies (Empty space; see open issue 1 for preset 0).
- The new body's radius is known only after the add. If it would touch another body at the placed point, or the engine refuses the state, the added body is removed again (quiet `removeBody`) inside the same `asOneStep`: "Not placed: that point is too close to Jupiter 1. Pick a spot further away. The run restarted at day 0, paused." The log stays consistent: one step (addBody, removeBody) that replays to the same system. Without a reducer-level rollback (useSim.ts is not mine) this rare case still restarts the run at day 0 and leaves an undo step that changes nothing (open issue 2).

### M2: binaries
- Rules of thumb after Holman & Wiegert 1999 (AJ 117, 621), labelled "Rule of thumb" in every message and never a refusal. Their fits give a stable S-type limit of ≈0.2–0.5 separations and a P-type limit of ≈2–4 separations, depending on mass ratio and eccentricity. Used here: warn when an orbit around one star is wider than 1/3 of the current separation to the nearest other star; suggest 4× and warn below 3× for an orbit around both stars.
- "Both stars (circumbinary)" host in the body form, offered when the system has exactly two stars (black holes count). Default radius 4× separation. The label names the centre of mass, the hint gives the rule of thumb and the suggestion, and "Place in view instead…" is disabled with a visible reason.
- **No new edit is needed.** `placeCircumbinary` reuses the canvas placement path (`addBody` on the heavier star, then `setState`). The state is computed from snapshot copies: the barycentre position and velocity of the two stars, the point 90° ahead of the star-to-star line, and the speed from the existing TS `circularVelocity` (scene/conic.ts, already used by canvas placement) with μ = G(M₁+M₂+m), in the binary's sense. The two stars are treated as one point mass (theory, good to order (a_bin/r)²); the run itself is the engine's exact N-body.
- **Wiring needs App.tsx (TASK-0102 owns it).** Builder offers the option only when the new optional prop `onPlaceCircumbinary` is given, so nothing shows until this patch lands (tsc and biome clean; verified in a browser with the patch applied temporarily, then reverted):
```diff
-import { isStar, placeBody, previewMu } from "./ui/builderFlow";
+import { isStar, placeBody, placeCircumbinary, previewMu } from "./ui/builderFlow";
@@ builderProps, after onPlaceBody
+    // TASK-0103 M2: addBody, then setState about the binary's centre of mass, as one undo step.
+    onPlaceCircumbinary: (template, stars, orbitM, massKg) =>
+      void runPlaced(() =>
+        sim.asOneStep(() => placeCircumbinary(sim, { template, stars, massKg }, orbitM)),
+      ),
```
  With it: options "Star 1 (star), Star 2 (star), Both stars (circumbinary)", default 4 au for a 1 au pair, the announcement "Super-Earth 1 placed on a circular orbit 4 au from the centre of mass of Star 1 and Star 2. Run restarted at day 0, paused.", and Undo "place Super-Earth 1" removes it in one step. No console errors.
- Unbound announcement: Builder announces through the existing polite live region "Earth 1 is no longer bound to any star: it is moving faster than escape speed." The criterion is the two-body specific energy, non-negative relative to every star and (with ≥2 stars) relative to the stars' barycentre and combined mass, so a circumbinary planet counts as bound. It fires once per body per run, only after day 0 (a body placed on an escape path was already described by the preview), and re-arms when the run restarts.
- **Finding:** the walkthrough's own case (Earth at 1 au around *Star 2* of a 1 au Sun-like pair) is knocked out of its S-type orbit within about 400 days. That is when the engine's single-host osculating values go NaN ("Unbound" row), but it stays bound to the pair (negative barycentric energy, apoapsis ≈100 au) for at least 6000 days. So "no longer bound to any star" would be false there, and nothing says it. Around *Star 1* the same setup really escapes, in ≈40 days. The S-type warning is the up-front notice for both. A scan of 42 binary S-type setups is in the evidence below.

### L8: preview text
- Speed below 1% of the local circular speed: "Hits Sun in about 65 days: falls straight in (starts at rest relative to Sun)". This is the radial free-fall time to the host's surface, √(r³/2μ)(acos√x + √(x(1−x))), x = R/r. It gives 64.6 days for Earth at 1 au, the textbook value.
- Periapsis inside the host on an inbound path: leads with "Hits Sun in about N days; " and then the conic. The time comes from Kepler's equation (elliptic, hyperbolic, or Barker for a parabola), from the current true anomaly to the inbound anomaly where r = R. Outbound paths and paths that miss keep the old wording. The short announcement says ", hits Sun in about N days" or ", falls straight in". It is still the two-body preview that the panel already labels "Two-body preview (ignores other bodies)".

### Contract proposal (for the orchestrator; nothing implemented)
**wasm-v1 `lab_derived` host for circumbinary bodies.** Today field 0 (Hill-sphere host) names one star, and fields 1–3 are osculating about it. For a circumbinary planet that reads "orbits Star 1, a 6.02 au, period 5,389 days" in "Bodies you added" for a 4 au orbit around the pair; the planet's distance from the pair's centre of mass stays 4 au. Proposal: when a body is outside the Hill-rule host's binary (distance from the host > the separation to the host's nearest star companion and bound to the pair), report host = NaN-or-sentinel "barycentre of i, j" (new field 15/16: the two star indices), with fields 1–3 about the pair's barycentre and combined mass. The UI would then say "orbits Star 1 and Star 2". Until then the BuiltList text for such a body is misleading. The unbound check here already treats the pair correctly.

### Evidence
Failing before (source stashed, tests kept; logs in the scratchpad `0103/before-*.log`):
- state-fixes: 6 failures. "a point inside another body…" got `'Jupiter 2 was added on a circular orbit 0.8 au from Star 1, but the placed velocity was not applied. These starting conditions put two bodies too close together. The run is unchanged.'` (the walkthrough's message). "touching…" and "lands where it was placed…" fail on the frame offset. The 3 M2 tests fail (helpers missing).
- conic-unit: 3 L8 failures.
- builder (browser): "a binary warns…" fails waiting for `.build-warning`.

Passing after: state-fixes 13/13, conic-unit all pass (L8 time checked against an independent RK4 integration within 0.2 %, and against the textbook free-fall time to 1e-9), builder browser 10/10 including S-type warning, `aria-describedby`, and the real-engine announcement "Earth 1 is no longer bound to any star" at 20 days/s. S-type scan (real lab.wasm, Earth, 1 au Sun-like primary, companion kinds 0–2, host 0/1, 0.5–1.2 au, 3000 days): 22 escape, 9 merge, 11 stay bound.

### Open issues
1. Preset 0 ("Idealized solar system") stores non-barycentric initial states, so `set_state` lands offset by the current barycentre shift (probe: ≈1.1e9 m for a Jupiter placement). That is a Rust/adapter matter (`rebuild` makes stored states barycentric only for Empty space); placement there is still off target.
2. The rare post-add rollback restarts the run at day 0 and leaves a no-op undo step. A reducer-level "discard the last step" in useSim would make it "nothing".
3. The canvas placement preview does not yet show the S-type warning (the form does); the Viewport is limited to preview text in this task.
4. App.tsx wiring for the circumbinary host (patch above).
5. BuiltList osculating values for circumbinary bodies (contract proposal above).

### Gate
`node scripts/check.mjs --require-browser`: 22 passed, 1 failed. The one failure was biome formatting of `tests/e2e/builder.mjs` (line wrapping only). After `biome format`, `check.mjs --only=biome` passes; the 10 biome warnings are pre-existing in files this task does not touch. Every other step passed, including cargo test, tsc, STATE-M1c regressions (13/13), placement conics, vite build and e2e smoke (Chrome, 218.9 s, with the new builder step). No push.
