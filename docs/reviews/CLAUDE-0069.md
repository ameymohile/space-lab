# TASK-0069 review (TASK-0070 Part B)

**Verdict: approve with follow-ups.** H1, H2 and M3 are closed. Each of the four new Chrome tests fails when its own fix is reverted and passes on the merged code. The L1 text matches `lab_derived` field 4 in the real Wasm. No High findings. One Medium: the new docs say only a black hole drops out of the flux sum, but a merged star outside the 0.1–100 M☉ domain drops out too, and the planet then shows a finite, far too low T_eq. Four Lows: one race-window wording issue, one regression in error reporting, and two untested branches.

Claude Code reviewed commit `cf78760` on `review/0070b-claude` (base `388c046`, which also contains TASK-0068). No product or test files changed. Scratch scripts were in the session scratchpad. They are summarised below so they can be rerun.

## Method

- Built `dist` with `vite build --outDir <scratch>/dist-<variant>` and served each with `vite preview`. Drove installed Chrome headless through playwright-core, with a fresh browser context per case. A runner imported `runReviewAppFixTests` from `tests/e2e/review-app-fixes.mjs` and filtered steps by name.
- To check that each test can fail, Claude Code applied a one-hunk revert to `ui/Library.tsx` or `ui/useSim.ts`, built that variant, and restored the files from copies. `git status` stayed clean.
- Ran the engine probes against `apps/web/public/lab.wasm`, built at 06:37 after `388c046`, in Node 24.
- Ran `node scripts/check.mjs --require-browser` on this checkout (result at the end).

## Confirmed

| Item | Verdict | Evidence |
|---|---|---|
| H1 pending read | Fixed | `Library.tsx:227` writes only when `checkedStore === store`. `checkedStore` is set only by a successful `getAutosave` (`:152`) or by `allowAutosave` (`:347`). Seeded version 3, delayed the read's completion, removed Mercury: the slot was still version 3 before and after release. |
| H1 read error | Fixed | An aborted read sets `readFailed` (`:163`), leaves `checkedStore` null and shows "Autosave is off: Local storage failed…". The seeded "Kept" recipe survived an edit. A cancelled startup (`cancelled`) can't grant permission. |
| H1 replace click during a pending write | No race found | The only button that grants permission ("Let autosave replace it") renders only for `kind: "unreadable"`. That state is set only at startup and keeps `checkedStore` null, so no autosave write can be in flight while the button exists. After the click, `autosaveHeld = rev` makes the next edit the first write (probe `allow-after-edit`: slot stayed version 3 after the click and held both edits after the next one). |
| H2 Retry | Fixed | `useSim.ts:313` starts the fresh engine at `rev: 0, merged: false`, and `Library.tsx:217` returns at rev 0. The client really replaces the failed worker on `init` (`sim/client.ts` `send`), so the fresh engine's defaults are not the user's run. The two-star slot was byte-identical across Retry, and the next removal saved preset 0 with Mercury removed. |
| H2 Retry then load | No race found | After Retry, a load replays with `replaying` true and saves once at its end. A failed replay sets `"failed"`, which becomes the partial revision. The rev-0 branch clears a hold left by the old engine (probe `retry-after-failed-replay`, below). |
| M3 | Fixed for success | The effect cleanup marks the previous write `stale` (`:240–251`), so its completion cannot clear a newer `recipe` notice. In the delayed case the notice stayed and 64 edits stayed stored. Also see L2. |
| L1 field 4 | Matches | Doubled preset-0 Sun: field 4 = 509.3895895206769 K = flux sum from field 6. The R★/T★ formula with the displayed radius gives 401.429 K, which is the radiating-versus-contact difference the Learn text now explains. NaN at or inside contact (`d > radius` in `lab.rs:1533`), NaN for stars and black holes (`:1485,1491`), albedo from field 9: all as documented. The Learn single-star formula follows from L = 4πR²σT⁴. |
| L1 merge note vs TASK-0068 | Matches | With a black hole and Codex's probes: 60 s and 120 s outer intervals both give 1 merge and r = r_s = 32485.75084720724 m (M1). A comet whose mass rounds away leaves r = 29532.500770188402 m, equal to r_s at the unchanged mass (M2). A 1 M☉ hole survives an 8 M☉ B star: kind 4, 9 M☉, r = r_s, L NaN. |

### Do the tests fail when their fix is reverted?

