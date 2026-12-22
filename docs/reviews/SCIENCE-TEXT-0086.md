# SCIENCE-TEXT-0086: learner-facing science text audit

Task: TASK-0086 (review only, no product code changed). Base 56a237a, worktree `.tools/0086-science-text`, reviewer Claude "scitext", 2026-12-22.

Scope: every Learn entry in `apps/web/src/education/**`, the field hints, the tour, the experiment cards, and the page intros, labels and hints in `apps/web/src/{relativity,stellar,stars,galaxy,wormhole,ui}/**`. I checked each claim for correctness, sourcing and provenance class, and against `docs/SCIENCE.md`, `docs/DATA_SOURCES.md`, `docs/models/*.md` and `docs/contracts/wasm-v1.md`. Wherever the text states a number the engine computes, I checked it against `apps/web/public/lab.wasm` in Node (raw exports: `astro_ms`, `astro_end_state`, `astro_end_range`, `rel_*`, `kerr_*`, `lab_load_preset`, `lab_derived`, `lab_hz_edges`). The scratch scripts are not committed.

Severity: **High** means a statement presented as fact (or as "established") that contradicts what the engine does. **Medium** means a wrong or outdated statement about the engine or the science that a learner can easily hit, or a conflict with the lab's own computed values. **Low** means imprecise, dated or a minor wording issue.

Counts: High 1, Medium 6, Low 7.

## High

### H1. "Each step spans the same amount of simulated time" is false since fast time
- `apps/web/src/education/model.ts:22` (an "established" bullet): "Playback rate changes how many steps the lab takes per real second. Each step spans the same amount of simulated time."
- The problem: since TASK-0047 (wasm-v1.10, worker-v1.7) the worker picks the external step h from 1 h, 6 h, 1 d, 5 d or 30 d according to the rate, and the readout says so (`ui/Readout.tsx:238-240`). A larger h raises the energy error roughly as h² (SCIENCE.md, "Measured energy drift at large h": 30 d gives 4.8e-5 against 5.4e-8 at 1 d for the giants). The bullet is labelled as an established fact, and the engine contradicts it.
- Corrected statement: "Playback rate sets how much simulated time passes each real second. Up to about 10 years per second the lab takes more 1-hour steps. At faster rates it takes longer steps (up to 30 days), which trades accuracy for speed. The Step size readout and the energy drift show the cost."
- Source: `docs/SCIENCE.md` "Fast time (TASK-0047)" and its measured tables. `ui/Readout.tsx:238`.

## Medium

### M1. The Velocity Verlet entry and the substep entry still describe a fixed one-hour step
- `apps/web/src/education/model.ts:10`: "The lab estimates an orbit one hour at a time…"
- `apps/web/src/education/simulation.ts:53`: "Each hour is halved… The finest substep is one 4096th of an hour, about 0.88 s… the substeps always add up to exactly one hour."
- `apps/web/src/education/simulation.ts:59`: "A pair still unresolved at the finest substep without touching stops the run…"
- The problem: these are true only at h = 3600 s. At fast rates the interval is h (up to 30 d), so the finest substep is h/4096 (633 s at 30 d). An ENCOUNTER at h > 1 h makes the worker retry at the next lower rung and keep that h for 10 s. Only an ENCOUNTER at 3600 s halts the run.
- Corrected statement: "The lab advances in fixed steps of 1 hour, or longer at fast playback rates (up to 30 days). Each step is halved repeatedly wherever… The finest substep is 1/4096 of the step: 0.88 s for a 1-hour step and about 10.5 min for a 30-day step. The substeps always add up to exactly one step. If a pass needs more than 12 halvings, the lab first falls back to a shorter step. Only at 1-hour steps does it stop with a close-encounter warning."
- Source: `docs/SCIENCE.md` "Encounter substepping" and "Fast time".

