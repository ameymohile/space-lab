# Catalogues (apps/web/src/stars)
Static catalogue geometry for the Nearby stars page, TASK-0046 (ROADMAP M5, first slice). It is not simulation state. Nothing here touches the Rust model, the worker or Wasm. The JSON is an immutable input that the page fetches from its own origin (`/data/nearby-stars.json`), so there is no network dependency at runtime (ADR-0001). Values, sources, licences and the verification record are in docs/DATA_SOURCES.md, "Nearby stars (TASK-0046)".

## Schema (`nearby-stars.json`, schema 1)
There is one row per object that has its own parallax. Bound companions without a separate solution are nested in `companions` and drawn at their primary's position. `role` is `single`, `primary` or `member` (Proxima Centauri is a member of the Alpha Centauri system). `kind` is `star`, `white dwarf`, `brown dwarf` or `sub-brown dwarf`. Missing values are `null`, never 0. `vMag` is V band. Brown dwarfs that are listed only in J have `vMag: null` and `jMag` set. A mass given as a range is stored in `massRangeSolar`, and no midpoint is ever displayed. Each row names its `parallaxSource` and `indexSource`, both keys of `sources`. `verification` is either `{ status: "verified", gaiaDr3SourceId, gaiaRaDeg2016, gaiaDecDeg2016, fields }` or `{ status: "unverified", reason }`.

`catalogProblems()` lists every schema violation: missing fields, non-finite numbers, unknown kinds, roles or sources, duplicate names (companions included), rows beyond the cutoff, and verified rows without a Gaia DR3 parallax and source_id. `parseCatalog()` throws if the list is not empty, and the page then shows an alert rather than partial data.

## Geometry (`positionOf`)
| Quantity | Relation |
|---|---|
| Distance | d = 1000/ϖ pc (ϖ in mas) |
| Uncertainty | σ_d = d·σ_ϖ/ϖ, first order. The largest σ_ϖ/ϖ in the catalogue is 1.3%, so the second-order bias of about (σ_ϖ/ϖ)² is near 0.02% and is ignored |
| Light-years | 1 pc = (648000/π au)/(365.25 d × c) = 3.26156377716743 ly, from exact definitions |
| Cartesian (ICRS axes, Sun at origin) | x = d cos δ cos α, y = d cos δ sin α, z = d sin δ: x points to RA 0h, z to the north celestial pole |

Positions are the index's J2000 coordinates (0.1 s and 1″ precision) at the Gaia parallax. Proper motion is not applied, so the map is a snapshot at J2000. The three.js scene maps ICRS (x, y, z) to (x, z, −y). That is a proper rotation, so handedness is preserved.

Unit tests (`tests/e2e/stars-unit.mjs`): 768.07 mas → 1.3020 pc; Proxima's d, σ_d and x, y, z against independent hand values; the ly/pc constant; axis cases; invalid input throws. Also schema validation, including broken copies that must be rejected, and the verified-sample bookkeeping against the archive transcription.

## Display rules
- Approximate colour comes from the spectral class letter only. Each letter maps to the midpoint of the OpenStax class temperature range (the same ranges as the Learn entry "Spectral classes"), rendered as a blackbody (`scene/blackbody.ts`). The subtype digit is ignored, and white dwarfs and L/T/Y dwarfs get no colour. The UI calls this "approximate colour".
- Shape carries the kind: sphere for a star, smaller sphere for a white dwarf, diamond for a brown or sub-brown dwarf. Size does not represent radius, and the legend says so. Perspective makes nearer markers look larger.
- Guides: rings at 1–5 pc in the celestial equatorial plane, the polar axis, the RA 0h direction, and a drop line from each object to the plane.
- The map renders on demand only and never moves by itself, so reduced motion needs no special case. Every pointer action has a key and a button: arrows turn, + and − zoom, Home resets, N and P step through objects by distance. The sortable table is the full textual alternative, and selection stays in sync between the map, the table and the details panel.
- Lab note: shown for an ordinary star that is single or a system's primary, with a published mass (or whole range) within 0.1–100 M☉: "You can build a star of this mass in the Lab (zero-age relations; the real star's age and composition differ)".

## Limits
- Spectral types, magnitudes, masses and companion lists are index values and were not checked against primary papers.
- 11 rows have parallaxes from primary papers that were cited but not read, and they are marked unverified.
- J2000 positions are not propagated to the current epoch, so nearby stars appear up to about 0.08° (Barnard's Star, 2000 → 2026) from where they are today.
