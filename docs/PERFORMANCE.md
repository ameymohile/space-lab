# Performance budget (TASK-0051)

Measured numbers only. They come from `tests/e2e/perf.mjs`, which is informational and not a
gate. It drives the production build (`dist/`) in installed Chrome through `vite preview`.
Base is aed584e. After is the TASK-0051 commit.

**Machine:** Apple M4 (`sysctl -n machdep.cpu.brand_string`), Chrome 159.0.8154.113 headless
(playwright-core 1.66.1, channel `chrome`), WebGL `ANGLE (Apple, ANGLE Metal Renderer: Apple M4)`,
Node 24.21.0. Every server is localhost, so network time is close to zero and the load numbers
mostly measure parse, compile and start-up.

**Variance:** main-thread time per second of play changed by 2x between identical runs on
this machine (base runs: 98.7, 101.9, 195.6, 214.2 and 197 ms/s). All metrics moved together, so
the cause is probably CPU scheduling or clock state, not the app. That is why the probe is not a
gate, and why main-thread figures below are given as ranges over runs.

## Budget

| Metric | Budget | Base | After |
|---|---|---|---|
| First-load JS, gzip (app + three chunks) | ≤ 300 KB | 281.6 KB (one chunk) | 281.8 KB (149.8 + 132.1) |
| First snapshot (Play enabled), median of 20 loads | ≤ 250 ms | 129.1 ms | 124.8 ms |
| Play, 16 bodies, trails + all overlays, 60 d/s: long tasks > 50 ms | 0 | 0 | 0 |
| Same: rAF interval p95 / frames > 33 ms | ≤ 17 ms / 0 | 16.8 ms / 0 | 16.8 ms / 0 |
| Plate draw including GPU, 2560×1440 at DPR 2, p95 | ≤ 10 ms | 13.0, 13.3 ms | 8.4, 7.7 ms |
| Heap growth over 2 min of play, after the first 30 s | ≤ 1 MB | 0.0 MB | 0.0 MB |
| WebGL objects and DOM nodes over 2 min of play | constant | constant | constant |
| Live WebGL contexts after 8 route rounds | 1 (the plate) | 25 | 1 |
| Relativity shader per draw, 1688×1266 buffer (lensing / near light, range over runs) | ≤ 1 ms | 0.08–0.13 / 0.10–0.21 ms | 0.09–0.14 / 0.17–0.23 ms |

## What was changed

1. **Plate pixel budget** (`scene/plate.ts`, `PIXEL_BUDGET = 2^22` device px). The plate's
   pixel ratio is now `min(devicePixelRatio, 2, 4096 / longest side, sqrt(2^22 / CSS area))`.
   The last term is new. A full-screen plate at 2560×1440 and DPR 2 used to draw 4096×2242
   (9.18 Mpx, ×4 MSAA). It now draws 2767×1515 (4.19 Mpx, ratio ≈ 1.35). A 1440×900 window gives
   a plate of 1088×520 CSS px, which stays at the device ratio (budget ratio 2.7), so typical
   windows are unchanged. The choice: lines and labels on a plate this large stay sharp at
   about 1.35×, and the GPU fill and MSAA resolve cost drop by half. Relativity (`min(DPR, 2)`)
   and the star map (`min(DPR, 2)`) keep their caps because the relativity shaders cost at most
   0.23 ms per draw at 1688×1266.
2. **WebGL contexts released on route change** (`relativity/lensRenderer.ts`,
   `relativity/speedRenderer.ts`, `stars/StarMap.tsx`, `scene/plate.ts`). `dispose()` now calls
   `renderer.forceContextLoss()` when the canvas has left the document. Before the change, 8
   rounds of `#/relativity → #/stars → #/` left 25 contexts created and 0 released. After it,
   24 of the 25 are released and only the plate's remains, because App stays mounted. A
   StrictMode remount keeps the canvas in the document, so its context is kept as before.
3. **three in its own chunk** (`vite.config.ts`, rolldown `codeSplitting` group). This was
   kept because the first load improved slightly and consistently: in 20 loads each, the median
   first snapshot went from 129.1 to 124.8 ms, FCP from 88 to 80 ms and the load event from
   44.9 to 38.0 ms. Two earlier sets of 5 loads each gave 124.0 / 120.1 ms for one chunk and
   115.4 / 108.1 ms for two. JS + wasm transfer went from 289,190 to 289,702 bytes. Releases
   that change only app code can now leave the 540 KB three chunk cached.

## Measurements

### Bundle (raw / gzip -9 / brotli q11, bytes)

| Chunk | Base | After |
|---|---|---|
| index (app + React) | 1,010,183 / 281,609 / 235,748 | 468,929 / 149,770 / 128,562 |
| three | (in index) | 540,624 / 132,076 / 108,712 |
| RelativityPage (lazy) | 38,558 / 13,291 / 11,841 | 38,658 / 13,335 / 11,870 |
| StarsPage (lazy) | 21,833 / 8,144 / 7,300 | 21,892 / 8,184 / 7,331 |
| index.css | 26,863 / 5,894 / 5,264 | same |
| workers | 18,422 + 3,906 raw | same |
| lab.wasm | 163,988 raw | same |