### M2. The osculating-orbit host rule in the text is not the rule the engine uses
- `apps/web/src/education/simulation.ts:104`: "The lab picks as host the body pulling hardest on the planet…"
- `apps/web/src/education/simulation.ts:117`: "…for a moon, the chosen host can switch, which makes the elements jump."
- The problem: wasm-v1.5 replaced the largest-acceleration rule with a Hill-sphere rule. The host is the least massive more-massive body whose Hill sphere contains the body, and otherwise the dominant body (`docs/models/ASTRO_MODELS.md:112`, `docs/contracts/wasm-v1.md:93`). In lab.wasm, preset 1 gives the Moon host = Earth (index 3) with a = 0.0026 au. Under "pulling hardest", the Moon's host would be the Sun (the Sun pulls on the Moon about 2.2 times harder than Earth does). A moon well inside its planet's Hill sphere does not switch hosts. Hosts switch mainly when a body crosses a Hill-sphere boundary, for example in a close pass or around a binary. Two stale code comments repeat the old rule: `docs/contracts/wasm-v1.md:75` and `apps/web/src/scene/scale.ts:83`.
- Corrected statement: "The host is the least massive body that is heavier than the planet and whose Hill sphere (the region where its gravity dominates over its own host's) contains the planet. If no such body exists, the host is the most massive body. For the Moon this is Earth." Limitation: "The host can switch when a body crosses a Hill-sphere boundary, for example during a close pass or in a binary star, which makes the elements jump."
- Source: `docs/models/ASTRO_MODELS.md` table row "0 host". lab.wasm `lab_derived(i, 0)` on preset 1.

### M3. The stellar-ageing entry quotes remnant boundaries that differ from the engine's
- `apps/web/src/education/stars.ts:26`: "below about 8 solar masses a white dwarf, around 8–10 either…, then neutron stars, and above roughly 20–25 a neutron star or a black hole."
- The problem: the engine (`astro_end_state`, `astro_end_range`) uses WD below 7, WD-or-NS for 7–10, NS for 10–15, and NS-or-BH from 15 M☉. lab.wasm returns state 1 at 7.00, 2 at 7.01, 3 at 10.01 and 4 at 15.01 M☉. A 17 M☉ star therefore shows "neutron star or black hole" in the inspector while the Learn text implies "neutron star". The sister entry `education/stellar.ts:50` and `stellar/stages.ts:109` already say 7–10 and 15–25.
- Corrected statement: "…below about 7 solar masses a white dwarf, 7–10 either a white dwarf or a neutron star, 10–15 a neutron star, and from 15 a neutron star or a black hole (black holes begin somewhere between 15 and 25)."
- Source: `crates/astro-models/src/evolution.rs:448-452`. `docs/models/ASTRO_MODELS.md:88-94` (Smartt 2009, Heger et al. 2003, Doherty et al. 2015, Sukhbold et al. 2016).

### M4. Textbook lifetimes sit next to the lab's own model and disagree with it
- `apps/web/src/education/stars.ts:56`: "…about 9 billion for one of 1.1 solar masses."
- `apps/web/src/education/stars.ts:106`: "A main-sequence star of class F0 and about 1.7 solar masses lasts about 2.7 billion years."
- The problem: both numbers match the OpenStax Astronomy 2e Table 22.1 (the cited `stellarLifetimes`), so they are sourced. However, the same page invites learners to read t_MS from the model, and lab.wasm gives t_MS(1.1 M☉) = 7.69 Gyr and t_MS(1.7 M☉) = 1.87 Gyr at Z = 0.02. Also, at 1.7 M☉ the zero-age fit gives T_eff = 7893 K, which the lab's own bins (`stars.ts:159`) call class A, not F0. The entry at `stars.ts:28` says "in this model" for 1 and 2 M☉, but these two bullets do not say where their numbers come from.
- Corrected statement: label the source, and give the model value next to it. For example: "OpenStax's table gives about 9 billion years for 1.1 M☉. This lab's Hurley et al. model gives 7.7 billion. Published lifetimes differ by tens of percent with the stellar models used." The same pattern applies to F0: "2.7 Gyr (OpenStax), 1.9 Gyr in this model."
- Source: OpenStax Astronomy 2e §22.1, Table 22.1. lab.wasm `astro_ms(m, 0.02, 0, 4)` and `astro_ms(m, 0.02, 0, 2)`.

