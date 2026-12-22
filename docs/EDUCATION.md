# Education content for the inner lab

## Using the catalog

Import from `apps/web/src/education/index.ts`. The module contains local text and lookups only. It has no simulation, rendering or network side effects.

- `getBodyEntry(body.name)` accepts the exact snapshot name. Body titles match Sun, Mercury, Venus, Earth, Mars and Nova. Look up by name after an edit because removing a planet can shift indices.
- `getEntry(id)` accepts a stable lowercase ID. Both lookups return `undefined` on a miss. Keep the inspector usable and show that the explanation is unavailable.
- `getTemplateEntry(template)` and `getStarKindEntry(kind)` take the `lab_add_body` template id and `lab_add_star` kind id from wasm-v1 v1.3. Builder names such as "Super-Earth 1" do not match `getBodyEntry`, so look up by the id from `lab_body` field 11. Jupiter, Saturn, the Moon and Pluto have no entry yet and return `undefined`.
- `entries` lists bodies, orbital concepts, model notes, stars, planet archetypes, thermal estimates and simulation notes in reading order. Treat entries and shared source records as read-only. Never write run values into the catalog.
- `fieldHelp` has one sentence each for `mass`, `radius`, `distanceFromSun`, `speed`, `period`, `energyDrift`, `position`, `velocity`, `momentumDrift`, `angularDrift`, `eccentricity`, `semiMajorAxis`, `equilibriumTemperature`, `habitableZone`, `luminosity` and `effectiveTemperature`. Display units and the velocity frame on the value itself. Label a period inferred from an initial circle as a two-body estimate. A solar orbital period around the Sun is inapplicable.

| Inspector or control | Relevant topic IDs |
| --- | --- |
| Mass and radius | `newtonian-gravity`, `scale` |
| Position and initial distance | `barycenter`, `synthetic-phases` |
| Speed | `circular-speed`, `escape-speed` |
| Period | `orbital-period`, `keplers-third-law` |
| Time and diagnostics | `velocity-verlet`, `conservation`, `close-encounters` |
| Semi-major axis, eccentricity, host | `osculating-orbits`, `keplers-third-law` |
| Equilibrium temperature, habitable zone | `equilibrium-temperature`, `habitable-zone` |
| Luminosity, effective temperature, star colour | `main-sequence`, `stellar-colour`, `spectral-classes` |
| Star kinds | `red-dwarfs`, `main-sequence`, `f-stars`, `b-stars`, `present-day-sun`, `black-holes`, `binary-stars` |
| Planet templates | `super-earths`, `mini-neptunes`, `hot-jupiters`, `ice-giants`, `ocean-worlds`, `asteroids`, `comets` |
| Merge events | `collisions-merging` |
| Solar System (JPL Horizons) preset | `horizons-epoch`, `system-masses` |

## Writing an entry

Lead with a comparison the learner can make while paused or by timing a run. Use everyday language in `beginner`. In `advanced`, explain the mechanism, reference frame and assumptions. Put the relevant fact in `established` and a specific way the result could mislead in `limitations`. Keep these lists accessible at either depth.

Give each equation equivalent TeX and plain text plus a sentence explaining symbols and physical meaning. Use SI units. Provide the text and meaning even without a math renderer. Keep help reachable by keyboard without requiring hover, color, animation or a visible canvas.

An entry’s classification describes its subject. Label each displayed value independently.

| Classification | Scope |
| --- | --- |
| `observed` | Facts about real objects. Distinguish measured inputs from derived quantities such as mass inferred from GM and G. |
| `established-theory` | A physical relationship within stated assumptions, such as an isolated two-body orbit. |
| `approximation` | Numerical methods, diagnostics, conditional model estimates and empirical fits (Tout stellar fits, Kopparapu habitable zone, equilibrium temperature). |
| `generated` | Invented inputs such as Nova and starting angles. |
| `hypothetical` | An explicitly speculative scenario, such as a planet-wide ocean around another star (`ocean-worlds`). |
| `artistic` | Display choices such as enhanced sizes. |

Mark edited masses as user inputs and evolving positions and velocities as simulated. A real planet’s name does not make its sandbox trajectory an observation. Separate the Sun-centered drawing from the inertial frame in which the initial center of mass is at rest.

## Evidence and review

- Open the specific agency page, textbook chapter or technical reference before citing it. Store its title, publisher and stable HTTPS URL. Use ISO dates for optional `accessed` metadata. Leave unverified figures out. Paraphrase in original language.
- Use NASA Science for body facts and JPL Solar System Dynamics for parameters. Keep numerical seeds, versions, conversions and uncertainties with the adapter’s data record in `docs/DATA_SOURCES.md` (TASK-0005). Avoid copying a table into prose.
- Cite the science behind an experiment. For example, Nova cites circular motion and gravity. Its name and creation limits come from the [lab contract](contracts/wasm-v1.md). JPL describes dated positions, while the lab chooses its own starting angles.
- Check the algorithm against [SCIENCE.md](SCIENCE.md) and the core, drift denominators and restarts against the [lab contract](contracts/wasm-v1.md), playback against the [worker contract](contracts/worker-v1.md), and scale against [the renderer](../apps/web/src/scene/plate.ts). State the test, reference and tolerance before making any accuracy claim.
- Verify unique IDs, body matches, complete explanations, both equation forms and source links after edits. Links are optional reading. Never fetch references to display a lesson.
- Run `node tests/e2e/education-unit.mjs` after edits. It checks unique IDs, classifications, complete text, HTTPS sources, the builder lookups and that every `FieldHelp` key and topic ID referenced in `apps/web/src` exists.
- Archetype entries (`super-earths` and the rest) describe the real class. The lab's instances are generated, and their default masses and radii belong in `docs/DATA_SOURCES.md`, not in the lesson text.
