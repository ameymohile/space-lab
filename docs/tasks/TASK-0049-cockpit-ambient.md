# TASK-0049 Optional cockpit ambient layer (brief v1 Sound)
Done, awaiting review. Owner: Claude "cockpit". Branch task/0049-cockpit, worktree .tools/0049-cockpit, base 248bd84.
**Allowed:** apps/web/src/audio/**, apps/web/src/ui/Sound.tsx, tests/e2e/audio-unit.mjs (extend), the sound e2e module (extend), docs/AUDIO.md, this file. Not App.tsx, useSim.ts or styles.css (others are editing them). If Sound.tsx needs props App doesn't pass yet, write the exact App patch into this file.
## Spec
- Fill the reserved ambient bus with a procedural "cockpit" layer: a low hum (filtered noise plus a soft 40–60 Hz partial) with a slow rumble whose depth follows the simulation rate (a logarithmic map; silence when paused). No samples or assets, Web Audio nodes only. It is labelled in the UI as "Art: ambient sound, not a measurement" (space is silent; say so in one line).
- Off by default and separately toggled. Its own volume. It respects the existing master bus, limiter and ramps. No allocations per update. Under prefers-reduced-motion, keep it allowed but never autoplay.
## Acceptance
- [x] audio-unit tests for the mapping (rate → rumble depth, monotonic, bounded, silent at pause) and node graph lifecycle (dispose closes everything) with the existing fake AudioContext.
- [x] The sound e2e toggles the cockpit layer by keyboard. Axe clean.
- [x] `node scripts/check.mjs --require-browser` passes.

## Result (2026-12-22)
- `apps/web/src/audio/cockpit.ts`: pure `rumbleDepth` / `cockpitLevel` and `createCockpitLayer` (brown-noise hum through 220 Hz low-pass, 48 Hz sine partial, 80 Hz rumble whose gain = depth-scaled base plus a 0.11 Hz swell). Mapping and levels in docs/AUDIO.md.
- `sonifier.ts`: the ambient bus feeds the layer, built on first unmute; `update()` feeds the rate; `dispose()` now also disconnects voices, buses and the limiter.
- `Sound.tsx`: separate "Cockpit ambience" checkbox described by "Art: ambient sound, not a measurement. Space is silent; ...", "Cockpit volume" slider (50 %). Master is on while either layer is on. No App patch needed: the existing `snapshot`, `running`, `rate`, `announce` props suffice.
- Tests: 4 new audio-unit tests with a fake AudioContext written in audio-unit.mjs (there was none before); one new e2e step in tests/e2e/library.mjs (keyboard toggle, aria-describedby note, arrow-key volume, axe on the Sound panel).
- Gate: `node scripts/check.mjs --require-browser` 15 passed, 0 failed, 0 skipped.
- Open: the rumble sits below 80 Hz, so laptop speakers reproduce mostly the hum and swell; headphones show the depth change. No persistence of the cockpit toggle (sound settings are not persisted today).