### M5. The Milky Way–Andromeda merger is stated as expected, but a 2025 study finds it uncertain
- `apps/web/src/education/galaxy.ts:38`: "…the two galaxies are expected to pass close to each other in about 4 billion years and to merge into one galaxy about 2 billion years later."
- `apps/web/src/education/galaxy.ts:43` (established): "Van der Marel et al. (2012) predict… a merger in about 5.9 Gyr."
- `apps/web/src/galaxy/GalaxyPage.tsx:478-480`: "Real galaxies slow each other down (dynamical friction) and merge."
- The problem: the attribution in `galaxy.ts:43` is correct (van der Marel et al. 2012: 3.87 and 5.86 Gyr). The beginner text, however, presents the merger as the expected outcome. Sawala et al. (2025, Nature Astronomy 9, "No certainty of a Milky Way–Andromeda collision") used Gaia and HST proper motions and included M33 and the LMC. They find only about a 50% chance of a merger within 10 Gyr, and a direct-hit scenario like the 2012 one is now a minority outcome. A newer preprint (arXiv:2603.22863) argues for about 90%, so the question is open. The GalaxyPage hint says categorically that real galaxies merge.
- Corrected statement: "Hubble measurements from 2012 suggested a close pass in about 4 billion years and a merger about 2 billion years later. A 2025 study that also included M33 and the Large Magellanic Cloud found roughly even odds of a merger within the next 10 billion years. The outcome depends on Andromeda's sideways motion, which is still uncertain." For GalaxyPage: "Real galaxies slow each other down (dynamical friction) and often merge."
- Source: Sawala, T. et al. 2025, Nature Astronomy, DOI 10.1038/s41550-025-02563-1, arXiv:2408.00064. ESA/Hubble release heic2508 (2 June 2025).

### M6. Tour: "they never change the physics" hides the step-size trade-off
- `apps/web/src/ui/Tour.tsx:83`: "The rate choices set how much simulated time passes each real second; they never change the physics."
- The problem: the physical model is unchanged, but faster rates use longer steps and so larger numerical error (H1). A first-time user will reasonably read "never change the physics" as "never change the result", which is false.
- Corrected statement: "The rate sets how much simulated time passes each real second. Fast rates take longer steps, which are less accurate; the Step size and energy drift readouts show the cost."
- Source: `docs/SCIENCE.md` "Fast time": "Larger steps trade accuracy for speed".

## Low

### L1. Earth entry: "The sandbox omits the Moon… without a calendar date"
- `apps/web/src/education/bodies.ts:92`. This is true of preset 0 only. The same entry is shown in the Solar System (JPL Horizons) preset, which has a Moon and an epoch (JD 2461041.5, `lab_epoch_jd_tdb`). Corrected: "In the Inner System preset the Moon and Earth's spin are omitted and time starts at zero with no date. The Solar System preset includes the Moon and starts at 1 January 2026 TDB." Source: `docs/DATA_SOURCES.md` presets 0 and 1.

### L2. Hot Jupiters: "as little as 18 hours"
- `apps/web/src/education/planets.ts:54`. This matches NASA's Gas Giant page, but it is dated. TOI-2109b orbits in 0.672 d, about 16 h. Corrected: "Some hot Jupiters circle their stars in less than a day; TOI-2109b takes about 16 hours." Source: Wong et al. 2021, AJ 162, 256, arXiv:2111.12074.

### L3. Ceres "holds about 25% of the belt's mass"
- `apps/web/src/education/planets.ts:100`. This matches NASA's Ceres page, but current ephemeris masses give more. Ceres is 9.38 × 10²⁰ kg (Dawn), and Pitjeva & Pitjev (2018) give a belt total of 4.008 × 10⁻⁴ M⊕ = 2.39 × 10²¹ kg, so Ceres is about 39%. Corrected: "…holds roughly a third of the belt's mass (estimates range from 25% to about 40%)." Source: Pitjeva & Pitjev 2018, Celest. Mech. Dyn. Astron. 130, 57, arXiv:1811.05191.

