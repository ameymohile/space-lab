# TASK-0058 "Galaxy collisions" page (#/galaxies)
Assigned. Owner: Claude "galaxypage". Branch task/0058-galaxy-page, worktree .tools/0058-galaxy-page, base 4e0d43b.
**Allowed:** apps/web/src/galaxy/** except engine.ts and worker.ts (TASK-0057 writes those; code against docs/contracts/galaxy-v1.md with a temporary stub, then merge task/0057-galaxy when it has commits), apps/web/src/main.tsx (one ROUTES entry), apps/web/src/ui/LabsNav.tsx (add the "Galaxy collisions" link; it duplicates the route patterns, so keep it in step), apps/web/src/education/** (new entries), tests/e2e/galaxies.mjs plus one smoke line, this file.
## Design
- A Three.js points view of both disks with a play/pause, a time readout in Myr, and presets: "Prograde, in-plane (tidal tails)", "Retrograde (little damage)", "Tilted 45°", and "Milky Way – Andromeda (schematic)" (masses ~1e12 M☉ each, a qualitative first passage in about 4.5 Gyr, cite van der Marel et al. 2012 or a NASA page, labelled schematic). Controls for mass ratio, pericentre, inclinations and particles per disk (≤ 5000). Camera orbit by keyboard and buttons. The model label from the contract is always visible. Art: the particles are tinted by disk of origin (disk 1 / disk 2, not colour alone: also a legend with shapes or patterns, or a toggle that hides one disk). Reduced motion: no autoplay; stepping is manual by button.
- Text alternative: a live summary (separation of the centres, time to/after pericentre, fraction of each disk's particles beyond 2 disk radii, i.e. "tidal debris").
## Acceptance
- [ ] e2e: the page loads, a preset plays, time advances, the debris fraction rises in the prograde preset, keyboard camera, axe clean, no console errors; the nav link works.
- [ ] `node scripts/check.mjs --require-browser` passes.
