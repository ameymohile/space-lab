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
