# SECURITY-0087: untrusted input and persistence review

Reviewer: Claude "secrev" (TASK-0087, review only, no product code changed). Base 56a237a
(branch review/0087-import-security at 74532f1, which adds only task files).

Threat model: a local-first app with no server. The attacker supplies a scenario file the
learner imports, rows in the `space-lab` IndexedDB, or a tampered data file under `dist/`.
Shipped dependencies were also checked. Result: **0 High, 0 Medium, 5 Low**. The scenario
codec and the engine held against every crafted input I tried. All five findings are about
display spoofing, robustness, hardening or licence compliance. None gives script execution
or corrupts scientific state.

## Method

- Codec: Node 24.21 with `tests/e2e/ts-hooks.mjs`, calling `parseScenarioJson` and
  `parseScenario` from `apps/web/src/persistence/scenario.ts` directly.
- Engine: the `boot()` harness from `tests/e2e/state-fixes.mjs`, copied unchanged. It runs
  the real `apps/web/public/lab.wasm`, `sim/worker.ts` `createRuntime`, the `useSim`
  reducer and `ui/replay.ts`. Each crafted recipe was parsed, replayed, then run for 60
  ticks.
- Browser: Chrome via playwright-core against a production build of this worktree
  (`../../node_modules/.bin/vite build --outDir <scratch>/dist`, so the shared root `dist/`
  was left alone). It was served by `vite preview` as in `tests/e2e/smoke.mjs`. Files went
  in through the Library's file input. IndexedDB rows were written with `page.evaluate`.
  A `securitypolicyviolation` listener stayed on throughout.
- Dependencies: `npm audit --omit=dev` and `npm audit` (both 0 vulnerabilities), the
  lockfile (91 entries, all with `integrity`, all from registry.npmjs.org) and the licence
  fields of shipped packages.

Probe scripts are in the reviewer's scratchpad, not the repo. Each finding gives enough
detail to reproduce it.

## Findings

### L1 (Low): bidi controls, invisible and format characters are accepted in scenario names, which spoofs Library entries and app sentences

`readName` (`scenario.ts:421`) rejects only `\p{Cc}` and `\p{Cs}`, and checks
nonblankness with `trim()`. These all pass: U+202E RIGHT-TO-LEFT OVERRIDE and the other
embedding, override and isolate controls (U+202A–202E, U+2066–2069), U+200B ZERO WIDTH
SPACE, U+3164 HANGUL FILLER, U+2028 LINE SEPARATOR, tag characters, and 79 combining marks
on one base letter. The names render as React text, so this is not XSS. It still spoofs
what the learner sees:

- A file named `"Homework \u202Etxt.exe"` shows in the saved list as **"Homework exe.txt"**.
- The override is never closed, so it runs on past the name into the app's own sentence.
  The Library status `Imported “…” into your library.` displays as
  **`Imported “Homework .yrarbil ruoy otni ”exe.txt`**. Every message that interpolates
  `scenario.name` is affected the same way: load, export, delete confirm, rename, the
  autosave banner and the aria-labels.
- A name of `"\u200B"` gives a Library entry with a blank heading and the status
  `Imported “” into your library.`
- Error messages quote untrusted text through `quote()` (JSON.stringify), which does not
  escape bidi controls. For example, `Edit 1 names "\u202Eevil", which is not in the
  system then.` reverses the rest of the sentence.

Reproduction: import
`{"schema":"space-lab/scenario","version":2,"name":"Homework \u202Etxt.exe","createdAt":"2026-12-22T00:00:00.000Z","appVersion":"0.1.0","preset":0,"edits":[]}`
and look at the Library list and status line. (The export file name is safe: `fileName()`
keeps only letters, digits, `_` and `-`.)

Fix (needs a scenario-v1 contract amendment, because v1 fixed the name rule):
1. In `readName`, also reject `[\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]` and
   `\p{Zl}\p{Zp}`. Require at least one visible character
   (`/[\p{L}\p{N}\p{P}\p{S}]/u`), and consider capping combining marks per base character.
   Apply the same rule to `quote()` output, for example by escaping `\p{Cf}` as `\u{…}`.
