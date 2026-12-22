# TASK-0035 Scenario v2 for builder bodies
Assigned. Owner: Claude "scenario2". Branch task/0035-scenario-v2, worktree .tools/0035-scenario-v2, base e335db2.
**Allowed:** apps/web/src/persistence/**, docs/contracts/scenario-v2.md (new draft), persistence unit tests, this file. Not ui/ or App.tsx: replay wiring is a later task.
## Spec
- Version 2 adds `preset` 2 (Empty space) and edits mirroring worker-v1.3: addStar, addCompanion, addBody and setState, with exactly the fields of the worker requests (read apps/web/src/sim/protocol.ts and docs/contracts/worker-v1.md). Bodies are referred to by name, as in v1. Builder-created names must be stable on replay: document how (the engine names them deterministically; verify in crates/simulation-wasm).
- v1 recipes still decode, upgraded in memory to v2. The encoder always writes v2. Strict validation rejects unknown keys, non-finite numbers, more than 64 edits, and names over 64 characters. Optional `view.overlays` = { hz, roche, lagrange } booleans (worker-v1.4).
- Export a pure `recipeFromHistory` helper (or extend the existing one), so the UI can build a v2 recipe from the edit log.
## Acceptance
- [ ] Unit tests: round trip, v1 upgrade, every rejection, and a recipe for a builder system from Empty space.
- [ ] persistence-unit gate, tsc and biome pass.
