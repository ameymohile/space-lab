# Navigation
Start at STATUS.md and tasks/ for ownership. The orchestrator maintains ARCHITECTURE.md, contracts/ (v1 core API, wasm-v1 ABI, worker-v1 messages), decisions/, ROADMAP.md, reviews/ and handoffs/. Read design.md for the preserved user brief. SCIENCE.md is owned by simulation, DATA_SOURCES.md by data (TASK-0005), DESIGN_SYSTEM.md by HCI. See COLLABORATION.md for review and coordination.

## Map (updated by the orchestrator, 2026-12-22)
- Experiences: Solar system lab (#/), Black hole lab (#/relativity), Life of a star (#/stars-life), Nearby stars (#/stars), Galaxy collisions (#/galaxies), Wormholes, hypothetical (#/wormhole). Routes are in apps/web/src/main.tsx (ROUTES); the navigation is in ui/LabsNav.tsx.
- Contracts: contracts/wasm-v1.md (v1.1–v1.13), worker-v1.md (v1.1–v1.7), scenario-v1.md and scenario-v2.md, v2-core-merging.md, relativity-ui-v1.md, galaxy-v1.md.
- Models: models/ASTRO_MODELS.md (stars, evolution, tides, overlays), models/RELATIVITY.md (SR, Schwarzschild, wormholes), models/GALAXY.md, models/CATALOGS.md (nearby stars). Physics validation: SCIENCE.md (including fast time). Data provenance: DATA_SOURCES.md.
- Quality: PERFORMANCE.md (budget and measurements), AUDIO.md, DESIGN_SYSTEM.md, EDUCATION.md; reviews/ (M1a, HCI-M1a, HCI-M1b, STATE-M1c, and the Codex cross-reviews when they land).
- Decisions: ADR-0001 local-first, ADR-0002 scalar Wasm ABI, ADR-0003 relativity rendering.
