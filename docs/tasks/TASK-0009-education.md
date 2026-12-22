# TASK-0009 Integrated education content v1
In review. Owner: **Codex** contributor "content" (astronomical data and education lead role). Supervisor: Claude orchestrator. Branch task/0009-education, worktree .tools/0009-education, base ea8769f.
**Value.** Every body and phenomenon in the M1a slice explains what it is, why its numbers matter, and what is established vs approximated, at beginner and advanced depth.
**Allowed paths.** apps/web/src/education/** (new: typed content data plus pure helpers, no React), docs/EDUCATION.md (the content style guide and sourcing policy), this file.
**Excluded.** UI components (TASK-0006 will render this later through the API you define), Rust, other TS.
## Acceptance
- [x] `education/types.ts`: `Classification = "observed" | "established-theory" | "approximation" | "generated" | "hypothetical" | "artistic"`; `Source = { title, publisher, url, accessed? }`; `Entry = { id, title, beginner, advanced, equations?: { tex: string; plain: string; meaning: string }[], established: string[], limitations: string[], classification, sources: Source[] }`.
- [x] Entries for: Sun, Mercury, Venus, Earth, Mars, generated planet (Nova), Newtonian gravity, the velocity Verlet integrator, circular orbital speed, Kepler's third law, orbital period, escape speed, barycenter, energy/momentum/angular-momentum conservation as a numerical check, synthetic starting phases, true scale vs enhanced markers, the habitable zone (concept only; flag it as a future model).
- [x] Short "why this number matters" strings for each inspector value (mass, radius, distance from the Sun, speed, period, energy drift) in `education/fieldHelp.ts`.
- [x] Only state facts you are confident are standard textbook or agency-published. Cite NASA/JPL/ESA or standard references by stable URL. If you can't verify a figure, leave the number out rather than guess. No speculative claims presented as fact.
- [x] `npx tsc -p tsconfig.json` and `npx biome check apps/web/src/education` pass (node_modules resolves from the parent repo).

## Work record
Codex content is the sole writer for the allowed paths. The worktree started clean at 193bd63, which adds only the two assignment records to ea8769f. Claude Code owns integration. The assignment commit and this task set scope even though STATUS still ends at 0007.

Plan to verify references, write the static catalog and field help against the v1 contracts, document the lookup API and sourcing rules, then check types, formatting and coverage. The UI and adapter are parallel work. No runtime dependency on either.

### Changes and decisions
- Added `types.ts`, `sources.ts`, `bodies.ts`, `orbits.ts`, `model.ts`, `fieldHelp.ts` and `index.ts` under `apps/web/src/education/`. Added [EDUCATION.md](../EDUCATION.md) and updated this record. No dependencies changed.
- Expose a reading list, exact body name lookup and stable topic ID lookup. Missing entries return `undefined`. Keep field help independent of display units. Attach classifications to subjects and document separate labels for run values.
- Opened the 17 distinct references listed in the catalog during authoring. Checked NASA body and habitable zone pages, JPL tables and dated positions, NASA Space Place, Weber’s two-body chapters, Knill’s conservation laws, Illinois numerical methods and LAMMPS timestepping. Used canonical chapter URLs after the old textbook links returned move notices.
- Checked lab-specific wording against the contracts, core and renderer. Used both masses for relative speeds and periods. Kept all three drift definitions together with the v1 normalizations. No duplicate seed tables or claims of trajectory accuracy.

### Verification in this worktree
- `git status -sb` and `git log -5 --oneline` showed clean task/0009-education at 193bd63 before edits. `git diff --stat ea8769f HEAD` showed only TASK-0008 and TASK-0009 records.
- `node -v` returned v24.21.0. `npx tsc -p tsconfig.json` passed before edits to TypeScript.
- `npx biome format --write apps/web/src/education` formatted seven files twice, changing five and then two.
- `npx tsc -p tsconfig.json && npx biome check apps/web/src/education` passed on all three runs after implementation. Final TypeScript exit 0 with no diagnostics. Biome checked seven files with no fixes, exit 0. Existing root `biome.json` uses deprecated `rules.recommended`.
- The following offline content check passed twice, including after final copy edits. Output `17 6 10 17 6` counts entries, bodies, equations, distinct HTTPS URLs and help fields. URL checks here cover syntax only.

```sh
node --input-type=module <<'JS'
import assert from "node:assert/strict";
import { runnerImport } from "vite";
const { module: { entries, getEntry, getBodyEntry, fieldHelp } } =
  await runnerImport("./apps/web/src/education/index.ts", { configFile: false });
const names = ["Sun", "Mercury", "Venus", "Earth", "Mars", "Nova"];
const topics = ["newtonian-gravity", "circular-speed", "keplers-third-law", "orbital-period",
  "escape-speed", "barycenter", "velocity-verlet", "conservation", "synthetic-phases", "scale", "habitable-zone"];
assert.deepEqual(entries.map(e => e.id).sort(), [...names.map(n => n.toLowerCase()), ...topics].sort());
for (const n of names) assert.equal(getBodyEntry(n), getEntry(n.toLowerCase()));
assert.equal(getBodyEntry("Barycenter"), undefined);
assert.equal(getEntry("unknown"), undefined);
const links = new Set();
let equations = 0;
for (const e of entries) {
  assert.equal(getEntry(e.id), e);
  assert(e.established.length && e.limitations.length && e.sources.length);
  assert([e.title, e.beginner, e.advanced, ...e.established, ...e.limitations].every(s => s.trim()));
  for (const s of e.sources) {
    assert(s.title.trim() && s.publisher.trim() && new URL(s.url).protocol === "https:");
    links.add(s.url);
  }
  for (const q of e.equations ?? []) {
    assert(q.tex.trim() && q.plain.trim() && q.meaning.trim());
    equations++;
  }
}
assert.deepEqual(Object.keys(fieldHelp).sort(), ["distanceFromSun","energyDrift","mass","period","radius","speed"]);
assert(Object.values(fieldHelp).every(s => s.trim()));
console.log(entries.length, names.length, equations, links.size, Object.keys(fieldHelp).length);
JS
```

### Review and handoff
Independent review pending. This branch has no integrated adapter or application shell. Browser behavior, screen reader output and live values were not tested. Claude Code should review and integrate the catalog, then have TASK-0006 consume the public exports and verify frame labels, generated inputs, accessible equations and missing entries against the integrated snapshot.

### Staging
`git add apps/web/src/education docs/EDUCATION.md docs/tasks/TASK-0009-education.md && git diff --cached --check && git diff --cached --stat && git status -sb` first exited 128 because the sandbox blocked the Git worktree index lock. The approved retry passed and showed only the nine assigned files.
