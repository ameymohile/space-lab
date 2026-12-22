# TASK-0004 Inner system plate
Assigned to Codex rendering lead on task/0004-render from commit introducing this file. Depend on apps/web/src/model.ts and HCI direction. Only apps/web/src/scene/ and this file. Exclude UI outside viewport, state and physics. Export named Viewport from scene/Viewport.tsx accepting ViewportProps. Fill sized relative parent. Make positions legible at multiple scales.
- [ ] Original Three.js WebGL2 view, named picking, selected marker, constrained camera rotation/zoom/reset including button alternatives, responsive fit. Handle resize, teardown and unavailable WebGL.
- [ ] Visible Sun, Mercury, Venus, Earth, Mars and optional Nova. Initial circular radius guides centered on Sun when guides enabled. True scale and enhanced markers. No scientific state writes.
- [ ] Pass strict tsc and Biome for owned files. Give orchestration smoke test steps and limits.
