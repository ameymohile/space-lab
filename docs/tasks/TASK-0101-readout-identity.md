# TASK-0101: readout identity (WALKTHROUGH-0100 H1, H2, M7, L5)
Base: 7104c69. Sole writer: Claude "readout". Branch task/0101-readout-identity, worktree .tools/0101-readout-identity.
- H1: builder bodies must not get Nova text. Radius/orbit provenance comes from the body's template/kind; Nova text for Nova only. Earth-mass unit uses the IAU nominal Earth mass constant (5.9722e24 kg), not a body named "Earth". Stars show M☉. Nova editor: hasNova checks for Nova itself; drop or correct "This lab keeps to one added planet".
- H2: "Distance from the Sun" measures from the body's host / the anchor (useSim anchorName, read-only use), labelled with that body's name ("Distance from Sun (black hole)", "Distance from Star 1"); hide only if no host. Same in Compare.
- M7: after a merge, energy drift is labelled as including the merge (day of merge, "merges remove energy; see Collisions"), or measured from the last merge; state which, honestly.
- L5: singular "1 Earth mass".
Files: apps/web/src/ui/{Readout.tsx,Compare.tsx,Editors.tsx,format.ts}, tests (new/existing e2e or unit), this file. Do not edit useSim.ts, App.tsx, Transport.tsx, Merges.tsx, builderFlow.ts, Builder.tsx (other tasks own them); if you need a value from useSim, read what it already exposes. Read docs/reviews/WALKTHROUGH-0100.md. Failing-before test for each change. Full gate; one commit; no push.
