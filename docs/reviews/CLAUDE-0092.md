# TASK-0092 review: catalogue view (TASK-0084) and security fixes (TASK-0090)

Claude Code reviewed `dd1efc7` on `review/0092-review-catalog-security`. Both merges are in it: `cef3bd8` via `d12c411`, and `ae34b39` via `b94e607`. This is a review only. No product or test files changed.

Probes are in the session scratchpad, `/private/tmp/claude-501/s/519490341426/scratchpad/0092/`:
- Node through `tests/e2e/ts-hooks.mjs`: `derived.mjs`, `latent.mjs`, `sec.mjs`. `sec.mjs` uses the `FakeIndexedDB` copied from `persistence-unit.mjs` into `fake.mjs`.
- Chrome via playwright-core, against `../../node_modules/.bin/vite build` served by `vite preview` (set up as `smoke.mjs` does): `probe.mjs`, `tab.mjs`, `lib.mjs`, `bnd.mjs`, `csp.mjs`.

Each finding below has enough detail to rewrite its probe.

## Verdicts

- **TASK-0084 catalogue view: accept, with follow-ups.** No High findings.
  - The derived values are exact against the real tiles.
  - Tile validation and failure handling, the 53-row default and the "not installed" path behave as the contract says.
  - M1 is a data problem the view brings to the surface: two "verified" index primaries are their companions' Gaia sources. It needs an orchestrator decision about the immutable input. The Lows are a sort bug, two latent loader gaps, labelling and accessibility polish, and contract drift.
- **TASK-0090 security fixes: accept, with follow-ups.** No High findings.
  - The name rules match the amendment exactly, and I found no bypass of the listed classes.
  - The odd-key handles cannot be forged.
  - The CSP is live and the app raises no violations on any route.
  - The error boundaries contain failures, focus the alert and recover when you change route.
  - M2: saves that were valid before the amendment are now locked (they can only be deleted). That goes further than the amendment ("refused on import") and conflicts with "preserve user work".

Totals: 0 High, 2 Medium, 11 Low.

## Confirmed

### TASK-0084

| Item | Evidence |
|---|---|
| Derived values against the real tiles | `derived.mjs` runs the real `loadCatalogV2` on the files in `apps/web/public/data/stars-v2/` and recomputes each row independently (d = 1000/ϖ, M = G + 5 − 5 log₁₀ d, ICRS xyz). Over all 5,312 rows: worst distance relative error 0, worst absolute G 3.6e-15 mag, worst xyz 2.5e-14 pc. σ_d = dσ_ϖ/ϖ is the correct first-order propagation. Proxima: 1.3020 ± 0.00008 pc, M_G 13.412. |
| Hashes, counts, shells | All 5 sha256 values match index.json (checked independently with node:crypto). Counts are 50/263/754/1553/2692 = 5,312. No row is outside minPc < d ≤ maxPc. All rows have ϖ/σ ≥ 10. |
| Matching to the 53-row index | 42 of 53 rows are matched, all by source_id. Distance agrees with nearby-stars.json to under 1e-5 relative. No index id gets two Gaia rows, and no name repeats. The 11 unmatched rows are exactly the 11 unverified ones. |
| Progressive load | Events arrive as index, then 5 tiles nearest-first, then done. The browser status reaches "Loaded 5,312 of 5,312 stars (5 of 5 distance shells, nearest first)." with no alert. |
| 53-row default | The index table has 53 rows whether the Gaia data loads or not. |
| "Not installed" path | Tested with `page.route` on index.json. A 404 and the SPA HTML fallback both show "not installed … 53-object index within 5 pc only". There is no alert, no Gaia table, and the 53 rows stay. HTTP 500 shows "could not be loaded" plus an alert reading `index.json: HTTP 500`. |
| Tampered tile | One appended byte in shell-5-10.json gives the alert `shell-5-10.json: sha256 does not match index.json`. The status then reads "Loaded 5,049 of 5,312 stars (4 of 5 …)" and the other shells still load. |
| Table semantics | aria-rowcount is 5313 (5,312 rows plus the header) and the header row has aria-rowindex 1. Each rendered row carries its absolute index. Sort buttons set aria-sort. The caption gives the accessible name. Fewer than 60 rows are in the DOM. |
| Keyboard walk through the virtual table | `tab.mjs`: Tab with 200 ms and with 33 ms (auto-repeat speed) between presses moves steadily down: row 62 after 60 presses, with the window following (rows 41–70). The same holds at a 500 px viewport. Only with zero delay between synthetic presses does focus get ahead of the scroll handler and leave at row 31. A person cannot press that fast. |
| LOD and picking | The shader and `projectPoints` use the same `lodSizePx` formula, the same depth (−z in view space) and the same 0.8 px cut. The NDC maths is correct for Three's symmetric perspective matrix. The existing e2e picking step lands within 1.5 px. At the Home view, 978 of 5,270 points are drawn (`data-points-drawn`). |
| Licence data | index.json `licence` and `citation` appear verbatim in the Gaia section: CC BY-NC 3.0 IGO, "Credit: ESA, Gaia DPAC". |
| Existing tests | stars-unit 16/16, stars-v2-data 4/4, persistence-unit 24/24 (Node 24.21). |

