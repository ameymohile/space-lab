# Project state
Updated 2026-12-22 ~02:30 EST by the Claude Code orchestrator.

- **Orchestrator:** Claude Code (Opus 5.5), accepted from Codex at 01:42 (handoffs/2026-12-22-codex-to-claude.md). Codex runs as a CLI contributor and reviewer via `.tools/logs/run-codex.sh <id> <worktree> <taskfile>`. Logs go to .tools/logs/.
- **Milestone:** M1a inner-system vertical slice is **integrated and gate-green**, with its independent review in progress. M1b has started.
- **Integration branch:** task/0001-lab. main still holds only the brief.
- **Last verified:** b2b0cbc, `node scripts/check.mjs --require-browser` gave 12/12 PASS (adds sonification, persistence unit and browser-required e2e).
- **Run it:** `npm run dev` (builds the wasm, then Vite). Full gates: `npm run check`.

| Task | State | Owner |
|---|---|---|
| 0002 core dynamics / 0008 hardening (RK4 ref, 1000-yr drift) | Integrated | Codex |
| 0003 interaction spec | Integrated | Codex HCI |
| 0004 renderer | Integrated | Codex draft + Claude |
| 0005 Wasm adapter + cited seed data | Integrated | Claude |
| 0006 UI shell | Integrated | Claude |
| 0007 worker runtime + gates + e2e | Integrated | Claude |
| 0009 education content (data only, not yet rendered) | Integrated | Codex |
| 0011 JPL Horizons epoch preset (wasm-v1.2) | In progress | Codex |
| 0012 scenarios: schema, validation, IndexedDB | In progress | Codex |
| 0013 independent M1a review | Done: request changes (3 High, 6 Med, 3 Low); see reviews/M1a.md | Codex |
| 0006/0007 review remediation | In progress | original Claude authors |
| 0010 trails, 0014 Learn panel, 0015 core merging, 0017 sonification | Integrated | Claude / Codex |
| 0016 astro models crate | In progress | Codex |
| 0018 HCI evaluation | In progress | Claude |
| 0019 multi-scale plate | In progress | Claude |
| 0020 encounter substeps | In progress | Codex |

**Next (in order):** resolve M1a review findings. Then UI: preset picker (wasm-v1.2), education panel using apps/web/src/education, save/load UI over 0012. Then M2 builder: empty scene, star types from mass–luminosity relations, planet archetype templates, undo/redo, collision merging (this needs a core contract change). Then M3 thermal/habitable zone, then sonification.
**Known issues:** TASK-0002 finding 2 (encounters halt the run) remains until merging lands. The e2e test depends on UI copy ("N simulated days", the "Bodies" legend). vite.config.ts isn't typechecked.

**Deferred review items:** M1a #4 (Nova radius on edit), adapter, after TASK-0011 merges. M1a #13: preset end-to-end wiring after TASK-0011.

**02:06 EST: Codex usage limit reached (resets about 06:06).** The partial Codex work on 0011, 0012 and 0016 is preserved as WIP commits. Claude agents are finishing 0011, 0012, 0016 and 0020. After the reset, use Codex for the cross-reviews. TASK-0018 HCI evaluation is merged (reviews/HCI-M1a.md; F1–F7 go to the UI owner).

**~03:00 update.** Integrated since M1a: 0011 Horizons preset (Claude finished it from the Codex WIP; vectors re-fetched and byte-identical), 0012 persistence (scenario-v1 accepted), 0016 astro-models (coefficients verified against Tout96/Hurley00/Kopparapu14; the zero-age Sun vs present-day Sun distinction is recorded), 0019 multi-scale plate, and the 0007 remediation plus worker-v1.2 presets.
**Decision:** builder star kinds use zero-age relations for generated stars and observed present-day values for the real Sun (kind 4), labelled differently.
**Running:** 0006 UI remediation then preset UI (Claude), 0020 encounter substeps (Claude), 0021 builder and derived adapter wasm-v1.3 (Claude). Codex returns about 06:08 for the cross-reviews.
**Queue:** worker/model v1.3; save/load UI; builder UI with scene placement and velocity drag; star rendering by T_eff; merging wired into the adapter after 0020; the all-bodies comparison table (HCI F4); sonification UI; then M3 thermal and stellar evolution.
**Render follow-ups (from TASK-0022):** in a fully generated system, drop the per-body "generated" diamonds in favour of one legend line. Planets on circumbinary orbits should centre their guide on the binary barycenter. The black-hole disc size in true scale should be the shadow radius.

