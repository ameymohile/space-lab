# TASK-0065 Fix CODEX-EXPERIENCES-M1c findings
Assigned. Owner: Claude "expfix". Branch task/0065-experience-fixes, worktree .tools/0065-experience-fixes, base f68eb62.
**Allowed:** apps/web/src/wormhole/**, apps/web/src/relativity/**, apps/web/src/stellar/stages.ts (the M1 text only; TASK-0064 edits a citation string in the same file), apps/web/src/education/nearby.ts and relativity.ts, docs/models/RELATIVITY.md, tests/e2e/wormhole.mjs, relativity.mjs, stellar.mjs, plus a new relativity-units unit test with one check.mjs gate entry, docs/reviews/CODEX-EXPERIENCES-M1c.md (status), this file.
## Items (docs/reviews/CODEX-EXPERIENCES-M1c.md)
- H1 and L1: compute the view angle stably in both lens shaders (atan(length(d.xy), -d.z), or from NDC). Add pixel checks at the maximum distance (wormhole 1e4 b₀: not one flat colour, the beacon is visible at the centre with this side's sky around it as expected; black hole 1e4 r_s: the shadow angular size within 10% of 2·asin(b_c/D)).
- M1: replace "within a few million years" with text consistent with the computed lifetime (insert the computed number, or a correct range).
- L2: correct the stated f32 accuracy bound in mirror.ts and RELATIVITY.md with the measured numbers.
- L3: use the exact static-observer shadow formula for the readout (sin θ = (b_c/D)√(1 − r_s/D)), cited; keep the thin-lens label for the image.
- L4: "every known star system within 5 parsecs" becomes "the star systems listed in our index within 5 parsecs (see Provenance)".
- L5: drop the Sgr A* distance or cite a source you read via the web-fetch agent.
- ADR-0003 gap: add a unit gate for relativity/units.ts helpers.
## Acceptance
- [ ] `node scripts/check.mjs --require-browser` passes.