### TASK-0090

| Item | Evidence |
|---|---|
| Bidi and separator rule matches the amendment | `BIDI_OR_BREAK` covers U+061C, U+200E, U+200F, U+202A–202E, U+2066–2069, Zl and Zp: exactly the amendment's list. `sec.mjs` shows each one refused in the scenario name with a readable reason. |
| Blank rule | Names made only of whitespace and Cf are refused: U+200B, U+2060, " \u200B ", tag characters and U+180E. U+FEFF and U+3000 are caught earlier by `trim()`, with the generic length message. |
| Body and host names in edits | `presentBody` applies the rule to every edit name, host and `view.selected`. Only engine-issued names can pass the existence check anyway, so this is defence in depth. |
| Legitimate RTL and joiners still accepted | Hebrew, Arabic, a ZWJ emoji family, Persian ZWNJ and a soft hyphen all pass. |
| `quote()` | It escapes Cc, Cf, Cs, Zl and Zp as `\u{…}` after JSON.stringify, so quoted untrusted text cannot reorder the sentence around it. |
| Odd-key rows | Keys −3, 1.5, `"weird\u202Ekey"` and `[1,2]` are listed as unreadable with safe labels (`entry 3 with key "weird\u{202E}key"`). Each deletes through its handle. A forged `{label, token}` gets `invalid`. Only the one integer row is left. |
| `<bdi>` in the list, the progress label and the status line | Confirmed in the DOM (`lib.mjs`). |
| Error boundary | `bnd.mjs` and `probe.mjs`: with a throw injected into "Nearby stars", the alert is shown and has focus (`activeElement` is `.app-failure`). Going back to `#/` shows the sandbox still at 0.8 simulated days, paused. Returning to `#/stars` shows the page normally, because the boundary is keyed by route. |
| CSP | dist/index.html carries `base-uri 'none'; form-action 'none'; object-src 'none'`. `csp.mjs` visits all six routes for 2.5 s each and records 0 `securitypolicyviolation` events. An injected `<base href>` is blocked and `document.baseURI` stays the origin. |

## Findings

### M1 (Medium, TASK-0084 view showing a TASK-0046/0083 data error): "Sirius A" and "61 Cygni A" are their companions' Gaia sources, shown as "Verified index system" with the companion's photometry

The new table puts Gaia photometry beside the index name, and two rows contradict it:

| Index row (verified) | Gaia source matched | Gaia G, BP−RP | Index V | Which star this is |
|---|---|---|---|---|
| Sirius A (A1V) | 2947050466531873024 | 8.524, −0.278 | −1.46 | Sirius B: hot white dwarf, V 8.44 in the index's own companion list |
| 61 Cygni A (K5V) | 1872046574983497216 | 5.451, 1.715 | 5.21 | 61 Cyg B (K7V, V 6.03). The unmatched source 1872046609345556480 is the brighter, bluer component (G 4.767, BP−RP 1.463), which is A |

