# Space Lab — Design

## Intent
An educational space game: build your own solar system and explore the universe, with realistic physics, sound, and the actual science explained alongside what you see. Prior art: Universe Sandbox (simulation sandbox) and SpaceEngine (exploration). The gap this fills is combining building, physically correct consequences, and guided learning in one experience.

## Goals
- Realistic physics in real units; every fact tagged **Observed**, **Simulated**, or **Hypothetical**.
- Learning built into play ("what if?" experiments, info cards with a one-line "why" on every number).
- Grow outward in scale, one layer at a time — each scale gets its own physics model.

## Non-goals (for v1)
- Planetary surface exploration, galaxy-scale simulation, multiplayer.

## Anti-goals
- Fake "space sounds" presented as real (space is silent; sound must be sonification or physically justified).
- Science that is wrong or unlabeled speculation.

## Stack
Browser game: TypeScript + Three.js, Vite. Runs anywhere, easy to share.

## v1: Solar System Lab
- **Start:** "Our Solar System" (real NASA/JPL data) or "Empty space".
- **Build:** place a star by type (red dwarf, Sun-like, blue giant — mass/luminosity/temperature from real relations). Add planets: real ones (Mercury–Neptune, major moons) or archetype presets (hot Jupiter, super-Earth, mini-Neptune, ice giant). Drop + drag to set velocity; show predicted orbit and "circular orbit" snap.
- **Physics:** full N-body gravity in SI units, symplectic integrator (velocity Verlet / leapfrog to start; adaptive or higher-order for close encounters) so orbits stay stable over millions of simulated years. Time slider: real-time up to ~1 Myr/s. Collisions merge bodies conserving momentum. Show energy drift as a debug check.
- **Learning:** click any body for an info card — mass, radius, orbital period, eccentricity, equilibrium temperature, habitable zone status — each with a one-line explanation. "What if?" experiments: replace the Sun with an equal-mass black hole (orbits unchanged, heat gone); double Jupiter's mass; remove Jupiter; add a rogue planet.
- **Sound (Web Audio):** silence by default in space view; sonification mode where each orbit is a tone tied to its period (resonances become chords); optional cockpit layer (hum/rumble).

## Later layers (in order)
1. Stellar evolution: birth, main sequence, red giant, death — supernova, white dwarf, neutron star, black hole, by initial mass.
2. Nearby stars from real catalogs (e.g. HYG / Gaia).
3. Black hole up close: gravitational lensing, time dilation, tidal stretching.
4. Milky Way and other galaxies (galaxy collisions as a separate model).
5. Wormholes — clearly labeled Hypothetical.

## Open to the builder
Project structure, UI library choices, exact integrator details, art style.
