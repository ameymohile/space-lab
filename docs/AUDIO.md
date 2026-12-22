# Audio: orbital sonification
Space is silent. Sound needs a medium, and the space between planets has almost none, so nothing in Space Lab plays "the sound of a planet". The audio layer is a **sonification**: a fixed, documented mapping from simulated data to tones. In design.md terms it is a representation of **Simulated** state, never an observation. Any UI that turns it on should say so.

Code: `apps/web/src/audio/mapping.ts` (pure, tested in Node) and `apps/web/src/audio/sonifier.ts` (Web Audio). Test: `node tests/e2e/audio-unit.mjs`. UI wiring is a later task.

## Mapping
| Data (from each snapshot) | Sound |
|---|---|
| Orbital period T of each body around the central (most massive) body | Sine tone at f = 2^33 / T Hz |
| One completed revolution (angle swept around the central body) | A soft pulse on that body's tone |
| Number of audible bodies | Each tone gets an equal share of a fixed headroom |
| Simulated rate (days per second); 0 = paused | Glide time shortens with rate; pause fades the tones out |

- **Period.** The two-body Kepler period from the current snapshot state: vis-viva gives a = 1 / (2/r − v²/μ) with r and v relative to the central body and μ = G (M + m), then T = 2π √(a³/μ). It is an osculating period, so it moves when mass edits or encounters change an orbit. Unbound or degenerate states (a ≤ 0, r = 0, non-finite) give no tone. G = 6.67430 × 10⁻¹¹ as in SCIENCE.md.
- **Pitch.** Every body is transposed by the same 33 octaves, so frequency ratios equal period ratios exactly. Earth (365.25 d) sounds at about 272 Hz, Mercury at about 1130 Hz, Mars at about 145 Hz. A 2:1 resonance is an octave and 3:2 a fifth, and these sound consonant. Tones outside 40 to 4000 Hz are silenced, never clamped, so no ratio is bent.
- **Pulse.** Counted from the body's actual angle in its orbital plane (normal r × v), unwrapped against the advance expected from the period, so sparse snapshots still count whole turns. Prograde and retrograde orbits both count. Pulses closer than 0.12 s of real time are skipped so fast runs do not buzz.
- **Restart.** A change in body count or time running backwards (every edit restarts the run) resets the orbit counters.

## Levels and safety
Default **off**; the AudioContext is created on the first `setEnabled(true)`, which should come from a user gesture. Three buses, each with volume (0 to 1) and mute: master, sonification, and ambient (reserved for the optional cockpit hum in design.md; nothing feeds it yet and it starts muted). Steady tones share 0.4 of full scale, at most 0.12 per voice, with a gentle tilt so high tones do not dominate; a limiter (−6 dB threshold, 20:1) follows the master bus. All changes use `setTargetAtTime` ramps (20 to 150 ms), so no parameter jumps. `update()` reuses preallocated typed arrays and nodes (12 voices) and allocates nothing per call. `dispose()` stops the oscillators and closes the context.

## Evidence (2026-12-22)
- `node tests/e2e/audio-unit.mjs`: 8 pass. 1 AU circular period within 0.2% of 365.25 d; ratio preservation; loudness bounds; exact pulse counts (10 and 20 orbits for a 2:1 pair, retrograde 10) at 0.5, 40 and 250 day snapshot spacing; restart; heap growth under 4 MB over 200k updates.
- Offline render in headless Chrome (OfflineAudioContext, 8 s, Mercury to Mars at 60 d/s, 30 Hz updates, pause from 4 to 5 s, Mars removed at 6 s): no NaN, peak 0.354, largest sample-to-sample step 0.026 (a smooth signal with these voices may step up to 0.078), RMS about 0.10 to 0.12 while playing and 0.04 during the paused second (fade tail). Not committed; the harness is a scratch script.

## Limits
- The osculating period ignores perturbations by other planets; it is the period the body would have alone with the central body. The pulse follows the real simulated angle, so pulse timing and pitch can disagree slightly in a perturbed system.
- Snapshot timing (about 30 Hz) quantises pulse onsets to about 33 ms.
- With more than 12 orbiting bodies the extras are silent.
