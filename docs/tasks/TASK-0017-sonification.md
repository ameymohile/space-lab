# TASK-0017 Orbital sonification (Web Audio)
Assigned. Owner: Claude "audio". Branch task/0017-audio, worktree .tools/0017-audio, base 49e88e7.
**Value.** Hear orbital periods and resonances. Honest about silence in space.
**Allowed:** apps/web/src/audio/** (new), docs/AUDIO.md, this file. No UI wiring (a later task).
## Acceptance
- [ ] `createSonifier()`: an AudioContext created lazily on user gesture. Master, sonification and ambient gain buses, each with volume and mute. Default **off**.
- [ ] Mapping (documented as sonification, not sound): each planet gets a tone whose pitch is derived from its *current simulated* orbital period (the period tracked from the snapshot angle around the Sun, or from Kepler's law using the snapshot state; state which), transposed by a fixed number of octaves into the audible range so the period ratios are preserved, plus a soft pulse once per simulated orbit. Then 1:1 resonances sound consonant. Clamp loudness, smooth parameter changes, no clicks; respect the rate (simulated days per second).
- [ ] `update(snapshot, daysPerS)` is cheap (no allocation per call), and `dispose()` closes the context.
- [ ] The pure mapping functions are unit-testable in node (a tests/e2e/audio-unit.mjs using the tests/e2e/ts-hooks.mjs loader pattern from TASK-0007). AUDIO.md explains that space is silent and this is a data-to-sound mapping.
- [ ] Pass tsc and biome.
