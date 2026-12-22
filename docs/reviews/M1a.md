# Independent M1a review

**Request changes.** Three High findings affect which body gets edited, whether a run is paused and whether a failed worker can be restarted. All ten standard gates passed on the rerun. The browser smoke exercises ordinary playback, selection and axe, leaving the timing and recovery cases below uncovered.

Reviewed `cf37ab0` on `review/0013-m1a` at `1b2d3c0` on 2026-12-22. Only the assignment differs from the base. This report goes to Claude Code. Probe numbers refer to [the task log](../tasks/TASK-0013-review-m1a.md#focused-probes). Paths under `ui/`, `sim/` and `scene/` are relative to `apps/web/src/`. Injected delays preserve worker message order and widen the interval between events. They demonstrate possible outcomes without estimating their frequency.

## High

### 1. An edit can reach the wrong planet after a removal

**Confirmed in Chrome, probe 5.** `ui/useSim.ts:88-104,186-191`, `apps/web/src/App.tsx:35-38,213-235`, `sim/worker.ts:215-218`. The worker sends edit success before the rebuilt snapshot, as specified. React clears pending, resolves the edit and enables controls while the old index map can still be on screen. Delay delivery after the first successful edit by two seconds. Remove Mercury, select Venus, apply ×2. The UI sent index 2 for Venus. Earth now occupied slot 2 and received 9.735 × 10²⁴ kg. Venus remained at 4.867 × 10²⁴ kg. This silently changes another experiment parameter.

**Fix for TASK-0006.** Keep the edit pending until the matching rebuilt snapshot is installed. Commit selection, indices, success announcement and control availability together. Resolve failed edits immediately. Serialize snapshot-producing commands or have the orchestrator approve a correlated snapshot. Test delayed removal, addition and reset with intervening edits.

### 2. Paused controls can coexist with a running worker

**Confirmed in Chrome, probe 2.** `ui/useSim.ts:68-85,134-148,235-242`, `sim/worker.ts:156-184`, `docs/contracts/worker-v1.md:12-14`. Delay inbound messages by 250 ms. Play, then quickly Pause and Play. The late pause acknowledgement changes the phase to paused. Subsequent running snapshots only update the data. The clock advanced from 0.9 to 1.5 days in 600 ms with Paused and Play still displayed. Pause is unavailable and editors are enabled while the worker refuses edits.

**Fix for TASK-0006.** Track the pending transport action. Serialize transitions through the acknowledging snapshot, including paused rate and edit updates. Use the confirmed elapsed time for the pause announcement. Test rapid toggles and a paused rate change followed immediately by Play.

### 3. A fatal worker error after startup hides Retry

**Confirmed with an injected worker error, probes 2 and 4.** `apps/web/src/App.tsx:124-145`, `ui/useSim.ts:69-75,106-117,181-203`, `sim/client.ts:23-33`, `sim/worker.ts:63-74`. Terminate the worker after a good paused snapshot and dispatch its error event. The UI showed “Not loaded” and “Use Retry above” with zero Retry buttons. The retained snapshot wins the render branch. A queued snapshot can also replace load-failed with halted. A fatal error during an edit leaves its promise waiting until unmount. Recovery requires a page reload. By contrast, an initial Wasm 404 followed by Retry recovered.

**Fix for TASK-0006/0007.** Render a persistent load error and Retry independently of any retained data. Mark the last readings stale, ignore events from failed instances and settle outstanding edits on fatal failure. Catch synchronous worker construction failures too. Clear old customization state on fresh initialization. Test startup, post-load and mid-edit failures.

## Medium

### 4. Nova’s radius depends on edit history

**Confirmed against release Wasm, probe 1.** `crates/simulation-wasm/src/lab.rs:260-269,280-286,369-373`, `docs/contracts/wasm-v1.md:45`, `ui/Editors.tsx:174-177`, `ui/Readout.tsx:57-62`. Add Nova at one Earth mass, then edit to eight. Both calls succeed. Radius remains 6,371,008.4 m. The specified Earth-density rule yields 12,742,016.8 m at eight Earth masses. Direct creation and editing therefore give different contact radii for the same final mass and orbit. Both UI locations promise fixed radii.

**Fix for TASK-0005/0006.** Recompute only Nova’s radius on mass edits and explain this exception. Test direct creation against edit-to-same-mass and preserve catalog radii. If density applies only at creation, the orchestrator must clarify the contract and document the resulting history dependence.

### 5. Display rounding changes the experiment

**Confirmed in Chrome and Node, probes 1 and 2.** `ui/Editors.tsx:83-91,159-166,294-306`, `ui/format.ts:80-83,117-126`. Earth's ×2 sends 1.194e25 kg, or 1.9992738316664609 times the catalog mass. The exact product is 1.194433679957449e25 kg. The four-digit draft becomes the submitted value. Separately, the 0.05% snap maps both 1.9999 and 2.0001 AU to 2 AU. It silently changes valid inputs and accepts out-of-range ones, restarting the run.

**Fix for TASK-0006.** Retain exact numeric preset values until the user types. Use round-trippable bounds, reject genuine range errors and only compensate for unit-conversion roundoff. Test the outgoing command values and unchanged run after invalid input.

### 6. Catalog masses are labelled as measurements

**Source review.** `ui/Readout.tsx:30-50`, `crates/simulation-wasm/src/lab.rs:157-167`, `docs/DATA_SOURCES.md:7-10,18-19`. Both the default and edited catalog comparison call kilograms measured. The adapter derives kilograms from fitted GM divided by G. This obscures the source of mass uncertainty and conflates two provenance classes.

**Fix for TASK-0006 and orchestrator.** Update the UI acceptance wording and use “Derived from JPL GM and G” for catalog masses. Keep observed radius, edited values and generated values distinct.

### 7. Long invalid numeric drafts stall the main thread

**Confirmed in Node, probe 1.** `ui/format.ts:110-115`, `ui/Editors.tsx:137-152,344-379`. The optional decimal point allows two digit runs to repeatedly split the same text. Rejecting 2k, 4k, 8k and 16k digits followed by a nonnumeric suffix took about 5, 19, 75 and 317 ms respectively. The fields have no length bound. A pasted invalid number can delay interaction while the worker continues.

**Fix for TASK-0006.** Bound length both in the field and parser. Require an actual decimal point before the optional fractional digits. Reject embedded whitespace instead of concatenating distinct numbers. Test long invalid drafts without a fragile timing threshold.

### 8. Keyboard focus disappears on successful edits

**Confirmed in Chrome, probes 2 and 4.** `ui/Editors.tsx:91-95,327-340`, `apps/web/src/App.tsx:49-54,242-246`. Keyboard activation focused the mass input on opening. After Apply and after adding Nova, the active element was BODY. The mass trigger can still be unmounted when the microtask runs. The add button disappears without a focus destination. This loses the learner's place in the inspector.

**Fix for TASK-0006.** Focus the re-mounted trigger in a layout effect after commit. Focus Nova’s radio or heading after its snapshot arrives. Assert focus after Apply, Cancel, Add and Remove.

### 9. Invalid snapshot fields can pass as valid

**Confirmed with synthetic fields, probe 1.** `sim/abi.ts:225-254`, `sim/worker.ts:76-88,215-218`. The validator returned true with NaN energy drift and separately with infinite catalog mass in a one-body snapshot. All three drifts and non-null catalog mass escape the finite check. The count drives allocation before any range check. Invalid diagnostics can become dashes during continued playback. This probe tested the guard, without observing corrupt output from Rust.

**Fix for TASK-0007.** Check 2–16 bodies before allocating, validate all drifts and nullable catalog masses, and validate the post-edit snapshot before reporting success. Preserve the previous good snapshot on failure. Test malformed mock exports.

## Low

### 10. Rate changes apply retroactively within a tick

**Confirmed with a controlled clock and release Wasm, probe 6.** `sim/worker.ts:127-133,187-196`. At 1 day/s, switch to 60 at 32 ms and tick at 33 ms. The worker advanced 169,200 s (47 steps). The piecewise target is 0.092 simulated days, or 2.208 steps, so only two full steps were due. The fixed step size is intact but the playback clock jumps.

**Fix for TASK-0007.** Accumulate the old rate through the command timestamp before changing rate, preserving fractional carry and the per-tick ceiling. Coalesce redundant running snapshots.

### 11. Mode labels overflow at 320 px with doubled text

**Confirmed in Chrome, probes 2 and 4.** `apps/web/src/styles.css:133-148,606-616,717-740`. At 320 × 640 with reduced motion the page fit at default text size. Setting the root font to 200% produced 401 px scroll width. Mode labels and tags reached x = 400.61 px. Reading the persistent classification requires horizontal scrolling.

**Fix for TASK-0006.** Allow wrapping inside list items and tags at small widths, constrain flex minimums and retest with long labels and larger text.

### 12. Chrome launch errors can leave the gate green

**Source review.** `tests/e2e/smoke.mjs:25-31`, `scripts/check.mjs:64-69,148-151`. Every launch exception becomes a successful skip, including unexpected browser failures. A zero exit status alone cannot establish the required browser exercise.

**Fix for TASK-0007.** Distinguish unavailable prerequisites from launch regressions and require a passing browser result for milestone integration. Chrome did run on this review’s successful gate pass.

## Info

### 13. Presets remain an M1b dependency

**Confirmed by export inspection and source review, probe 1.** `docs/contracts/wasm-v1.md:50-56`, `docs/tasks/TASK-0011-horizons-preset.md:3-5`, `sim/abi.ts:10-45`, `sim/protocol.ts:20-28`, `apps/web/src/App.tsx:77-87`. The built module lacks all five v1.2 exports. The wrapper and protocol cannot select a preset or convey an epoch. Current labels assume circular synthetic starts. TASK-0011 explicitly begins M1b, so the green gates establish no v1.2 coverage.

**Fix for the orchestrator.** Schedule end-to-end preset support with TASK-0011. Test atomic switching, current-preset reset, epoch reporting, retained initial velocities after mass edits and epoch-specific labels before exposing Horizons.

## Checks that held

- Real Wasm with Nova at 0.37 AU and ten Earth masses returned ENCOUNTER after 14,327 hourly steps (596.95833 days). Chrome showed the halt at 597.0 days and reset to paused day 0.0. The worker delivered 302 running snapshots over 9.932 seconds, about 30 Hz including the initial running message. This is a reproducible browser regression fixture (probes 3 and 4).
- The adapter stages configuration before replacing the system, keeps stable phase slots and computes the specified barycentric shifts and drift denominators. Reference circles follow the Sun. The renderer uses copies, reuses projection vectors and markers, disposes departed models and caps backing dimensions. Label placement still creates arrays, boxes and a picker closure per draw (`scene/labels.ts:28-38,75-106`). No frame-time or heap profile was taken.
- The document CSP restricts scripts and worker sources to self with Wasm compilation allowed. Styles permit inline rules. Vite binds to loopback and the worker requests the local Wasm file. Both preview and development reached paused day zero. The reviewed UI renders plain text and the worker bounds step counts. No external runtime service was needed.
- The named picker, text vectors, synthetic-phase warning, scale legend, numerical diagnostics and explicit restart wording are present. The browser gate checks serious and critical axe violations. This review did not include a screen reader, physical touch hardware, full composited contrast measurements or independent ephemeris validation.