Positions agree with this reading. The matched 61 Cyg source lies at higher RA and lower Dec than the other one, and B sits south-east of A.

The parallax checks pass because the two components of each system share a parallax. That explains how the TASK-0046 verification and the TASK-0083 name join accepted the wrong component.

What the learner sees on `#/stars`:
- The Gaia table row "Sirius A 2.670 ± 0.0016 | Abs. G 11.39 | G 8.524 | BP−RP −0.278 | Verified index system". The real M_G of Sirius A is about 1.4.
- The real 61 Cyg A as an anonymous "Gaia DR3 1872046609345556480 … Gaia only" point beside the "61 Cygni A" marker.

These are wrong values under a "Verified" label. AGENTS.md says provenance must be recorded before accuracy is claimed.

Reproduction: run `node derived.mjs`. It prints V − G for every matched row: Sirius A −9.98, and 61 Cygni A −0.24, where a K5 dwarf should give about +0.4. You can also open `#/stars` and read the Sirius A row of the Gaia table, sorted by distance.

Fix (orchestrator decision, because nearby-stars.json is an immutable, verified input):
- Correct the verification record. Sirius A should be marked as verified against Sirius B's parallax (system parallax), or as unverified, because Sirius A is too bright for a normal Gaia DR3 entry. The 61 Cygni A record should point at 1872046609345556480.
- Have TASK-0083's generator not name a Gaia row after an index row whose component is wrong.
- Add a check to stars-v2-data.mjs that flags any matched row where V − G falls outside about [−0.5, 3] for that spectral class.

The view itself computes correctly.

### M2 (Medium, TASK-0090): saves that were valid before the amendment become unreadable, with Delete as the only action

The amendment says such files "are refused on import with a readable reason; nothing already stored is rewritten". The rule sits in `readName`, which `requireScenario` runs on every stored read: `list`, `get` and `getAutosave`. The effect:
- A save stored by an earlier build with, say, a Hebrew name containing U+200F (`"ניסוי מסלול\u200F 2"`) is now listed as "Unreadable save 1".
- Its only button is "Delete…". It cannot be loaded, exported or renamed.

LRM/RLM appear in real RTL text, and some keyboard layouts insert them. The learner's work is held hostage. This conflicts with AGENTS.md ("Preserve user work"). SECURITY-0087 L1 item 3 anticipated exactly this case. TASK-0090's result notes the behaviour but does not resolve it.

Reproduction:
- Node: in `sec.mjs`, seed `{id: 1, scenario: {...name: "Hebrew test\u200F"}}`. `list()` gives `unreadable` with "The scenario name contains a text-direction control…", and `get(1)` throws "Saved scenario 1 cannot be opened…".
- Browser: in `lib.mjs`, seed the row through raw IndexedDB and reload. The row's buttons are `["Delete…"]`.

Fix: keep the v1 rule when reading stored rows and apply the stricter rule only on import and write (put, rename, duplicate). Every place the name is shown is already, or will be (L9), `<bdi>`-isolated, so displaying a stored override is contained. Renaming then fixes the row. Alternatively, offer "Export raw JSON" for unreadable rows. Either way, amend scenario-v1 to say which rule applies on read.

### L1 (TASK-0084): sorting by name puts all 5,270 unnamed rows before the 42 named stars

`GaiaTable.tsx` builds the sort key for an unnamed row as `` `~${sourceId}` ``, apparently so those rows sort last ("~" is the highest printable ASCII character). The comparison uses `localeCompare`, and ICU collation sorts punctuation before digits and letters. In the browser, Name ▲ shows "Gaia DR3 1002898644851988352", "…1003351437484254464", … first, and the named stars come after 5,270 rows.

Node: `["~58…","Barnard's Star","61 Cygni B"].sort((a, b) => a.localeCompare(b))` returns the `~` keys first.