| Variant (reverted hunk) | H1 pending | H1 abort | H2 Retry | M3 late save |
|---|---|---|---|---|
| HEAD | PASS | PASS | PASS | PASS |
| A: `checkedStore` gate → old `unreadable`-only gate | **FAIL** wrote before reading the slot | **FAIL** wrote after read failure | PASS | PASS |
| B: `useSim` keeps `rev` on a fresh engine | PASS | PASS | **FAIL** Retry overwrote the slot | PASS |
| C: success callback without `if (!stale)` | PASS | PASS | PASS | **FAIL** edit 64 cleared the warning for edit 65 |
| D: `Library.tsx` and `useSim.ts` from `cf78760^` | **FAIL** | **FAIL** | **FAIL** | **FAIL** |
| F: no `readFailed` branch | PASS | **FAIL** (notice never appears) | PASS | PASS |
| E: no `autosaveHeld = recipe.rev` in `allowAutosave` | PASS | PASS | PASS | PASS (see L3) |
| G: no `autosaveHeld = null` at rev 0 | PASS | PASS | PASS | PASS (see L4) |

The existing CODEX-APP #1, #2, #4 steps passed on every variant, so none of these reverts broke the normal path.

## Findings

### High
None.

### Medium

**M1. A luminous star that leaves the model's domain quietly drops out of T_eq, and the new docs name only black holes.** `refresh_light` (`lab.rs:699–711`) returns no light for a kind 0–3 star outside 0.1–100 M☉. Only a merger can get there (DATA_SOURCES line 181). `lights()` then skips that star, so field 4 is the flux of the *other* stars, not NaN. The same happens to field 5. The TASK-0069 text says "A black hole contributes no starlight… If no luminous star remains, the lab shows no equilibrium temperature" (`thermal.ts:32`), and DATA_SOURCES line 255 says "A black hole has NaN luminosity and contributes no term". A learner reads both as "only black holes are dark".

Reproduction (Wasm, preset 2): two kind-3 stars at x = 0 and 1e11 m, each set to `lab_star_kind_limit(3,1)` (80 M☉). Add a kind-1 star at 3e13 m and `lab_add_body(2, 0, 3e12, NaN)`. Before the merge, the planet's field 4 is 2052.86 K, equal to the three-star flux sum. Step until the B stars merge: 160 M☉, field 6 NaN. The planet is now 20.3 au from the merged star and 216 au from the Sun-like star, and field 4 reads **15.860 K**, exactly the Sun-like star's contribution alone. HZ status is 1 (outside) relative to the distant star.

Suggested fix: the code predates this task, and the decision belongs to the orchestrator. Either (a) in the adapter, return NaN for fields 4 and 5 when any non-black-hole star has NaN L ("fail visibly"; needs a wasm-v1 clarification and a Rust test), or (b) document it: in DATA_SOURCES row 4 and line 255, and in the thermal limitation, say "stars without a model luminosity (black holes, and merged stars outside 0.1–100 M☉) contribute nothing". Prefer (a). A finite 16 K next to a 160 M☉ star is not an approximation.

### Low

**L1. An edit during the pending read is saved the moment the read succeeds, under a banner that still offers the old session.** H1 is closed as specified: no write before a successful check. But for a *readable* slot, edits made while the read was pending are written as soon as `setCheckedStore` re-runs the effect. The banner then appears offering a session that is no longer stored. Dismiss says "It is replaced after your next change", which is already false, and a reload offers the new run. Restore still works in that tab, because the offer is held in memory. Base behaved the same, only earlier.

Reproduction (Chrome, HEAD build): seed `{id:"autosave"}` with a v2 recipe "Kept" = [remove Mars], delay the `get` completion (same interceptor as the H1 test), remove Mercury, then release. Before release the slot held "Kept: remove Mars". After release the banner read "…1 change: remove Mars." while the slot held "Last session: remove Mercury". Dismiss said "Last session dismissed. It is replaced after your next change." A new page offered "remove Mercury". The window is small in practice (the read is fast and edits need the engine), which is why this is Low.

Suggested fix: when the successful read produces an offer, also set `autosaveHeld.current` to the current revision (through a ref), so the first write waits for an edit made after the banner is visible. Extend the H1 pending test with a v2 slot.

**L2. The `stale` guard also hides autosave *failures* (regression from the M3 fix).** `Library.tsx:246` drops the error when a later effect run has cleaned up. If that later run does not write (over 64 changes, a merge, Retry), the learner is never told that the previous save failed. Base reported it through `live.current`.

Reproduction (Chrome): seed manual "Sixty-four" (64 mass edits). Intercept the first autosave `put`: abort the transaction and hold its `abort` delivery. Load it, remove Mercury (change 65), then release. HEAD: slot empty, status "Loaded “Sixty-four”…", notice "Autosave is off: This run has more than 64 changes… Reset to save again." No failure is reported, and nothing tells the learner that the 64-edit state was never saved. The `cf78760^` build in the same case shows "Autosave failed. Local storage failed. Check free disk space and browser permissions." The same interception without the 65th edit shows the failure on HEAD, so the error path works when nothing supersedes it.

Suggested fix: guard only the success branch with `stale`, and keep reporting failures while mounted (keep a `live.current` check on the error path). Or record the failed revision and fold it into the newer notice. Add the case above as a test.

