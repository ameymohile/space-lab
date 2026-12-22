# Project state
Updated 2026-12-22 by the Claude Code orchestrator.

- **Orchestrator:** Claude Code (Opus 5.5). Accepted from Codex on 2026-12-22 at 01:42 EST at the user's direction. See handoffs/2026-12-22-codex-to-claude.md. Codex may contribute or review only through assigned tasks until a recorded handoff back.
- **Milestone:** M0 foundation → M1a inner-system vertical slice.
- **Integration branch:** task/0001-lab (main still holds only the brief commit). Last verified revision: 7076e90.
- **Verified at 7076e90:** `cargo test --workspace` 9/9 pass; renderer draft passes `tsc` and `biome check apps`. Not run: wasm build, browser.

| Task | State | Owner | Branch |
|---|---|---|---|
| 0001 platform/integration | In progress | Claude orchestrator | task/0001-lab |
| 0002 dynamics core | Integrated (review: approve, 2 medium follow-ups) | Codex physics | merged |
| 0003 interaction design | Integrated (spec only; browser evaluation pending) | Codex HCI | merged |
| 0004 renderer | In progress (draft integrated) | Claude "render" | task/0004-render |
| 0005 Wasm adapter + seed data | Assigned | Claude "adapter" | task/0005-adapter |
| 0006 UI shell | Assigned | Claude "ui" | task/0006-ui |
| 0007 runtime + gates | Assigned | Claude "runtime" | task/0007-runtime |

**Next:** integrate 0004–0007, run the end-to-end browser smoke, independent review, then the DESIGN_SYSTEM evaluation protocol.
**Known issues:** review TASK-0002 findings 1 to 2 (momentum-drift normalization is now fixed in wasm-v1; encounter halts are a product limitation until M2). DATA_SOURCES.md is pending (TASK-0005).