Fix: compare `name === null` explicitly and put nulls last in both directions, as `compare` already does for null values. For example, make the key return `null` for unnamed rows and use the source_id as the tie-break.

### L2 (TASK-0084, latent): a name-only match is marked "verified", and duplicate source_ids inside one tile are not detected

`latent.mjs` runs the real loader on a valid, hashed fixture:
- A row with source_id `1234` and the name "Proxima Centauri" comes out `indexId proxima-centauri, verified true, "Verified index system"`. `verified` follows the index row's status, not a source_id match.
- Two identical rows with source_id `999` in one tile both load. The duplicate check runs only across tiles, and `<tr key={r.sourceId}>` then collides.

The real data trigger neither: all names come with matching ids, and stars-v2-data.mjs checks for duplicates. Fix:

```ts
verified: index?.verification.status === "verified" && index.verification.gaiaDr3SourceId === sourceId
```

Also check `seen` for each row inside the tile before adding it.

### L3 (TASK-0084): "Gaia only" also covers members of index systems, which appear as anonymous points next to their index marker

"Gaia only" means "not matched to a row" (`indexId === null`). Learners will read it as "not in the 5 pc index". The nearest rows include:
- "Gaia DR3 5140693571158946048, 2.675 pc, Gaia only"
- "…739840, 2.720 pc, Gaia only"

These are Gliese 65 A and B (UV and BL Ceti). The index lists the system as "Gliese 65 A" (unverified), and TASK-0083 notes these two sources. On the map they are drawn as unlabelled points beside the Gliese 65 A marker. 61 Cyg A (M1) is the same case.

Fix: rename the filter and label to "Not matched to an index row". Alternatively, add an optional `system` hint in a future data version so companions and unverified systems can be labelled.

### L4 (TASK-0084): a focused table row that scrolls out of the virtual window drops focus to `<body>`

Steps:
1. Focus a row button ("Lalande 21185").
2. Scroll the region far away: the wheel, a scrollbar drag, or the arrow and Page keys on the focused region.
3. The row unmounts, and `document.activeElement` becomes `BODY` (`probe.mjs`).

The next Tab starts from the top of the document. That breaks WCAG 2.4.3 for keyboard and screen reader users who scroll and then continue.

Fix: always render the focused (and the selected) row even when it is outside the window, as an extra row with its own aria-rowindex. Or move focus to the scroll region when the focused row unmounts.

### L5 (TASK-0084): a network failure on index.json is reported as "not installed"

If `fetch` rejects (`route.abort()` in `probe.mjs`, mode `netfail`), the loader emits `absent`. The page then says "not installed in this build", with no alert, and the reason is dropped (`V2Status` hides problems for `absent`). HTTP 500 is correctly reported as an error. Since the files ship with the build, a failed request means something went wrong, not that the data is missing.

Fix: emit `error` with the reason when the request rejects, and keep `absent` for 404 and the HTML fallback.

### L6 (TASK-0084): the Gaia credit is visible only after expanding a collapsed `<details>`

"Credit: ESA, Gaia DPAC" and the CC BY-NC 3.0 IGO text exist only inside "Gaia catalogue source, licence and query" (closed by default). The `probe.mjs` visibility check finds all 3 credit elements inside closed `<details>`. The map's 5,270 Gaia points carry no visible credit.

Fix: add one visible line, e.g. "Gaia DR3 data: Credit: ESA, Gaia DPAC (CC BY-NC 3.0 IGO)", to the Gaia section intro or the map legend item, and keep the details for the full text.

### L7 (TASK-0084 / contract): catalog-v2.md does not contain amendments 2–4

The task file and the commit say "Contract amendments 1–4 … are applied". `decodeTile` cites "contract amendment 2", and STATUS says "catalog-v2 (+ amendments)". The contract text has only the licence correction (9ecc6a6). It does not record:
- the tile envelope `{schema, minPc, maxPc, rows}`
- the shell rule minPc < 1000/ϖ ≤ maxPc
- the `phot_g_mean_mag IS NOT NULL` filter, which makes the shipped ADQL differ from the contract's selection

