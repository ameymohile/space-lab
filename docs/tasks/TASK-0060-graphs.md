# TASK-0060 Graphs over time in the Solar system lab (ROADMAP M6 "graphs")
Assigned. Owner: Claude "graphs". Branch task/0060-graphs, worktree .tools/0060-graphs, base 9eb2486.
**Allowed:** apps/web/src/ui/Graphs.tsx (new), ui/graphData.ts (new, pure), App.tsx (mount plus a section-index link only), styles.css (a marked block), apps/web/src/education/** (one entry: reading orbital-element graphs), tests/e2e/graphs.mjs plus graphs-unit tests (one gate line in check.mjs), one smoke line, this file. TASK-0061 is adding a first-visit tour in parallel; keep the App.tsx edits minimal.
## Spec
- A "Graphs" section (collapsible) for the selected body: osculating semi-major axis, eccentricity, distance from its host, and the system's |ΔE/E₀| on a log axis. Data comes from the snapshots the UI already receives: a ring buffer sampled at most 4 Hz of wall time, capped at 2000 points per series, cleared on any rebuild (edit, Reset, load), annotated with merges and with step-size changes from fast time. SVG with real axes, units and tick labels; lines told apart by dash pattern, not colour alone; a hover/focus readout; a "Show as table" alternative with the last 50 samples; a CSV download (local, no network). Labelled "Simulated values (osculating elements; the Moon makes Earth's a wobble — that is physics, not noise)" where relevant.
- No per-frame allocations in the hot path: preallocated Float64Array ring buffers.
## Acceptance
- [ ] Unit tests for the ring buffer and the axis/tick generation (nice ticks, log axis).
- [ ] e2e: play for a few seconds, the graph has points, the table matches, CSV downloads with a header, an edit clears it, keyboard-only use, axe clean.
- [ ] `node scripts/check.mjs --require-browser` passes.
