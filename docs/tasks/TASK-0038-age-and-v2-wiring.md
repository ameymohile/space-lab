# TASK-0038 Star age UI + scenario v2 save and replay
Assigned. Owner: Claude "wiring". Branch task/0038-wiring, worktree .tools/0038-wiring, base 2082b9f.
**Allowed:** apps/web/src/sim/**, apps/web/src/model.ts (Body age fields), apps/web/src/ui/**, apps/web/src/App.tsx, apps/web/src/styles.css (a marked block), apps/web/src/persistence/scenario.ts (the setStarAge edit only), apps/web/src/education/** (one entry: stellar ageing and end states), tests/e2e/** (new modules plus wiring), this file.
**Not allowed:** apps/web/src/scene/** (TASK-0039 owns it).
## Acceptance
- [ ] worker-v1.5 implemented, with unit tests.
- [ ] Inspector star section: an "Age" control for generated stars (a slider plus a numeric field in Gyr, 0 to t_MS, applied on commit rather than on every slider tick, because each change rebuilds the run). It says that changing age restarts the run, shows t_MS, and shows the end state as "Likely end: white dwarf (approximation; Heger et al. 2003, Doherty et al. 2015)". It is disabled for the Sun and black holes, with the reason. The provenance tag shows "Evolved (Hurley et al. 2000)". Out-of-range L (e.g. merged 160 M☉ star): "outside the model's mass range".
- [ ] Scenario v2 end to end: the edit log records builder edits, setStarAge, and loadPreset 2; the Library saves with recipeFromHistory (version 2); replay supports every v2 edit, including addBody followed by setState (placed bodies); view.overlays saves and restores (read the overlay toggle state from the Viewport via a prop/callback; coordinate by adding optional `overlays` / `onOverlaysChange` props to ViewportProps in model.ts. TASK-0039 will consume them in scene/ — if the Viewport currently owns the toggles internally, leave a TODO in the task file and save only what you can read).
- [ ] Transport status during the "Add another body to run" refusal says that instead of the generic halt text.
- [ ] e2e: age a star and see L change and the run restart; save a built system from Empty space, reload, restore, same bodies by name; axe clean.
- [ ] `node scripts/check.mjs --require-browser` passes.