### L4. Red dwarfs: "some may live longer than the current age of the universe"
- `apps/web/src/education/stars.ts:89`. This understates the point and conflicts with the lab's own model. Every red dwarf (≤ ~0.6 M☉) has t_MS far above 13.8 Gyr, and in this model every star below 0.9434 M☉ does (lab.wasm; 0.2 M☉ gives 914 Gyr). Corrected: "Red dwarfs burn so slowly that every one ever formed is still on the main sequence; their lifetimes far exceed the age of the universe." Source: lab.wasm `astro_ms`. `docs/models/ASTRO_MODELS.md:165`. NASA "Types of Stars".

### L5. F-type examples: Canopus is not "a little brighter than the Sun"
- `apps/web/src/education/stars.ts:102`. Canopus is a bright giant (spectral type A9 II, often given as F0 II), about 10,000 L☉, so it is not an example of the main-sequence F star the lab builds. Procyon A (F5 IV–V) is a fair example. Corrected: "Procyon is an example." (Or add a main-sequence F star such as Tabby's Star or Upsilon Andromedae A.) Source: OpenStax Astronomy 2e §17.3. SIMBAD for Canopus (alpha Car).

### L6. "Iron cannot release energy by fusion, so the iron core… collapses"
- `apps/web/src/education/stellar.ts:53` and `apps/web/src/stellar/stages.ts:73`. The "so" compresses the cause. The inert iron core grows until it passes its effective Chandrasekhar mass. Electron captures and photodisintegration of iron then remove pressure support, and the core collapses. Corrected: "Fusing iron releases no energy, so the iron core gets no new heat source. Once it grows past about 1.4 solar masses, electron captures and the breakup of iron nuclei remove its pressure support and it collapses in under a second." Source: OpenStax Astronomy 2e §23.2, "Evolution of Massive Stars" (already cited as `massiveStarDeaths`).

### L7. The Earth equilibrium temperature the lab shows depends on the preset
- `apps/web/src/education/thermal.ts:28` and `education/fieldHelp.ts:21` say "about 254 K". That is the NSSDCA black-body value and it is correct. lab.wasm shows 255.1 K in preset 0 (1 au, A = 0.294) and 257.3 K in the Horizons preset, because the epoch is two days before perihelion (0.983 au). Not wrong, but a learner comparing will see 257 K. Suggest adding "at the mean distance" to the fieldHelp line. Source: NSSDCA Earth Fact Sheet. lab.wasm `lab_derived(Earth, 4)`.

## Claims checked and confirmed

Numbers checked against lab.wasm (Node, 2026-12-22):
- t_MS(1 M☉) = 11.00 Gyr and t_MS(2 M☉) = 1.164 Gyr (`stars.ts:28`). At 4.57 Gyr, L = 0.9560 L☉ and R = 0.9847 R☉ (`stars.ts:29`).
- ZAMS 1 M☉: L = 0.698 L☉ and R = 0.888 R☉ (`stars.ts:57`, `Readout.tsx:539` "about 30% dimmer"). 0.2 M☉ gives 3299 K (`stars.ts:86`), 1.4 M☉ gives 6689 K (`stars.ts:104`), 8 M☉ gives 22,343 K (`stars.ts:120`).
- t_MS = 13.8 Gyr at 0.9434 M☉ (`stellar.ts:50`, "about 0.94"). For 10–15 M☉, t_MS = 24.3–12.6 Myr (`stages.ts:65`, "13 to 24 million years"). t_KH(1 M☉) = 51 Myr (`stellar.ts:24`, "tens of millions").
- End-state ranges 7–10 and 15–25 M☉ (`stellar.ts:50`, `stages.ts:106-109`).
- Star kind defaults 0.2, 1, 1.4, 8, 1 and 10 M☉. r_s(10 M☉) = 29,532.5 m (`stars.ts:175`). r_s(1 M☉) = 2953 m (`experiments.ts:26`).
- HZ edges for the present Sun: 0.9509 and 1.6772 au (`thermal.ts:45`).
- Relativity: b_c = 2.598 r_s, photon sphere 1.5 r_s, ISCO 3 r_s. Static rates 0.577 at 1.5 r_s and 0.816 at 3 r_s, orbiting rate 0.707 at 3 r_s (`relativity.ts:68,70`, `Clocks.tsx:109-111`). Solar limb deflection 1.751″ (`relativity.ts:49`). Sgr A* r_s = 0.0849 au (`relativity.ts:126`).
- Kerr: efficiency 5.72% at a* = 0 and 32.1% at 0.998. r₊(0.998) = 1.063 GM/c² (`Kerr.tsx:111`). ISCO 1.237 (prograde) and 8.994 (retrograde) at 0.998 (`relativity.ts:176`).
- Horizons epoch JD 2461041.5 = 2026-01-01 00:00 TDB (`simulation.ts:68-70`).

Independent calculations:
- Rogue planet (`experiments.ts:96`, `Experiments.tsx:31-32`): r = √29 au, v_esc = 18.16 km/s, 30 km/s = 1.652 v_esc, e = 1.90 and periapsis 1.399 au. All match.
- Double Jupiter: a period change of about 0.05% ("a few hundredths of a percent"). The Sun–Jupiter barycentre moves from 1.07 to 2.13 R☉.
- MW–M31 preset: 2 × 10¹² M☉, r_p = 20 kpc, e = 0.98, starting from 766.5 kpc, reaches the two-body first pericentre in 3.99 Gyr (`physics.ts:79`). 2.5 Mly is 766.5 kpc.
- Thin-lens shadow about 5.5% wider than the exact one at 10 r_s (`Lensing.tsx:114`).
- Pluto reflex speed about 24 m/s from Charon's mass ratio. The Jupiter 1.7 m/s and 4300 km figures (`simulation.ts:92`) match the DATA_SOURCES reflex table (1.661 m/s, 4305 km).
- Earth surface clock loss GM/(Rc²) × 1 yr = 0.0220 s (`relativity.ts:84`). Proxima Gaia DR3 parallax 768.07 mas gives 1.302 pc and 4.25 ly (`nearby.ts:30`).
- Formulas checked: Ellis deflection 2K(b₀/b) − π, which tends to πb₀²/4b². Lateral tide γ²v²b₀²L/r⁴ (the Morris–Thorne expression with b(r) = b₀²/r). T_eq = T★√(R★/d)[f(1−A)]^{1/4}. Aberration, Doppler and the D² point-source flux.

Checked against sources:
- GRAVITY 2022 abstract: "4.30 × 10⁶ M☉ with a precision of about ±0.25%" (arXiv:2112.07478, fetched 2026-12-22).
- van der Marel et al. 2012: 3.87 and 5.86 Gyr, with a 41% chance of r_peri < 25 kpc.
- Smartt 2009: 8 ± 1 M☉. Kopparapu 2014: conservative limits and the 2600–7200 K range.
- Spectral-class temperature bins (OpenStax §17.3). Halley: perihelion 0.5871 au, retrograde at 162° (18°), and the 15 × 8 km nucleus.
- Mamajek et al. 2015 for Scholz's star (52 kau, 70 kyr). Kerr 1963, Bardeen–Press–Teukolsky 1972 and Thorne 1974 (a* = 0.998).
- TDB − TT below 2 ms. Fulton 2017 radius gap at 1.5–2 R⊕. Chen & Kipping 2017 transition near 2 M⊕.

Provenance labels: every Learn entry has a classification that fits its content. The entries for observed classes (planet types, star types) say in their limitations that the lab's instances are generated. The experiments are all "hypothetical", the art backgrounds carry "Art" tags, and the wormhole pages carry the hypothetical banner on every computed number. I found no mislabelled entry.
