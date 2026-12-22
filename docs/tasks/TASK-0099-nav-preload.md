# TASK-0099: faster lab switching and smaller shared chunks
Base: 527cff3. Sole writer: Claude "preload". Branch task/0099-nav-preload, worktree .tools/0099-nav-preload.
- Preload a lab's chunk (routes.ts page().preload) when its LabsNav link is hovered, focused or touched, so the first visit avoids React's ≥300 ms Suspense fallback (TASK-0091 open issue). Measure first-visit time solar→each lab and lab→solar before/after (median of 5, interleaved).
- Split the education chunk (30.1 KB gzip) so each page loads only the entries it shows, without changing any education text or the education-unit integrity checks.
- #/ first-load is 302.3 KB vs the 300 KB budget (TASK-0051): get it back under if possible without behaviour change; report.
Files: apps/web/src/ui/LabsNav.tsx, apps/web/src/routes.ts, apps/web/src/education/index.ts (+ module structure only, no text edits), vite.config.ts (chunking), tests/e2e/perf-experiences.mjs, docs/PERFORMANCE.md, this file. Full gate; one commit; no push.

## Result (Claude "preload")
**Change.** `routes.ts`: `Lab` carries `preload`. `LabsNav.tsx`: each link calls its lab's
`preload()` on `pointerenter`, `focus` and `touchstart` (errors swallowed; the click's render
retries and the error boundary shows a failure, as before). Education: the app no longer imports
the barrel. The solar system lab uses `education/lab.ts` (its 45 entries plus the body, template
and star-kind lookups, moved verbatim from index.ts); each experience page a one-line lookup over
its own entries (`relativityEntries.ts`, `stellarEntries.ts`, `galaxyEntries.ts`,
`wormholeEntries.ts`); FieldHelp `fieldHelp.ts`. The "stellar-ageing" entry (lab and Life of a
star) moved verbatim to `stellarAgeing.ts`, still first in `stars`. `index.ts` is the whole
catalog for tests, with the same exports. vite.config.ts unchanged.

**Files outside the task's list (import lines only, one line each):** `ui/{Learn,Builder,Graphs,
Experiments,FieldHelp}.tsx`, `relativity/{Clocks,Tides,NearLight,Lensing,Kerr}.tsx`,
`stellar/StellarPage.tsx`, `galaxy/GalaxyPage.tsx`, `wormhole/WormholePage.tsx`; a page can only
load fewer entries if it imports fewer. `tests/e2e/education-unit.mjs`: the UI-ids test now
checks each id (getEntry calls, Learn TOPICS, and Experiments `entryId`, which was not scanned
before) in the module the file imports (mutation-checked: pointing StellarPage at
`galaxyEntries` fails it).

**No text changes:** JSON of `entries`, `fieldHelp`, `builderTopicIds` and every template,
star-kind and body lookup from base and new `index.ts` compared with `cmp`: identical (105,955
bytes).

**Measured** (perf-experiences.mjs, base b7c8535 = 527cff3 + task files vs after, interleaved,
Chrome 159 headless, M4, load average 3.6 → 6.6 on 10 cores, shared). Details and per-run values:
docs/PERFORMANCE.md, "Lab switching and the education split (TASK-0099)".

| First visit via LabsNav (hover 150 ms, then click), median of 5 | to the lab | back to #/ |
|---|---|---|
| #/relativity | 392.6 → 103.0 ms | 395.3 → 83.5 ms |
| #/stars-life | 336.7 → 48.3 ms | 381.5 → 98.9 ms |
| #/stars | 337.3 → 52.6 ms | 387.4 → 79.5 ms |
| #/galaxies | 345.5 → 58.2 ms | 364.9 → 84.7 ms |
| #/wormhole | 359.0 → 73.9 ms | 384.9 → 96.1 ms |

| Route | First-load JS gzip | Ready ms (median of 5) |
|---|---|---|
| #/ | **303.4 → 294.8 KB** (under 300) | 143.5 → 143.8 |
| #/relativity, Kerr | 254.2 → 228.2 KB | 129.1 → 152.2, 150.6 → 151.3 (7 more runs: 239.3 → 235.3) |
| #/stars-life | 113.1 → 88.0 KB | 77.4 → 81.7 |
| #/stars | 213.7 → 213.8 KB | 89.5 → 94.7 |
| #/galaxies | 242.7 → 217.1 KB | 93.8 → 101.7 |
| #/wormhole | 242.3 → 214.6 KB | 102.4 → 107.4 |

Ready differences are within the machine's noise (overlapping ranges; a second set of 7 runs
gave −4 to +9 ms).

**Open.** A click with no hover, focus or touch before it (`element.click()` from a script, some
assistive-technology activation paths) still waits for the chunk behind the ≥ 300 ms fallback
(click-only medians unchanged, 344–405 ms). Fixing that would mean holding the hash change in
LabsNav until the chunk arrives (bounded), or a different Suspense structure in main.tsx; not
done. `sources` (2.8 KB) is shared whole by #/ and the pages; splitting it per page would save
about 2 KB a page.

**Gate:** `node scripts/check.mjs --require-browser`: 23 passed, 0 failed, 0 skipped (e2e smoke in
Chrome 171.2 s; load average 4.7 → 2.6).
