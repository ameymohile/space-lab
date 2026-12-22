# Project state
Updated 2026-12-22 ~02:30 EST by the Claude Code orchestrator.

- **Orchestrator:** Claude Code (Opus 5.5), accepted from Codex at 01:42 (handoffs/2026-12-22-codex-to-claude.md). Codex runs as a CLI contributor and reviewer via `.tools/logs/run-codex.sh <id> <worktree> <taskfile>`. Logs go to .tools/logs/.
- **Milestone:** M1a inner-system vertical slice is **integrated and gate-green**, with its independent review in progress. M1b has started.
- **Integration branch:** task/0001-lab. main still holds only the brief.
- **Last verified:** cf37ab0, `node scripts/check.mjs` gave 10/10 PASS: fmt, clippy, cargo test, tsc, biome, worker unit, wasm build, ABI against the real wasm, vite build, and the Chrome e2e smoke (axe 0 serious/critical).
- **Run it:** `npm run dev` (builds the wasm, then Vite). Full gates: `npm run check`.

| Task | State | Owner |
|---|---|---|
| 0002 core dynamics / 0008 hardening (RK4 ref, 1000-yr drift) | Integrated | Codex |
| 0003 interaction spec | Integrated | Codex HCI |
| 0004 renderer | Integrated | Codex draft + Claude |
| 0005 Wasm adapter + cited seed data | Integrated | Claude |
| 0006 UI shell | Integrated | Claude |
| 0007 worker runtime + gates + e2e | Integrated | Claude |
| 0009 education content (data only, not yet rendered) | Integrated | Codex |
| 0010 history trails + follow camera | In progress | Claude "render2" |
| 0011 JPL Horizons epoch preset (wasm-v1.2) | In progress | Codex |
| 0012 scenarios: schema, validation, IndexedDB | In progress | Codex |
| 0013 independent M1a review | In progress | Codex |

**Next (in order):** resolve M1a review findings. Then UI: preset picker (wasm-v1.2), education panel using apps/web/src/education, save/load UI over 0012. Then M2 builder: empty scene, star types from mass–luminosity relations, planet archetype templates, undo/redo, collision merging (this needs a core contract change). Then M3 thermal/habitable zone, then sonification.
**Known issues:** TASK-0002 finding 2 (encounters halt the run) remains until merging lands. The e2e test depends on UI copy ("N simulated days", the "Bodies" legend). vite.config.ts isn't typechecked.
