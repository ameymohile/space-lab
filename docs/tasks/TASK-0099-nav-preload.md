# TASK-0099: faster lab switching and smaller shared chunks
Base: 527cff3. Sole writer: Claude "preload". Branch task/0099-nav-preload, worktree .tools/0099-nav-preload.
- Preload a lab's chunk (routes.ts page().preload) when its LabsNav link is hovered, focused or touched, so the first visit avoids React's ≥300 ms Suspense fallback (TASK-0091 open issue). Measure first-visit time solar→each lab and lab→solar before/after (median of 5, interleaved).
- Split the education chunk (30.1 KB gzip) so each page loads only the entries it shows, without changing any education text or the education-unit integrity checks.
- #/ first-load is 302.3 KB vs the 300 KB budget (TASK-0051): get it back under if possible without behaviour change; report.
Files: apps/web/src/ui/LabsNav.tsx, apps/web/src/routes.ts, apps/web/src/education/index.ts (+ module structure only, no text edits), vite.config.ts (chunking), tests/e2e/perf-experiences.mjs, docs/PERFORMANCE.md, this file. Full gate; one commit; no push.
