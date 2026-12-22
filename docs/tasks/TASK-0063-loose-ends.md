# TASK-0063 Loose ends: route table, Center label, graph honesty
Done, awaiting orchestrator review. Owner: Claude "tidy". Branch task/0063-tidy, worktree .tools/0063-tidy, base 76007ca.
**Allowed:** apps/web/src/main.tsx, apps/web/src/routes.ts (new), ui/LabsNav.tsx, apps/web/src/scene/**, tests/e2e/nav.mjs, tests/e2e/overlays.mjs or a new tidy.mjs, this file. Not App.tsx or other ui/ files (TASK-0062).
## Items
1. LabsNav duplicates the ROUTES patterns from main.tsx. Move the route list (pattern, hash, label, title, loading text, lazy page) into a single routes.ts that both import, and keep the test's LABS table in step (or derive it from routes.ts).
2. "Center: Sun" (the view-centre control in scene/) shows "Sun" when the system has no Sun, e.g. Empty space or a black-hole swap. It should name the actual centre body, or "System barycentre" or "Origin", whichever the code really centres on; verify it.
3. Placement and graphs: nothing more is needed here (TASK-0062 handles focus). Skip.
## Acceptance
- [x] e2e for item 2 (Empty space plus a builder star: the label names it; the black-hole experiment: the label says "Sun (black hole)" or what is actually centred). Nav e2e still passes.
- [x] `node scripts/check.mjs --require-browser` passes.
## Outcome
1. apps/web/src/routes.ts holds the one lab table (id, pattern, hash, label, title, loading text, lazy page) plus `LABS` (solar first, nav order), `routeFor` and `labFor`. main.tsx routes with `routeFor`; LabsNav lists `LABS` and re-exports `LabId`. tests/e2e/nav.mjs derives labels, hashes and order from routes.ts (only the h1 patterns stay local, and a lab without one fails the import) and adds a Node step checking hash matching (#/stars-life vs #/stars, sections, #/starsx).
2. Verified what the plate centres on: scene/plate.ts translates by the frame origin from scene/scale.ts `originOf` (heaviest star or black hole with a finite position, else body 0), and by (0, 0, 0) when there are no bodies. The Center button and follow legend already used that body's current name, so a builder star read "Star 1" and the black-hole swap "Sun (black hole)" (the swap renames body 0). The only wrong case was no bodies (Empty space before a star), which fell back to "Sun"; it now reads "Origin". New tests/e2e/tidy.mjs (run from overlays.mjs, since smoke.mjs is outside this task's files) checks the button and legend against the newest worker snapshot for: the solar preset (Sun), Empty space (Origin, then Star 1, no "Sun" anywhere in the View controls) and the black-hole experiment (Sun (black hole), kind blackHole).
3. Skipped, as assigned.
