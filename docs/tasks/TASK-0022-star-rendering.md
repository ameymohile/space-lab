# TASK-0022 Stars, black holes and builder body kinds in the plate
Assigned. Owner: Claude "render4". Branch task/0022-stars, worktree .tools/0022-stars, base 4904dd7.
**Allowed:** apps/web/src/scene/**, this file. Consume the optional Body fields kind, teffK and luminosityW (model.ts). Fall back to the current behaviour when they're absent (index 0 = star).
## Acceptance
- [ ] Any number of stars (binaries): each body with kind "star" gets a star look whose colour comes from T_eff via a blackbody → sRGB approximation (cite the method, e.g. CIE colour matching or a published fit; label it "approximate perceived colour"). The corona scales with the marker. Planet shading takes light from the nearest or brightest star(s) (sum of directions weighted by L/d²; this is art, document it).
- [ ] kind "blackHole": a dark disc with a thin photon-ring-like rim, explicitly labelled in the legend "Illustration, lensing not simulated". No accretion disc unless labelled illustrative.
- [ ] Moons and small bodies get smaller default enhanced markers, plus a distinct label weight.
- [ ] Reference circles are drawn around each body's **host star** (the nearest star by gravitational dominance; compute it view-side from the snapshot, Hill-sphere style as TASK-0019 does), not always bodies[0]. Fit all considers every star.
- [ ] tsc and biome pass. Check visually with the harness (TASK-0019's harness at /private/tmp/claude-501/s/519490341426/scratchpad/harness-multiscale/): a binary, a red dwarf, a B star, a black hole, and preset 1 unchanged.