### Main route: 16 bodies, trails, reference circles, habitable zone, Roche, Lagrange, 60 d/s

This setup loads the Solar System, adds circular-orbit bodies up to the 16-body cap
(`MAX_BODIES`), turns every overlay on and plays at the top rate (60 d/s). Window: 10 s after 2 s
of warm-up.

| | 1440×900 DPR 1 (plate 1088×520) | 2560×1440 DPR 2 |
|---|---|---|
| Plate drawing buffer | 1088×520 base and after | 4096×2242 → 2767×1515 |
| Draws per second | 30.3 (the snapshot rate) | 30.3 |
| rAF fps / p95 / max | 60 / 16.8 / 16.8 ms | 60 / 16.8 / 16.8 ms |
| Long tasks > 50 ms | 0 | 0 |
| Main thread, ms per s (runs) | base 98.7–214.2, after 86.3–211.5 | base 108.4–199.5, after 103.5–198.2 |
| Plate draw incl. GPU p50 / p95 (2 runs each) | base 3.6–3.8 / 4.6–4.8, after 3.7–3.8 / 4.8 ms | base 8.7–8.8 / 13.0–13.3, after 6.5–6.6 / 7.7–8.4 ms |

"Plate draw incl. GPU" runs from the colour clear that starts a plate frame to the label
overlay's `clearRect` right after `renderer.render`. At that point a 1-pixel `readPixels` waits
for the GPU. The figure includes a fixed synchronous-readback cost, so compare differences, not
absolute values. At the 1440×900 size there is no main-thread difference; the variance note
above explains the spread. In a CPU profile (8 s of play, unminified build), React reconciliation
and commit for the panels (`updateProperties`, `commitHostUpdate`; ui/ and App.tsx) cost more
than the plate. Inside `plate.draw`, the largest self-time line is the `canvas.clientWidth` read,
which forces layout after React's DOM commit. `arc()` (16 × 257 points) took 15 ms in 8 s and
`Ribbon.update` 13 ms. GC took 12–15 ms in 8 s.

### Memory: 2 min of play at 60 d/s, 16 bodies, everything on (GC forced before each sample)

| | Base | After |
|---|---|---|
| JS heap at start → 30 s → 60 s → 90 s → 120 s | 8.4 → 9.3 → 9.2 → 9.3 → 9.3 MB | 8.7 → 9.3 → 9.2 → 9.3 → 9.3 MB |
| DOM nodes start / end | 1669 / 1669 | 1671 / 1671 |
| JS listeners start / end | 460 / 365 | 365 / 365 |
| Live GL objects (create − delete): buffers, textures, VAOs, programs | 203, 5, 51, 10 at start and end | same |

No leak was found in play. Geometries, materials and textures stay balanced, and the trail
buffers are preallocated (`trails.ts`).

### #/relativity (rendered on demand, no animation loop)

| | 1440×900 DPR 1 | 2560×1440 DPR 2 |
|---|---|---|
| Canvas buffer | 844×633 | 1688×1266 (DPR cap 2) |
| Lensing shader per draw, range over 3–4 runs (base / after) | 0.05–0.09 / 0.05–0.07 ms | 0.08–0.13 / 0.09–0.14 ms |
| Near-light-speed shader per draw (base / after) | 0.05–0.11 / 0.07–0.08 ms | 0.10–0.21 / 0.17–0.23 ms |
| Main-thread task per slider key (base / after) | 0.9 / 0.6 ms | 0.8 / 0.7 ms |

Shader cost comes from re-issuing the bound full-screen draw 20 times, synced with `readPixels`,
minus a zero-draw sync. The shader code did not change, and alternating base/after runs overlap,
so the differences are noise.

### #/stars (rendered on demand)

| | Base | After |
|---|---|---|
| First WebGL frame after navigation | 427.6 ms (1 run) | 380.4, 400.2 ms (2 runs) |
| Main-thread task per arrow key / per drag move | 0.4 / 1.2 ms | 0.6 / 0.8 ms |
| Draws for 60 drag moves | 59 | 59 |

The catalogue fetch (`nearby-stars.json`) starts about 387 ms after navigation, about 311 ms
after the StarsPage chunk has arrived (76 ms). A hypothesis, not verified: React's Suspense
reveal throttle (about 300 ms) delays mounting StarsPage, and the fetch starts in its effect.
Both main.tsx and StarsPage.tsx are outside TASK-0051.

## Reproduce

```
npm run build
node tests/e2e/perf.mjs                 # all sections at 1440×900 (about 4 min with 2 min of memory)
node tests/e2e/perf.mjs play --big      # play at 2560×1440, deviceScaleFactor 2
node tests/e2e/perf.mjs load --loads=20
```

## Panel render cost (TASK-0062)

Same machine, Chrome and setup as above (main route, 16 bodies, every overlay, 60 d/s, 1440×900
at DPR 1, 10 s window). Base is 76007ca; after is the TASK-0062 commit. `perf.mjs` itself needed
one fix: TASK-0047 renamed the rate label "60 d/s" to "60 days/s", so the probe could no longer
start play.