2. Defence in depth: wrap interpolated names in `<bdi>` (or a span with
   `unicode-bidi: isolate`). Then an override can never leak into the surrounding
   sentence, even for names typed in the app.
3. Old rows that break the new rule would show as "unreadable". Either accept them with the
   controls stripped, or keep the v1 rule on read and apply the stricter one on write.

### L2 (Low): no error boundary, so one render exception blanks the whole app, the hidden sandbox included; reachable from a tampered `nearby-stars.json`

`catalogProblems` (`stars/catalog.ts:194`) checks that `aliases` is an array but not that
its entries are strings. `parseCatalog` then returns the input object as it is. A row with
`"aliases":[{"toString":null}]` passes validation. When the learner selects that star,
`row.aliases.join(", ")` (`StarsPage.tsx:301`) throws
`TypeError: Cannot convert object to primitive value` during render. The app has no
React error boundary, so React unmounts the whole root: `#root` ends with 0 children and
the page goes blank. That includes the solar-system `App`, which `main.tsx` keeps mounted
but hidden so that an unsaved run survives other pages. Its in-memory run is lost. Autosave
limits the loss to edits after the last autosave.

Reproduction (Chrome, production build): route `**/data/nearby-stars.json` to the shipped
file with `rows[0].aliases = [{ toString: null }]`, open `#/stars`, then click the first
table row. Result: `pageerror` "Cannot convert object to primitive value" and an empty body.

The precondition is a modified first-party file in `dist/`, so the severity is Low. The
missing boundary is the more general weakness. Any future render-time throw, from any page,
destroys unsaved sandbox state the same way.

