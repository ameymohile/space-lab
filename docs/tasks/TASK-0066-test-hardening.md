# TASK-0066: test hardening and leftover render cost
Base: dd7240b (task/0001-lab). Sole writer: Claude agent "harden". Branch task/0066-hardening, worktree .tools/0066-hardening.

## Scope
1. Strict-float32 lens check: make the black-hole far-distance step (tests/e2e/relativity.mjs, TASK-0065) also run under SwiftShader (e.g. a second Chrome launched with --use-angle=swiftshader / --enable-unsafe-swiftshader for that step only) so it catches the precision regression regardless of host GPU. Prove it fails with the old shader form (`acos`) and passes now.
2. Flake: ui-state.mjs "M1a #1: an edit after a delayed removal…" failed once in a gate run (also earlier, 1 in 6). Find the race (test or product) and fix it; show 20 consecutive passes of that file.
3. Register tests/e2e/tidy.mjs directly in smoke.mjs instead of via overlays.mjs.
4. scene/Viewport overlay checkboxes re-render on every snapshot (TASK-0062 left them). Memoise as TASK-0062 did elsewhere (see ui/snapshotContext.ts, docs/PERFORMANCE.md "Panel render cost"); extend the ui-perf "no input re-renders during play" assertion to cover them.

## Files
tests/e2e/{relativity,ui-state,smoke,overlays,tidy,ui-perf}.mjs, apps/web/src/scene/Viewport.tsx (+ small helpers it needs), docs/PERFORMANCE.md, this task file. Ask the orchestrator before touching anything else.

## Done when
Focused checks pass, full `node scripts/check.mjs --require-browser` passes, evidence recorded here, one commit, not pushed.

## Evidence (Claude agent "harden", 2026-12-22)

**1. Strict-float32 lens check.** `relativity.mjs` runs the 1e4 r_s shadow measurement twice: on
the host GPU (existing TASK-0065 step) and in a second Chrome launched with
`--use-angle=swiftshader --enable-unsafe-swiftshader` (new step "TASK-0066: same shadow under
SwiftShader"). The step first checks that `UNMASKED_RENDERER_WEBGL` names SwiftShader, so a silent
fallback to the hardware GPU fails rather than passes. smoke.mjs passes its `chromePath` in.
With the old shader form (`acos(clamp(-d.z, -1, 1))`, put back locally and built, then
restored):
- Metal (Apple M4): 112 black px, 4.825e-4 rad: PASS (still misses the bug).
- SwiftShader: 332 black px, 8.307e-4 rad vs 5.196e-4: FAIL.
Current `atan` form: Metal 124 px, 5.077e-4 rad, PASS; SwiftShader 124 px, 5.077e-4 rad, PASS.

**2. ui-state "M1a #1" flake: a test-harness bug, not a product bug.** The INSTRUMENT Worker
subclass promised to keep message order but gave each delayed event its own
`setTimeout(fn, last - performance.now())`. Those per-event timers can fire out of order when two
messages arrive close together (the delays come from a coarsened clock and Chrome rounds them
to whole ms). The setMass edit reply and its rebuilt snapshot are both delayed 2 s, so they can
swap. The snapshot then reaches the app before the edit is acknowledged and commits nothing. The
ack arrives next, and the paused worker sends no further snapshot, so the edit stays pending and
`#mass-trigger` stays disabled.
- Measured with real Worker messages (scratch probe: 12 pages × 150 back-to-back pairs, every
  message sequence-numbered): old wrapper 14 out-of-order deliveries of 3600 at 200 ms delay and
  8 of 3600 at 2000 ms; new FIFO queue 0, 0, 0 (200 ms twice, 2000 ms once).
- Fix: one FIFO queue per worker with one timer that delivers the head when it is due.
- Before the fix: one failure in about 580 stressed runs of the step (8 parallel Chromes), with
  `locator.waitFor: Timeout 6000ms exceeded`, which matches the stuck pending edit. An earlier
  gate log (TASK-0006 worktree, older code) shows `locator.click: Timeout 8000ms exceeded`, also a
  control that never became enabled. The flake is too rare to reproduce on demand, so the
  root-cause evidence is the ordering measurement, not a before/after pass rate.
- After: the whole ui-state.mjs file passed 20 times in a row (200/200 steps), and the step
  passed 200/200 under 8 parallel Chromes.
- No product change: real worker messages arrive in order, and the app's "commit on the first
  snapshot after the ack" rule relies on that.

**3. tidy.mjs** is now called from smoke.mjs (after overlays, under `ready`), not from
overlays.mjs. Its header comment is updated.

**4. View overlay checkboxes.** In `scene/Viewport.tsx` the three checkboxes are now
`OverlayChecks`, memoised on their three flags with a stable handler. Attribute writes on inputs
during 2 s of play at 60 days/s: before 540/549/540, after 0/0/0. ui-perf's play assertion no
longer skips `.viewport-frame`, and it checks that at least 3 view inputs are present. On the old
Viewport it fails: `{"plate-tools plate-overlays name":360,"plate-tools plate-overlays type":180}`.
overlays.mjs (toggles still change the plate) and tidy.mjs pass. docs/PERFORMANCE.md has the
numbers.

**Gate.** `node scripts/check.mjs --require-browser`: 22 passed, 0 failed, 0 skipped (e2e smoke
105.5 s). A direct smoke run had 164 PASS and 0 FAIL, including the SwiftShader step, the tidy
steps, M1a #1 and the extended ui-perf step.

**Open.** The second (SwiftShader) Chrome adds a few seconds to smoke. Biome reports 11 warnings
with no errors (the gate passes); I did not check how many of them predate this branch.
