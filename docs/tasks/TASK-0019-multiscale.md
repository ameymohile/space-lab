# TASK-0019 Multi-scale plate for the full Solar System preset
Assigned. Owner: Claude "render3". Branch task/0019-multiscale, worktree .tools/0019-multiscale, base a8921fa.
**Value.** Preset 1 (wasm-v1.2: Sun, Mercury–Neptune, the Moon, Pluto, real vectors) spans 0.0026 au to about 40 au. Inner planets, Neptune and the Earth–Moon pair must all be legible, honestly.
**Allowed:** apps/web/src/scene/**, this file. ViewportProps are frozen. Bodies may be eccentric and inclined: the guides are reference circles of radius orbitM in the reference plane, and Pluto's real inclination will show.
## Acceptance
- [ ] Zoom covers about 0.003 au to 50 au: a wider zoom range on a logarithmic ladder with button steps, plus "Fit all", "Fit inner" and "Fit selected" buttons. Linear distance scale stays the default and must be what is shown. If you add a compressed (log-radial) view, it must be an explicit labelled mode ("Distances compressed, not to scale") and must preserve angular position. A scale bar (au / km) that is always correct for the current zoom.
- [ ] Decluttering: when bodies are within a few px (the Earth–Moon pair at system zoom), collapse their labels into one "Earth + Moon" label. Picking a collapsed label selects the primary, and the inspector picker still reaches everything. Optional: a small magnified inset around the selected body when its satellites are unresolved, labelled with its magnification.
- [ ] Precision: positions are relative to the view center in f64 before Float32 upload (already the pattern). Verify there's no jitter at 40 au with the Moon followed.
- [ ] Works for preset 0 unchanged. tsc and biome pass. Check visually with a throwaway harness feeding an 11-body fake snapshot (rough real distances) and report honestly.
