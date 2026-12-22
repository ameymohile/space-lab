# TASK-0091: load the solar-system lab only on its route
Base: 5a44eb8. Sole writer: Claude "split". Branch task/0091-route-splitting, worktree .tools/0091-route-splitting.
TASK-0088 found main.tsx imports App directly, so every experience route downloads the whole solar lab + three (307.5 KB of 305–314 KB gzip first-load). Make App lazy like the other routes (routes.ts SOLAR), keeping: the hidden-sandbox behaviour (App stays mounted once visited, as today — verify what main.tsx does and preserve it), pause-on-route, error boundaries (TASK-0090), titles, focus on h1, N5/N9 layout. Measure first-load JS gzip and ready time per route before/after (median of 5, interleaved) with tests/e2e/perf-experiences.mjs. Also add an assertion (in tests/e2e/smoke.mjs or a small gate) that dist/third-party-licenses.md exists and names react, react-dom, scheduler and three (SECURITY-0087 L3). Files: apps/web/src/main.tsx, apps/web/src/routes.ts, vite.config.ts (chunking only), tests/e2e/* (new/assertions), docs/PERFORMANCE.md, this file. Full gate; one commit; no push.

## Result (Claude "split")
**Change.** `routes.ts`: every lab's page, `App` included (`SOLAR.Page`), comes from one
`page(load)` helper with `Page` and `preload`. `main.tsx` renders `<SOLAR.Page />` in the same
hidden wrapper, `ErrorBoundary part="the solar system lab"` and now a Suspense fallback
("Loading the solar system lab…"), and awaits the first route's `preload()` before the first
render. Why the preload: lazy `App` alone moved #/ Play-enabled from ~130 ms to ~430 ms with every
chunk loaded by 46 ms. React 19 holds a shown Suspense fallback for at least 300 ms
(`FALLBACK_THROTTLE_MS`), and the experience routes were already paying that (base Ready 386–453
ms). A loaded page renders its component directly; a page opened later by navigation uses
`React.lazy` as before; each mounted instance keeps its component type, so the hidden App never
remounts. A failed preload is retried by the render, so the error boundary still shows it.
vite.config.ts unchanged (Rolldown's default split was enough).

**Preserved (code paths unchanged, checked by the e2e suite):** App mounts on first visit to a
non-page hash and then stays mounted hidden (`appSeen`, same wrapper); App's own hashchange pause;
one boundary around App and one keyed per route (TASK-0090, security.mjs injection steps);
`document.title` per route; LabsNav focus-to-h1 on arrival (it runs on mount too, so a first,
lazy-loaded visit to #/ still focuses the h1); layout (only `scene.css` moved into the App chunk,
and no page uses its classes; checked by grepping every selector).

**Measured** (`tests/e2e/perf-experiences.mjs load`, base 5a44eb8 vs after, 5 interleaved runs,
Chrome 159 headless, M4, load avg 2.0 → 3.0). Full table and per-run values: docs/PERFORMANCE.md,
"Route splitting (TASK-0091)".

| Route | First-load JS gzip | Ready ms (median of 5) |
|---|---|---|
| #/ | 300.5 → 302.3 KB | 125.9 → 125.7 |
| #/relativity | 323.1 → 252.6 KB | 452.8 → 130.1 |
| Kerr | 323.1 → 252.6 KB | 444.2 → 136.1 |
| #/stars-life | 313.1 → 112.8 KB | 386.5 → 86.2 |
| #/stars | 314.0 → 213.5 KB | 409.8 → 89.9 |
| #/galaxies | 313.4 → 242.4 KB | 419.2 → 91.1 |
| #/wormhole | 313.0 → 242.0 KB | 419.8 → 97.6 |

**Tests.** smoke.mjs: new step, `dist/third-party-licenses.md` has `## <name> - <ver> (MIT)` for
react, react-dom, scheduler and three, the MIT text, and `vite preview` serves the same bytes
(SECURITY-0087 L3); new step, a cold #/stars-life fetches no `App-*.js` or `three-*.js`, a cold
#/ fetches `App-*.js` and no `*Page-*.js`. perf-experiences.mjs: opt-in `solar` route; the
loading-message regex stops at a line break (the lab's "Starting system" legend made #/ never
ready).

**Open.** #/ is 302.3 KB, 2.3 KB over the TASK-0051 300 KB first-load line (per-file gzip
overhead of the split; ready time unchanged). The first visit to #/ from an experience page now
loads App and shows its fallback for ≥ 300 ms (not measured); a later task could preload on
LabsNav link hover/focus. The education barrel (30.1 KB gzip) loads on #/ and four pages;
splitting it touches education/ (not my files).

**Gate:** `node scripts/check.mjs --require-browser`: 23 passed, 0 failed, 0 skipped (e2e smoke in
Chrome 164.0 s, including the two new steps, nav, security boundary and focus suites).