**Method.** Both builds were kept side by side and run alternately (base, after, base, ...), so
slow phases of the machine hit both. Two sets: 6 + 6 runs while other work ran on the machine,
then 5 + 5 runs with nothing else running. The second set is the one reported; the first agrees.

| Main thread during play, ms per s (median of 5; runs) | Base | After |
|---|---|---|
| Task (all main-thread work) | **146.3** (161.5, 124.6, 184.3, 120.2, 146.3) | **88.7** (78.8, 110.5, 88.7, 83.8, 123.2) |
| Script | 90.9 | 47.8 |
| Layout | 16.0 | 10.5 |
| Long tasks > 50 ms / rAF p95 / draws per s | 0 / 16.7 ms / 30.3 | 0 / 16.7 ms / 30.3 |

The first, busier set: task median 134.1 → 82.3 ms/s, script 83.5 → 44.1. In each of the 5
alternating rounds, the after run was lower than the base run beside it. The reduction, about 40%
of main-thread time, is larger than the variance between neighbouring runs. Frame pacing was
already at 60 fps and stays there.

**What the profile showed.** A CDP CPU profile of 8 s of play on an unminified build, plus a
MutationObserver that counts DOM changes by inspector section. Base had about 42,500 DOM mutation
records in 8 s (about 175 per snapshot), and most of them changed nothing on screen. React 19
re-applies the `name` and `type` attributes of every `<input>` it re-renders (`updateInput`),
whether or not they changed. Every snapshot re-rendered about 45 inputs: the 16 body radios, 11
rate radios, 12 experiment prediction radios, the Body size and reference circle controls, the
Sound and Library inputs and the Nova form. Each re-render cost three attribute writes, and the
resulting style invalidation is then paid in the plate's `clientWidth` read (forced layout). In
the profile, `updateProperties` (61 ms in 8 s) was the largest React cost, and component render
time was led by Compare (9.3 ms, closed), Learn (6.7 ms) and Transport.

**What changed** (`App.tsx`, `ui/`):
- The snapshot goes into a context (`ui/snapshotContext.ts`). Only leaves that show live values
  read it: the experiment observations (`Observations`) and the sonifier feed (`SoundFeed`, which
  renders nothing). The panels around them are memoised.
- Memoised, with stable props: Experiments and each card (a stable `getSim()` getter replaces the
  per-render `sim` object, and a gate without the day count), Sound, Learn (compared on the fields
  that choose its entry), Tour, LabsNav (wrapped in App), the rate radios (`RateOptions`), the
  body picker (`BodyPicker` takes names; the list keeps its identity while names are unchanged),
  Body size and reference circles, the starting-system buttons, the section index, `Tag` and
  `Sci`.
- Compare builds its table only while open. The sort order lives in the parent, so it survives
  closing and reopening.
- Library and the Nova form keep re-rendering, since they show values that change, but their
  inputs are `StableInput` (a memoised `<input>`) with stable handlers.
- In App, `gate` is memoised, `select` reads the bodies through a ref, `[]` for no bodies is one
  constant, and the confirm dialogs read the day count only while open.

After the change, 8 s of play has about 6,100 mutation records. Almost all of them are readout
text, and 2,200 come from the view's own overlay checkboxes (`scene/Viewport`, outside this task,
noted for TASK-0063). `tests/e2e/ui-perf.mjs` now fails if 2 s of play re-renders any inspector,
mode bar or rate input. Base had 7,442 such attribute writes in 2 s with the default system.

Still re-rendered with every snapshot, because they show live values: Transport (clock, rate
achieved), Readout, DerivedFacts, Diagnostics, Graphs (it samples 4 times a second), Builder's
"Bodies you added" list, and the mass editor's loss text. The Build forms, mass editor and star
age inputs re-render while open during a run. They are closed by default, and the run must be
paused to use them.

**Page scroll at wide widths.** This was a bug, not a design choice. The inspector is a scroll
container but was not positioned, so its `.sr-only` text (`position: absolute`) was laid out
against the page, below the inspector's scrolled content. That alone gave the document a
scrollHeight of 4687–4813 px at 1440×900. `.inspector { position: relative }` fixes it: 900 px at
1440×900. At wide widths the page now scrolls only when the stage cannot fit (the plate keeps
its 320 px minimum, for example 1277 px at 1024×768), which is intended. Below 900 px the panels
stack in one scroll flow, as before.

Reproduce: `node tests/e2e/perf.mjs play` against each build (five times each, alternating).

**View overlay checkboxes (TASK-0066).** The three overlay checkboxes in `scene/Viewport` were the
last inputs re-rendered by every snapshot. They are now `OverlayChecks`, memoised on their three
flags with one stable handler (a ref to the newest `toggle`). Attribute writes on inputs during
2 s of play at 60 days/s, default system, 1440×900, 3 runs each: before 540, 549, 540 (all of
them on these checkboxes: 360 `name` + 180 `type` in the ui-perf run); after 0, 0, 0. ui-perf's
"no input re-renders during play" assertion now counts the view's inputs too and fails on the
old Viewport.
