# TASK-0009 Integrated education content v1
Assigned. Owner: **Codex** contributor "content" (astronomical data and education lead role). Supervisor: Claude orchestrator. Branch task/0009-education, worktree .tools/0009-education, base ea8769f.
**Value.** Every body and phenomenon in the M1a slice explains what it is, why its numbers matter, and what is established vs approximated, at beginner and advanced depth.
**Allowed paths.** apps/web/src/education/** (new: typed content data plus pure helpers, no React), docs/EDUCATION.md (the content style guide and sourcing policy), this file.
**Excluded.** UI components (TASK-0006 will render this later through the API you define), Rust, other TS.
## Acceptance
- [ ] `education/types.ts`: `Classification = "observed" | "established-theory" | "approximation" | "generated" | "hypothetical" | "artistic"`; `Source = { title, publisher, url, accessed? }`; `Entry = { id, title, beginner, advanced, equations?: { tex: string; plain: string; meaning: string }[], established: string[], limitations: string[], classification, sources: Source[] }`.
- [ ] Entries for: Sun, Mercury, Venus, Earth, Mars, generated planet (Nova), Newtonian gravity, the velocity Verlet integrator, circular orbital speed, Kepler's third law, orbital period, escape speed, barycenter, energy/momentum/angular-momentum conservation as a numerical check, synthetic starting phases, true scale vs enhanced markers, the habitable zone (concept only; flag it as a future model).
- [ ] Short "why this number matters" strings for each inspector value (mass, radius, distance from the Sun, speed, period, energy drift) in `education/fieldHelp.ts`.
- [ ] Only state facts you are confident are standard textbook or agency-published. Cite NASA/JPL/ESA or standard references by stable URL. If you can't verify a figure, leave the number out rather than guess. No speculative claims presented as fact.
- [ ] `npx tsc -p tsconfig.json` and `npx biome check apps/web/src/education` pass (node_modules resolves from the parent repo).
