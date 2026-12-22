# TASK-0055 Codex cross-review: experience pages and catalogue honesty
Assigned 04:45 (Codex blocked by its usage limit; the user said Claude covers it). Owner: Claude reviewer "codex-exp". Branch review/0055-codex-exp, worktree .tools/0055-codex-exp. Read-only for product code; write docs/reviews/CODEX-EXPERIENCES-M1c.md and this file only.
## Scope
apps/web/src/relativity/** (lensing shader correctness versus the deflection table, thin-lens geometry claims, the GLSL mirror versus mirror.ts), stellar/** (HR diagram axes, model labels, descriptive vs computed separation), stars/** plus apps/web/public/data/nearby-stars.json (spot-check at least 8 rows you can reach in public sources; are the "verified" flags honest?), education/** (sources resolve, claims match sources, the classification tags), and ADR-0003 compliance. Run the relativity-unit, stellar-unit and stars-unit gates and report the results. Rank findings with file:line and a fix.
## Result (2026-12-22, codex-exp)
Done. Report: docs/reviews/CODEX-EXPERIENCES-M1c.md. Gates relativity-unit, stellar-unit, stars-unit, wormhole-unit, galaxy-unit and education-unit all pass. Findings:
- High (1): H1, the wormhole view collapses to a flat colour or posterizes beyond about 360 b₀, from float32 acos of θ.
- Medium (1): M1, the stage text for 10–15 M☉ says "a few million years", but the engine gives t_MS of 15–24 Myr.
- Low (5): L1, the same acos problem in the black-hole lens near the shadow; L2, the GLSL_SR accuracy claim; L3, the shadow uses b = D sin θ; L4, "every known" star system; L5, the Sgr A* R0 is not in the cited abstract.

Spot checks: 15 nearby-star rows against Gaia DR3 TAP and Wikipedia oldid 1389954839. The verified flags are honest.
