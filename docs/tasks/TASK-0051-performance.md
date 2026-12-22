# TASK-0051 Performance budget and fixes (renderer and bundle)
Assigned. Owner: Claude "perf". Branch task/0051-perf, worktree .tools/0051-perf, base aed584e.
**Allowed:** apps/web/src/scene/**, apps/web/src/relativity/** (rendering only), apps/web/src/stars/StarMap.tsx, vite.config.ts, docs/PERFORMANCE.md (new), tests/e2e/perf.mjs (new; informational, not a gate unless stable), this file. Not sim/, ui/ or App.tsx (TASK-0047 is editing them).
## Scope
- Measure in headless Chrome (playwright-core, channel chrome): the main bundle (the index chunk is 988 KB raw; report gzip and brotli), time to first snapshot, frame time with 16 bodies, trails and all overlays on, main-thread long tasks over 50 ms during play at the top rate, memory growth over 2 minutes of play (look for leaks: geometries, materials, textures not disposed; listeners), and the same for #/relativity (shader cost at 1440×900 and 4K-ish 2560×1440 DPR 2) and #/stars.
- Fix what you find within the allowed files: dispose leaks, avoid per-frame allocations, cap devicePixelRatio sensibly with a documented choice, render on demand where it is not already done, split chunks only if it measurably helps the first load (e.g. three in its own cacheable chunk).
- Record a budget in docs/PERFORMANCE.md with before and after numbers and the machine (`sysctl -n machdep.cpu.brand_string`, Chrome version).
## Acceptance
- [ ] Before and after numbers recorded; no regressions in gates; `node scripts/check.mjs --require-browser` passes.