**L3. The `allowAutosave` hold has no test.** With variant E (`autosaveHeld.current = recipe.rev` removed), every test passes. The behaviour does change, though. Probe `allow-after-edit` (seeded version 3, remove Mercury, click "Let autosave replace it"): HEAD keeps version 3 until the next edit, as the announcement promises ("replaced after your next change"). E writes "remove Mercury" immediately on the click. Suggested fix: extend CODEX-APP #4 or add a step that edits before the click and asserts the slot is unchanged until the next edit.

**L4. Clearing the old engine's hold at rev 0 has no test.** With variant G (`autosaveHeld.current = null` removed from the rev-0 branch), every test passes. Probe `retry-after-failed-replay`: on a fresh run, load a manual recipe whose first edit is `addPlanet` at 1e16 m. The replay stops at step 2 of 2 with a partial revision of 1. Inject a worker error, click Retry, remove Mercury. HEAD saves "remove Mercury". G leaves the slot empty, because the new engine's rev 1 matches the old hold. Suggested fix: add this sequence to the H2 test.

### Notes (no action needed for this task)

- `readFailed` disables autosave for the rest of the page's life. The notice shows only the generic storage message and doesn't say that reloading checks again. The task file records this limit. One clause in the notice would help ("Reload the page to check again").
- The replay failure text in the L4 probe reads "…Nova could not be added… The run is unchanged. The run holds the first 1 of 2 steps…". The engine's "unchanged" contradicts the partial-run sentence. This predates TASK-0069; it is worth an HCI pass.
- Multiple tabs, Safari and Firefox were out of scope and were not tested.

## Reproduction scripts

Runner (summarised): `preview({configFile:"vite.config.ts", build:{outDir}, preview:{port:0}})`, `chromium.launch({channel:"chrome"})`, then `runReviewAppFixTests({browser,url,step})`, with `step` running names that match a regex. Variants were built with one `perl -0pi` substitution each on the files named in the table, then restored by copying back.

Probe interceptor (browser), installed with `addInitScript` after seeding IndexedDB:

```js
const intercept = (mode) => { // "get" | "put" hold completion; "put-abort" aborts and holds the abort
  const proto = IDBObjectStore.prototype, method = mode === "get" ? "get" : "put", original = proto[method];
  proto[method] = function (arg) {
    const request = original.call(this, arg);
    if ((method === "put" ? arg.id : arg) !== "autosave") return request;
    proto[method] = original;
    const tx = this.transaction, type = mode === "put-abort" ? "abort" : "complete";
    tx.addEventListener(type, (e) => { e.stopImmediatePropagation();
      window.releaseSlot = () => (type === "abort" ? tx.onabort(e) : tx.oncomplete(e)); }, true);
    if (mode === "put-abort") tx.abort();
    return request;
  };
};
```

Engine probe for M1 (Node, at the worktree root):

```js
import { readFileSync } from "node:fs";
const { instance: { exports: w } } = await WebAssembly.instantiate(readFileSync("apps/web/public/lab.wasm"));
const ok = (n) => { if (n) throw Error("status " + n); };
const SIGMA = 5.670374419e-8, d = (i, j) => Math.hypot(...[2, 3, 4].map((k) => w.lab_body(i, k) - w.lab_body(j, k)));
const T = (p, s) => ((1 - w.lab_derived(p, 9)) * s.reduce((a, j) => a + w.lab_derived(j, 6) / (4 * Math.PI * d(p, j) ** 2), 0) / (4 * SIGMA)) ** 0.25;
ok(w.lab_load_preset(2)); ok(w.lab_add_star(3, 0, 0, 0, 0)); ok(w.lab_add_star(3, 1e11, 0, 0, 0));
const top = w.lab_star_kind_limit(3, 1); ok(w.lab_set_mass(0, top)); ok(w.lab_set_mass(1, top));
ok(w.lab_add_star(1, 3e13, 0, 0, 0)); ok(w.lab_add_body(2, 0, 3e12, NaN));
console.log(w.lab_derived(3, 4), T(3, [0, 1, 2]));            // 2052.86 2052.86
while (w.lab_body_count() === 4) ok(w.lab_step(1));
console.log(w.lab_derived(0, 6), w.lab_derived(2, 4), T(2, [1])); // NaN 15.860 15.860
```

## Gate run

`node scripts/check.mjs --require-browser` (exported `.tools` Rust toolchain, local Chrome): exit 0, **22 passed, 0 failed, 0 skipped**; Chrome smoke 109.0 s.

## Status
- TASK-0072 (autosave2): L1 and L2 fixed in `Library.tsx`; L3 and L4 now tested; read-failure notice says a reload checks again; replay-failure text no longer says "unchanged" for a partial run. Each new assertion fails with its fix reverted. M1 not in scope.
