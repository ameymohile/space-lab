# Audio: orbital sonification
Space is silent. Sound needs a medium, and the space between planets has almost none, so nothing in Space Lab plays "the sound of a planet". The audio layer is a **sonification**: a fixed, documented mapping from simulated data to tones. In design.md terms it is a representation of **Simulated** state, never an observation. Any UI that turns it on should say so.

Code: `apps/web/src/audio/mapping.ts` (pure, tested in Node), `apps/web/src/audio/sonifier.ts` (Web Audio) and `apps/web/src/audio/cockpit.ts` (the optional cockpit layer, below). UI: `apps/web/src/ui/Sound.tsx`. Test: `node tests/e2e/audio-unit.mjs`.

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
Default **off**; the AudioContext is created on the first `setEnabled(true)`, which should come from a user gesture. Three buses, each with volume (0 to 1) and mute: master, sonification, and ambient (the optional cockpit layer; it starts muted, and unmuting it is the cockpit toggle). Steady tones share 0.4 of full scale, at most 0.12 per voice, with a gentle tilt so high tones do not dominate; a limiter (−6 dB threshold, 20:1) follows the master bus. All changes use `setTargetAtTime` ramps (20 to 150 ms), so no parameter jumps. `update()` reuses preallocated typed arrays and nodes (12 voices) and allocates nothing per call. `dispose()` stops every source, disconnects every node (voices, cockpit, buses, limiter) and closes the context.

## Cockpit ambient layer (art, TASK-0049)
An optional, **artistic** bed for the ambient bus, labelled in the UI "Art: ambient sound, not a measurement." with one line saying space is silent. It reproduces no real spacecraft or space sound; nothing in it is data except that the rumble depth follows the simulated rate.

| Part | Nodes |
|---|---|
| Hum | Looping 4 s brown noise (generated once from a fixed seed, peak-normalised) → 220 Hz low-pass (gain 0.16), plus a 48 Hz sine partial (gain 0.07) |
| Rumble | The same noise → 80 Hz low-pass → a gain of base + swing · sin(2π · 0.11 Hz · t), base = depth / 1.5, swing = base / 2 (never negative), so it peaks at the depth |
| Layer | Sums both at 0.6 while running, 0 while paused, into the ambient bus → master → limiter |

- **Rate map.** depth = 0 when paused (rate ≤ 0 or not finite); otherwise 0.15 + 0.85 · clamp(ln(rate / 1 d/s) / ln(1 Myr/s ÷ 1 d/s), 0, 1). Monotonic, bounded in [0.15, 1] while running, logarithmic (equal rate ratios give equal steps). The UI rates 1, 5, 20, 60 d/s give 0.15, 0.22, 0.28, 0.33; 1 kyr/s gives 0.70, leaving room for TASK-0047 fast time.
- **Ramps.** Layer fade-in τ 0.3 s, pause fade-out τ 0.15 s, depth glide τ 0.4 s, ambient volume τ 50 ms, all `setTargetAtTime`. Unchanged rates schedule nothing. While paused the depth is held, so a resume at the same rate does not swell from zero.
- **Lifecycle.** Built on the first unmute of the ambient bus with a context present, kept until `dispose()`. Toggling it off ramps the ambient bus to 0. `setRate` allocates nothing.
- **UI.** A separate "Cockpit ambience" checkbox (off by default, described by the art note) and a "Cockpit volume" slider (default 50 %). The master bus is on while either layer is on; turning sonification off mutes only the sonification bus. Nothing autoplays, with or without reduced motion; only a click or key press starts it.

## Evidence (2026-12-22)
- TASK-0049: `node tests/e2e/audio-unit.mjs` 12 pass (the 8 below plus 4 cockpit tests on a fake AudioContext: depth silent at pause, monotonic, bounded, logarithmic; layer starts silent, follows rate, fades on pause; dispose stops all sources and disconnects every node, sonifier closes the context; no heap growth over 200k `setRate`). The e2e step "sound: cockpit ambience ..." toggles it with Space, checks the art note via aria-describedby, steps the volume by arrow key and runs axe-core on the Sound panel (0 violations). Offline render in headless Chrome (12 s, sonifier bus defaults ambient 0.5 · master 0.8 · limiter, rates 1 d/s, 60 d/s, 1 kyr/s, paused for 3 s each): no NaN, peak 0.144, largest sample step 0.001, RMS 0.027, 0.030, 0.038, then 1e-5 while paused. Rumble alone (hum muted): RMS 0.0031, 0.0043, 0.0074, tracking the depth. Scratch harness, not committed.
- `node tests/e2e/audio-unit.mjs`: 8 pass. 1 AU circular period within 0.2% of 365.25 d; ratio preservation; loudness bounds; exact pulse counts (10 and 20 orbits for a 2:1 pair, retrograde 10) at 0.5, 40 and 250 day snapshot spacing; restart; heap growth under 4 MB over 200k updates.
- Offline render in headless Chrome (OfflineAudioContext, 8 s, Mercury to Mars at 60 d/s, 30 Hz updates, pause from 4 to 5 s, Mars removed at 6 s): no NaN, peak 0.354, largest sample-to-sample step 0.026 (a smooth signal with these voices may step up to 0.078), RMS about 0.10 to 0.12 while playing and 0.04 during the paused second (fade tail). Not committed; the harness is a scratch script.

## Limits
- The osculating period ignores perturbations by other planets; it is the period the body would have alone with the central body. The pulse follows the real simulated angle, so pulse timing and pitch can disagree slightly in a perturbed system.
- Snapshot timing (about 30 Hz) quantises pulse onsets to about 33 ms.
- With more than 12 orbiting bodies the extras are silent.
