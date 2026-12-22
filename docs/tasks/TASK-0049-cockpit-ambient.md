# TASK-0049 Optional cockpit ambient layer (brief v1 Sound)
Assigned. Owner: Claude "cockpit". Branch task/0049-cockpit, worktree .tools/0049-cockpit, base 248bd84.
**Allowed:** apps/web/src/audio/**, apps/web/src/ui/Sound.tsx, tests/e2e/audio-unit.mjs (extend), the sound e2e module (extend), docs/AUDIO.md, this file. Not App.tsx, useSim.ts or styles.css (others are editing them). If Sound.tsx needs props App doesn't pass yet, write the exact App patch into this file.
## Spec
- Fill the reserved ambient bus with a procedural "cockpit" layer: a low hum (filtered noise plus a soft 40–60 Hz partial) with a slow rumble whose depth follows the simulation rate (a logarithmic map; silence when paused). No samples or assets, Web Audio nodes only. It is labelled in the UI as "Art: ambient sound, not a measurement" (space is silent; say so in one line).
- Off by default and separately toggled. Its own volume. It respects the existing master bus, limiter and ramps. No allocations per update. Under prefers-reduced-motion, keep it allowed but never autoplay.
## Acceptance
- [ ] audio-unit tests for the mapping (rate → rumble depth, monotonic, bounded, silent at pause) and node graph lifecycle (dispose closes everything) with the existing fake AudioContext.
- [ ] The sound e2e toggles the cockpit layer by keyboard. Axe clean.
- [ ] `node scripts/check.mjs --require-browser` passes.
