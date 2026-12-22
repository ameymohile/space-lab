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
| 0011 JPL Horizons epoch preset (wasm-v1.2) | In progress | Codex |
| 0012 scenarios: schema, validation, IndexedDB | In progress | Codex |
| 0013 independent M1a review | Done: request changes (3 High, 6 Med, 3 Low); see reviews/M1a.md | Codex |
| 0006/0007 review remediation | In progress | original Claude authors |
| 0010 trails, 0014 Learn panel, 0015 core merging, 0017 sonification | Integrated | Claude / Codex |
| 0016 astro models crate | In progress | Codex |
| 0018 HCI evaluation | In progress | Claude |
| 0019 multi-scale plate | In progress | Claude |
| 0020 encounter substeps | In progress | Codex |

**Next (in order):** resolve M1a review findings. Then UI: preset picker (wasm-v1.2), education panel using apps/web/src/education, save/load UI over 0012. Then M2 builder: empty scene, star types from mass–luminosity relations, planet archetype templates, undo/redo, collision merging (this needs a core contract change). Then M3 thermal/habitable zone, then sonification.
**Known issues:** TASK-0002 finding 2 (encounters halt the run) remains until merging lands. The e2e test depends on UI copy ("N simulated days", the "Bodies" legend). vite.config.ts isn't typechecked.

**Deferred review items:** M1a #4 (Nova radius on edit), adapter, after TASK-0011 merges. M1a #13: preset end-to-end wiring after TASK-0011.

**02:06 EST: Codex usage limit reached (resets about 06:06).** The partial Codex work on 0011, 0012 and 0016 is preserved as WIP commits. Claude agents are finishing 0011, 0012, 0016 and 0020. After the reset, use Codex for the cross-reviews. TASK-0018 HCI evaluation is merged (reviews/HCI-M1a.md; F1–F7 go to the UI owner).
