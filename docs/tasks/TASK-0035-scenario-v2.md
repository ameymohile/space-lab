# TASK-0035 Scenario v2 for builder bodies
Assigned. Owner: Claude "scenario2". Branch task/0035-scenario-v2, worktree .tools/0035-scenario-v2, base e335db2.
**Allowed:** apps/web/src/persistence/**, docs/contracts/scenario-v2.md (new draft), persistence unit tests, this file. Not ui/ or App.tsx: replay wiring is a later task.
## Spec
- Version 2 adds `preset` 2 (Empty space) and edits mirroring worker-v1.3: addStar, addCompanion, addBody and setState, with exactly the fields of the worker requests (read apps/web/src/sim/protocol.ts and docs/contracts/worker-v1.md). Bodies are referred to by name, as in v1. Builder-created names must be stable on replay: document how (the engine names them deterministically; verify in crates/simulation-wasm).
- v1 recipes still decode, upgraded in memory to v2. The encoder always writes v2. Strict validation rejects unknown keys, non-finite numbers, more than 64 edits, and names over 64 characters. Optional `view.overlays` = { hz, roche, lagrange } booleans (worker-v1.4).
- Export a pure `recipeFromHistory` helper (or extend the existing one), so the UI can build a v2 recipe from the edit log.
## Acceptance
- [x] Unit tests: round trip, v1 upgrade, every rejection, and a recipe for a builder system from Empty space.
- [ ] persistence-unit gate, tsc and biome pass. persistence-unit (20/20) and biome pass. tsc is BLOCKED by one out-of-scope error, described below.

## Result (scenario2, 2026-12-22)
- `scenario.ts` now handles v2: preset 2, the builder edits addStar, addCompanion, addBody and setState (worker fields minus `id`, with `host` and `name` instead of indices), optional `view.overlays` with all three booleans, a 64-code-point limit on body names, and a 16-body cap. It also adds `recipeFromHistory`, `builderName` and `TEMPLATE_BASE_NAMES`. v1 files decode, are held to the v1 subset and are upgraded to version 2. The encoder always writes 2. The draft contract is docs/contracts/scenario-v2.md.
- Builder names follow lab.rs `label`: `"<base> n"` with the smallest free n. The test checks the template list against lab.rs.
- **Blocker (tsc):** `ui/Library.tsx:75` maps `describeEdit(edit: Edit)` over `Scenario.edits`, which are now `ScenarioEdit[]`. The fix is in `ui/replay.ts`, which this task may not touch: widen `describeEdit` to `ScenarioEdit` and add 4 cases. I tried that patch and then reverted it. With it, tsc passes. The orchestrator should apply it or assign it.
- Open: `ui/replay.ts` cannot yet run builder edits; that wiring is a later task. `Library.tsx` still writes `version: 1`, which is accepted and upgraded.