Fix: check `aliases.every((a) => typeof a === "string" && a.trim())` and return a detached
copy built from the checked fields, as the scenario codec does. Add an error boundary
around each routed page and around `App` that shows the error visibly (per AGENTS.md "fail
visibly") without unmounting siblings.

### L3 (Low): shipped bundles drop the MIT notices of React, ReactDOM, scheduler and three, and no third-party notice is shipped

All four runtime dependencies are MIT (react 19.3.1, react-dom 19.3.1, scheduler 0.28.0,
three 0.188.0). Their sources carry `@license` headers
(`three/build/three.core.js`: "Copyright 2010-2026 Three.js Authors";
`react-dom-client.production.js`: "Copyright (c) Meta Platforms, Inc."). The built
`dist/assets/*.js` contains no `@license` banner and no "Copyright" string, and neither
the repository nor `dist/` has a LICENSE, NOTICE or third-party file. MIT requires the
copyright and permission notice in "all copies or substantial portions". This does not
matter while the app is never distributed, but a learner copying `dist/` or any later
release would breach it.

Reproduction: `grep -c "@license\|Copyright" dist/assets/*.js` gives 0 hits after
`vite build`.

Fix: set `build.license: { fileName: "THIRD_PARTY_LICENSES.md" }` in `vite.config.ts`.
Vite 8.4 supports this option (`index.d.ts`: "emit a `.vite/license.md` file that includes
all bundled dependencies' licenses"). Alternatively, keep legal comments in the minifier
output. Add a check that the file exists to `scripts/check.mjs`.

### L4 (Low): the IndexedDB trust boundary is the localhost origin, shared with other local projects; odd keys hide rows, and rows have no size bound

The codec handles crafted rows well (see "Sound"). Three weaker points remain around it:

1. **Shared origin.** `vite.config.ts` uses Vite's default ports (5173 dev, 4173 preview)
   on 127.0.0.1. Every other Vite project the learner runs on those ports is the same
   origin, so it can read, overwrite or delete the learner's saved scenarios and autosave
   in the `space-lab` database, and the `localStorage` tour flag. A malicious dependency
   in an unrelated project's dev server could do this, and so could an innocent project
   that happens to use a database named `space-lab`.
2. **Hidden, undeletable rows.** `list()` silently skips rows whose key is not a positive
   safe integer. I wrote `{id:"hidden-string-key"}`, `{id:1.5}` and `{id:[1]}` rows with
   valid scenarios. None appeared, either as saved or as unreadable, and `delete()` refuses
   those keys. They only take up storage. The UI cannot remove them, and nothing tells the
   user they exist.
3. **No size bound on read.** `list()` uses `getAll()` and deserializes every row in full
   before validating. A row with a 60-million-character name plus a row with a
   2,000,000-entry `edits` array loaded in 1.1 s and left about 219 MB of JS heap. Both
   were then correctly shown as "Unreadable save" with Delete. A larger planted row could
   crash the tab on every Library mount until site data is cleared. Planting it, however,
   already requires same-origin code.

Reproduction: on the app's origin, open `space-lab` v1 and `put` the rows above into
`scenarios`, then reload. The saved list shows only the valid integer-keyed row and the
unreadable ones.

Fix: (1) Give Space Lab a distinctive fixed port with `strictPort: true` for dev and
preview, and say in the README that browser storage is per origin. (2) In `list()`, report
rows with non-manual keys other than `"autosave"` as unreadable, carrying their raw key.
Accept that key in a dedicated `deleteRaw` call, or clear such rows on open. (3) Optional:
iterate with a cursor and stop after N rows, and document the cost.

### L5 (Low): CSP gaps. The policy is a meta tag only, it lacks `base-uri`/`form-action`, and workers run with no policy

`apps/web/index.html` sets `default-src 'self'; script-src 'self' 'wasm-unsafe-eval';
worker-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:;
connect-src 'self'`. That policy is good: no inline script and no eval, and no CSP
violations fired during any probe. The gaps:

- `base-uri` and `form-action` do not fall back to `default-src`. With no `base-uri`, an
  injected `<base>` could re-point relative URLs. With no `form-action`, an injected
  `<form>` could post off-origin. Neither has a sink today, since the codebase has no
  `innerHTML` or similar.
- A meta CSP does not cover dedicated workers. A worker loaded over http(s) takes its
  policy from its own response headers, and `vite preview` sends none. Fetching `/`, a
  `worker-*.js`, `lab.wasm` and `data/nearby-stars.json` returned only `content-type`. The
  five workers therefore run unrestricted (eval, any fetch). They have no injection sink
  today, so this is readiness work, not an exploit.
- `frame-ancestors` cannot be set in a meta tag, so a hosted build could be framed. Space
  Lab has no sensitive actions, so the impact is nil.
- `style-src 'unsafe-inline'` is needed for React `style` props. It is acceptable here.

Fix: add `base-uri 'none'; form-action 'none'; object-src 'none'` to the meta policy. If
the app is ever hosted, send the same policy as an HTTP header (which then covers the
workers), plus `frame-ancestors 'none'` and `X-Content-Type-Options: nosniff`.

## Checked and found sound

Scenario codec (`persistence/scenario.ts`):
- **Prototype pollution:** `__proto__` at the top level (a real own key from
  `JSON.parse`), `__proto__` inside an edit, and `constructor` in `view` are all rejected
  as unsupported fields. `({}).polluted` stays `undefined`. Output uses null-prototype
  records and fixed keys.
- **Accessors:** an enumerable getter on `name` is rejected without being called
  ("unsupported field").
- **Nesting:** a 30,000-deep array at the top level and a 20,000-deep array in
  `view.selected` give clean messages. The codec has no recursion. `JSON.parse` handles
  depth within 64 KiB.
- **Size:** 65,537 ASCII bytes, and 22,000 × "€" (66 KB of UTF-8 but fewer UTF-16 units),
  are both rejected before `JSON.parse`. `importScenario` checks `size` and then the real
  byte length, and decodes with strict UTF-8.
- **64-edit cap:** 65 edits are rejected before any entry is read. The array length is
  checked before `Reflect.ownKeys`, and holes and extra keys are rejected. Undo can exceed
  64 in memory by design, but Save, Export and autosave go through the same cap
  (`recipeFromHistory` and `requireScenario`).
- **Numbers:** `1e999` (Infinity), `-0` and negatives are rejected, and `NaN` is not JSON.
  Denormals (`5e-324`) and values near `Number.MAX_VALUE` pass the parser, as the contract
  says, and are left to the adapter. `version: 1.0` decodes as 1, `"2"` is rejected, and 3
  gives the "newer version" message.
- **Parse cost:** the worst case I built (16 addStar edits with ±MAX_VALUE vectors) parses
  100 times in 4 ms. `builderName` is bounded by `MAX_BODIES`.

Engine and replay (real `lab.wasm`): each of the following was refused at its step with a
readable message and left the run usable. No worker `fatal` occurred and no snapshot held
a non-finite value:
- setMass 5e-324, 1.7e308 and 1e60 on the Sun.
- addPlanet orbit 1e308 and 5e-324.
- A second star at velocity MAX, 1 m away, or 5e-324 m away ("too close together").
- Stars at ±MAX, or at MAX and MAX/2.
- A companion at separation 1e308.
- addBody with mass 1e308, around a star at 1e300, or around a black hole at 1e5 m.
- setState to ±MAX.
- setStarAge 1e308 ("Older than this star's main-sequence lifetime (914 Gyr)").

Accepted edge cases behave well. A lone star at [MAX, MAX, MAX] with velocity MAX loads in
the browser, centres the camera on Star 1, shows no "NaN" or "Infinity" text and throws no
page errors. A 64-edit recipe replays in Chrome in 189 ms. Sixteen tightly packed bodies
and a relativistic star pair ran 60 ticks in 22 ms within the 25 ms tick budget.

Persistence (`persistence/store.ts`): rows are validated on every read and write. A row
with a `Date` in `createdAt` is "unreadable", not accepted. Unreadable rows are listed with
the reason and can be deleted. An autosave is only *offered*, behind "Restore last
session". Startup never replays it. A crafted autosave goes through the same validation.

XSS sinks: the app source has no `innerHTML`, `outerHTML`, `dangerouslySetInnerHTML`,
`insertAdjacentHTML`, `document.write`, `eval`, `new Function` or `srcdoc`. Every
`setAttribute` call uses a constant name with a constant or internal value (Tour, LabsNav,
Three geometry). External links are constant citation URLs with
`rel="noopener noreferrer"`. Graphs SVG text is JSX text. Scenario names reach the DOM only
as React text and aria-label values.

Hash routing: `routeFor` tests fixed regexes, and section ids select `getElementById`
targets with a fixed prefix. No `querySelector` takes hash input.

CSV export (`ui/graphData.ts` `toCsv`): every numeric cell is `String(finite)` or empty.
The event column holds only "Step size changed to …" and "`<body>` merged", and body names
are engine-generated (catalog names, template names, "Star n", "Nova",
"… (black hole)"). None starts with `=`, `+`, `-` or `@`, so formula injection is not
reachable. If body names ever become user-editable, `csvText` should also quote `\r` and
prefix a `'` to cells starting with those characters. The download name is
`[\w-]`-sanitised.

Workers: every worker is a dedicated module worker. Only the page that created it can post
to it, so commands are internal, not an attacker boundary. `sim/worker.ts` drops rates not
in `RATES_DAYS_PER_S`, refuses edits while running, and halts visibly when the engine
returns no valid snapshot. Each client handles `onmessageerror`. Wasm is fetched
same-origin under `connect-src 'self'` and `'wasm-unsafe-eval'`.

Data fetch: `nearby-stars.json` is same-origin and validated by `catalogProblems`. That
covers finite numbers, ranges, sources and duplicate names/ids, and a `__proto__` source
key gives neither pollution nor a false match, because `Object.hasOwn` is used. A failed
fetch or invalid data shows an error. L2 covers the one gap.

Build output: no source maps, and no runtime third-party URLs (only citation links and
XML/SVG namespace strings). `vite preview` binds 127.0.0.1, not all interfaces.

Dependencies: 4 runtime packages, all MIT. `npm audit --omit=dev` and the full
`npm audit` both report 0 vulnerabilities (registry reachable on 2026-12-22). The only
install script in the lockfile is the optional dev dependency `fsevents`.

## Not covered

- Vite dev-server exposure (dev only, not shipped).
- Rust/wasm memory safety beyond the inputs above. No fuzzing of `lab.wasm` exports with
  raw ABI calls.
- The relativity, stellar, galaxy and wormhole page workers were read for message handling
  only. Their numeric inputs come from the app's own controls.
- Real out-of-memory behaviour for very large IndexedDB rows (L4.3) was estimated from the
  60M-character case, not driven to a crash.