These are the sentences TASK-0083 proposed. Fix: the orchestrator adds them to `docs/contracts/catalog-v2.md`.

### L8 (TASK-0084): the camera still frames the 5 pc set when the 25 pc data is loaded

With Gaia loaded, Home stays at distance 13. The 10–25 pc rings mostly fall outside the canvas, and 978 of 5,270 points are in view (`probe.mjs`, screenshot `stars-default.png`). The masthead still says "Every known star system within 5 parsecs".

This is not wrong, but the new data is easy to miss. Fix: once the index event arrives, update the masthead line to mention the 25 pc Gaia layer. Optionally, add a "Show 25 pc" preset to the camera tools.

### L9 (TASK-0090): ConfirmDialog titles show learner names without `<bdi>`

The amendment says "The UI wraps every displayed learner-supplied name in `<bdi>`". `Library.tsx` passes `` `Delete “${name}”?` `` and `` `Load “${name}”?` `` as plain strings to `ConfirmDialog` (`ui/bits.tsx`, `<h2>{title}</h2>`). In `lib.mjs`, the title HTML is `Delete “שלום, עולם 2”?`, with no `<bdi>`. TASK-0090 lists this as open because bits.tsx was outside its scope.

Fix: let `title` be a ReactNode, pass `<>Delete “<bdi>{name}</bdi>”?</>`, and keep a string version for aria. aria-label strings cannot hold `<bdi>`. They are safe now that controls are refused, but strong-RTL names can still reorder them for screen readers that show text. Using `aria-labelledby` pointing at the `<bdi>` name avoids that.

### L10 (TASK-0090): `isolateQuoted` stops at a ” inside the name, so part of the name falls outside `<bdi>`

The status line is split with `/“([^”]*)”/`. Duplicating a save named `Orbit ”test“ שלום` gives `Duplicated as “<bdi>Orbit </bdi>”test“<bdi> שלום (copy)</bdi>”.` (`lib.mjs`). Bidi controls are refused, so this is not a spoof, but strong-RTL text can still escape isolation.

Fix: carry structure instead of re-parsing text. Have `say()` take `{ text, names: string[] }`, or render the status from a template with name slots.

### L11 (TASK-0090): the failure view offers only "Reload the page", which discards the run the boundary just preserved

When a routed page fails, its LabsNav goes with it. `bnd.mjs` finds 0 visible links in the failure view, 0 headings and one button, "Reload the page". The text says "Other labs keep working", but the only way to reach them is the browser's Back button.

Reloading drops the hidden sandbox's elapsed time and positions. Autosave keeps only the recipe. So the advertised recovery costs the very state L2 was fixed to protect.

Fix: in a route boundary, render `LabsNav` (or at least a "Go to the solar system lab" link) above the message, and give it a heading. Say that reloading ends the current sandbox run. Keep Reload as the second option.

## Notes (no change needed, or contract scope)

- The blank-name rule (whitespace and Cf only) still passes these invisible or near-invisible names: Hangul fillers U+3164, U+115F and U+FFA0 (Lo), U+2800 BRAILLE PATTERN BLANK (So), U+1D159, and names made only of combining marks (`"\u0301\u0301"`). That matches the amendment's wording. SECURITY-0087's "require a visible character" (`/[\p{L}\p{N}\p{P}\p{S}]/u` minus known fillers) would catch them if the orchestrator wants it.
- `quote()` also escapes ZWJ and ZWNJ, so a quoted emoji family becomes `"👨\u{200D}👩\u{200D}👧"`. In practice it is reached only by odd IndexedDB keys and engine body names, so this is cosmetic.
- Without SubtleCrypto (an insecure context) tiles load unhashed, and the provenance text says "not checked". That is acceptable and labelled.
- Two live regions update on every tile: the map status ("Loaded N of M") and the table status ("Showing N of M loaded stars"). A screen reader may announce both five times while loading. Consider making the table count non-live until the load is done.
