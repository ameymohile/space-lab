# TASK-0028 Renderer follow-ups
Assigned. Owner: Claude "render6". Branch task/0028-render-polish, worktree .tools/0028-render-polish, base 72efd97.
**Allowed:** apps/web/src/scene/**, this file.
## Acceptance
- [ ] HCI F8: tilt controls use unambiguous visible text ("Tilt −" / "Tilt +", or "Flatter" / "Steeper") and the label reads as the state ("View tilt 50°").
- [ ] In a fully generated system (every body has generated = true), drop the per-body diamonds and "(generated)" suffixes, and show one legend line, "All bodies generated (builder)". Keep the per-body marking when generated and catalog bodies are mixed.
- [ ] Circumbinary planets: when a body's Hill-host is a star that is itself in a bound pair of comparable mass (mass ratio > 0.1, the planet's orbit > 3× the binary separation), centre its reference circle on the pair's barycenter. Document the rule.
- [ ] Black hole in true scale: disc radius = the shadow radius (≈ 2.6 R_s; cite it, e.g. Bardeen 1973 / the EHT papers) using radiusM as R_s, with the legend still stating that this is an illustration.
- [ ] The placement panel shouldn't cover the selected body: auto-flip it to the opposite corner when the cursor or selection is under it, and collapse it to a compact bar on plates narrower than 560 px.
- [ ] Prefer consuming Body.derived.host (worker-v1.3, landing in parallel; the field may be absent) over the view-side Hill rule when present.
- [ ] tsc, biome and npm run check -- --require-browser pass. Do a visual harness check.