## Update (overnight, after TASK-0032)
- Integrated: TASK-0029 (Hurley 2000 main-sequence evolution, end states, tides; separate `EvolutionError` and the 7–10 / 15–25 M☉ envelopes accepted as labelled approximations), TASK-0032 (wasm-v1.6 overlays and builder metadata; contract clarified).
- Running: TASK-0030 builder panel UI, TASK-0031 inspector derived values, TASK-0033 worker-v1.4 and renderer science overlays, TASK-0034 wasm-v1.7 star age, TASK-0035 scenario v2 codec.
- Next: UI wiring for star age and scenario v2 replay; one full gate run per batch; Codex cross-reviews after its limit resets (about 06:06).

## Update 03:05
- Integrated 0029–0035; gates 14/14 with --require-browser at 2082b9f.
- Running: TASK-0036 relativity crate (M4a), TASK-0037 HCI audit (review), TASK-0038 star age UI + scenario v2 save/replay, TASK-0039 scene fixes (placement keys, overlay orbital plane, controlled overlay state).
- Known: overlays previously drawn parallel to z = 0 (0039 fixes); a ui-state delay test flaked once in six runs (watch).

## Update (after TASK-0038)
- Integrated: 0036 relativity crate, 0037 HCI-M1b review, 0038 star age UI and scenario v2 save/replay (agent gate 14/14), 0039 scene fixes.
- Running: 0040 viewport a11y, 0041 relativity adapter (wasm-v1.8, ADR-0003), 0042 black hole lab page (#/relativity), 0043 lab_replace_star, 0044 "What if?" experiments, 0045 panel a11y.
- Gap found: the brief's "What if?" experiments had not been built (now 0043/0044).

## Update 03:40
- Integrated since the last update: 0040, 0041, 0042 (#/relativity), 0043, 0044 (What if?), 0045, plus the masthead nav and pause-on-route. Gates 15/15 with --require-browser at d1c7e29.
- Running: 0046 nearby stars, 0047 fast time to 1 Myr/s (brief gap: rates topped out at 60 d/s), 0048 Life of a star (#/stars-life), 0049 cockpit ambient.
- Open small items: "Center: Sun" shows with no Sun (scene); N9 moved the system loader below the transport at ≤900 px (accepted, revisit in a usability study); the Library load check ignores the `building` flag.

## Update 04:08
- Integrated: 0046 nearby stars, 0047 fast time, 0048 life of a star, 0049 cockpit, 0050 state review, 0052 shared nav, 0056 state fixes. Gates 18/18 at 32ae176.
- Running: 0051 perf, 0057/0058 galaxies, 0059 wormholes. Codex reviews 0053–0055 queued for 06:08.
- Handoff: docs/handoffs/2026-12-22-overnight-claude.md.

## Update 05:20
- Integrated since 04:08: 0051 perf, 0057/0058 galaxies, 0059 wormholes, 0060/0061, 0063 routes table, 0064 science fixes, 0062 panel render cost (-40% main-thread work during play) + page-scroll fix + focus + CODEX-APP-M1c #1/#2/#4, 0065 experience fixes (float32 view-angle precision in both lens shaders, Synge static-observer shadow readout, relativity-units gate). Gates 22/22 at d6c1c83.
- All four M1c reviews (STATE, CODEX-SCIENCE, CODEX-APP, CODEX-EXPERIENCES) are fully fixed.
- Open: smoke runs on the hardware GPU, so the black-hole precision check only bites under SwiftShader; ui-state "edit after delayed removal" flaked once; Viewport overlay checkboxes still re-render per snapshot; tidy.mjs runs via overlays.mjs; no real screen reader / Safari / Firefox pass yet.

## Update 06:40
- Integrated: 0066 test hardening (SwiftShader shadow check, ui-state flake = test harness reordering, tidy registration, overlay checkbox memo), 0067 Codex second opinion (2 High, 3 Medium, 1 Low), 0068 compact merges in core (black hole always survives; r_s set inside the merge; CODEX-SECOND M1/M2), 0069 Codex autosave safety (H1/H2/M3) + stellar flux docs (L1). wasm-v1 lab_merge survivor rule amended; SCIENCE.md and the merge notice updated. Gates 22/22 at 388c046.
- Running: 0070 cross-review (Codex reviews 0068, Claude reviews 0069).
- Note for agents: smoke tests the root dist/ (built by `vite build` at the repo root), not apps/web/dist.
- Open: no real screen reader / Safari / Firefox pass (Firefox not installed; WebKit would need a download); one new biome warning in ui-state.mjs (unused `timer` per biome).

## Update (after TASK-0073)
- Integrated: 0070 cross-reviews (Codex on 0068: M1 anchor identity, M2 merge attribution, L1 contracts; Claude on 0069: M1 unknown luminosity, L1–L4), 0071 catalog anchor through merges + interval-end merge reporting (Codex), 0072 autosave follow-ups (Claude), 0073 unknown luminosity withholds T_eq/HZ (Codex). Contract clarifications pasted (core v2 compact rule; wasm-v1 lab_merge survivor rule and field 1; T_eq NaN rule). Replay refusal text de-duplicated. Gates 22/22.
- All review findings from STATE/CODEX-SCIENCE/CODEX-APP/CODEX-EXPERIENCES-M1c, CODEX-SECOND-M1c, CODEX-0068 and CLAUDE-0069 are fixed.
- Open: real screen reader, Safari, Firefox; multi-tab autosave out of scope.

## Update (morning, after TASK-0078)
- Integrated: 0074 undo/redo (M2 gap), 0075 Kerr observables in Rust/Wasm (M4 gap; wasm-v1.14 accepted), 0076 spinning black hole view (#/relativity/kerr), 0077 Claude review of Kerr (approve; L1 contract sentence added), 0078 undo review (Claude covering Codex: M1 64-edit cap disables undo, L1–L4). Orchestrator: WCAG 1.4.10 reflow fixes on #/relativity, #/stars, #/galaxies (353/604/338 px → 320) + tests/e2e/reflow.mjs over all routes. Gates 22/22 at 3c2782f.
- Running: TASK-0079 undo follow-ups (Claude). Codex usage-limited until 11:08.
- Open: Kerr ray-traced image (outline only); M5 catalog streaming/LOD beyond the 53-star set; real screen reader, Safari, Firefox; placement = two undo steps; Reset/preset load not undoable.

## Update 08:30 (swarm batch)
- Integrated: 0080 HCI review, 0081 Kerr ray tracer (wasm-v1.15; errors 1e-8–1e-11, ~25 µs/ray), 0082 Kerr ray-traced image + HCI Kerr fixes, 0083 Gaia DR3 25 pc data (5312 stars; licence corrected to CC BY-NC 3.0 IGO everywhere), 0084 catalogue view (progressive tiles, LOD map at 60 fps, virtualised table, title bug H1 fixed), 0085 undo groups (placement = one step; Reset/system change undoable; Ctrl+Z confirms before discarding elapsed time), 0086 science text audit, 0087 security review, 0089 science text fixes, 0090 security fixes (name safety, error boundaries, odd IndexedDB rows, CSP). Orchestrator: contracts kerr-image-v1, catalog-v2 (+ amendments), wasm-v1.15, scenario-v1 name amendment; reflow fixes; kerr_ray optional for older lab.wasm. Gates 23/23 at c276492.
- Running: 0088 experience-page perf (+ vite licence notices, distinctive port, Life of a star focus, two science text lines).
- Open: real screen reader / Safari / Firefox; undo cannot restore elapsed time; bias-aware Gaia distances; library load is not one undo step.

## Update 09:55
- Merged TASK-0094 (Gaia companion mix-ups for Sirius A, 61 Cyg A, GJ 1245 A corrected by erratum; photometric check in the tile build; catalogue Lows), TASK-0098 (library load is one undo step; Hangul fillers), TASK-0099 (nav preload; education split; #/ first-load JS 294.8 KB, under budget), WALKTHROUGH-0100 (three-persona review). Full gate 23/23 after each merge.
- catalog-v2 amendment 5 revision 1 accepted (untestable rows named and logged; companion records never named).
- Walkthrough verdict: experience pages are ready for undergraduates and prepared teachers; the solar-system lab is not yet ready for a first-time 14-year-old (H1–H3, M1). Fix tasks 0101–0105 running in parallel; M6 (plain-language labels) and M8 (saving collision runs) queued after them.

## Update 10:40
- Merged TASK-0101 (readout identity: no Nova text on builder bodies, IAU Earth mass, host-named distances, merge drift note), 0102 (merge notice names survivor in days, overlay; small-screen layout; Fit insets; legend toggle), 0103 (all-or-nothing placement, binary warnings, circumbinary placement, impact-time preview), 0104 (What-if verdict after the run, galaxy playback rate and follow camera, Sun label, wording), 0105 (click-only nav ~20–80 ms; stale library line; redo view), 0106 (cross-file patches), 0107 (preset-0 placement lands on target; wasm-v1 frame clarification), 0108 (runs with a collision can be saved; load check; scenario-v2 amendment). Full gate 23/23 at 8a9c67e.
- Decisions: scenario-v2 stays version 2 with expectedMerge (older readers refuse visibly; none released). catalog-v2 amendment 5 revision 1.
- Running: TASK-0109 plain-language labels (Claude), TASK-0110 circumbinary host in lab_derived (Claude). Queued for 11:10: Codex reviews CODEX-0111 (engine/data/persistence) and CODEX-0112 (UI/a11y/perf).
- Still open: no real screen-reader/Safari/Firefox testing; Gaia distances not bias-aware; a recorded collision may not recur at another rate or machine speed (reported by the load check, not hidden).

## Session end 10:52 (user asked to save and stop)
- Integration branch task/0001-lab at the commit after this note. Last full gate 23/23 at 8a9c67e (0101–0108). Merged after it, NOT yet gated together: TASK-0110 (circumbinary host, wasm-v1.16 accepted; its own branch gated 23/23) and the worker-v1 derived.pair amendment. First thing next session: run the full gate on HEAD.
- TASK-0109 plain labels: stopped mid-task; WIP preserved as e6fba3e on task/0109-plain-labels (unverified, unreviewed, not merged).
- Codex reviews TASK-0111 / TASK-0112: task files and worktrees ready (.tools/0111-engine-data, .tools/0112-ui); not started. Run with .tools/logs/run-codex.sh 0111 0111-engine-data TASK-0111-codex-review-engine-data.md (and 0112 likewise).
- Open follow-ups: TASK-0110 open issues 3–4 (format.ts referenceBody, builderFlow starOf/defaultHost, graphs, scene overlays don't follow derived.pair yet; Compare heading with mixed references); TASK-0103 issues 2–3 (no-op undo after rollback; S-type warning on canvas preview); TASK-0108 (show load check in merge notice; record rate/step to make recurrence robust); TASK-0102 (bars at 1440×900).
- Nothing pushed; main untouched.
