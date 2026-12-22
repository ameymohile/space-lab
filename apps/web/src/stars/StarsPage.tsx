import { useEffect, useMemo, useState } from "react";
import { blackbodyRgb } from "../scene/blackbody";
import { LabsNav } from "../ui/LabsNav";
import {
  buildableInLab,
  type Catalog,
  type Companion,
  classLetter,
  massSortKey,
  massText,
  type Position,
  parseCatalog,
  positionOf,
  representativeTeffK,
  type StarRow,
  sourceLabel,
} from "./catalog";
import {
  type Filter,
  type GaiaRow,
  gaiaId,
  type IndexV2,
  type LoadEvent,
  loadCatalogV2,
  passes,
  V2_LABEL,
} from "./catalogV2";
import { GaiaCredit, GaiaDetails, GaiaTable } from "./GaiaTable";
import { type MapPoints, type MapStar, StarMap } from "./StarMap";
import "./stars.css";

const DATA_URL = `${import.meta.env.BASE_URL}data/nearby-stars.json`;
const V2_URL = `${import.meta.env.BASE_URL}data/stars-v2/`;

/** Progress of the optional 25 pc Gaia catalogue (catalog-v2). */
type V2 = {
  phase: "loading" | "absent" | "partial" | "ready" | "error";
  index: IndexV2 | null;
  total: number;
  rows: GaiaRow[];
  tilesLoaded: number;
  problems: string[];
  /** False when the browser offered no SubtleCrypto, so sha256 was not checked. */
  hashed: boolean;
};
const V2_START: V2 = {
  phase: "loading",
  index: null,
  total: 0,
  rows: [],
  tilesLoaded: 0,
  problems: [],
  hashed: true,
};

function reduceV2(s: V2, e: LoadEvent): V2 {
  switch (e.kind) {
    case "absent":
      return { ...s, phase: "absent", problems: [e.reason] };
    case "error":
      return { ...s, phase: "error", problems: [...s.problems, e.message] };
    case "index":
      return { ...s, phase: "partial", index: e.index, total: e.total };
    case "tile":
      return {
        ...s,
        rows: [...s.rows, ...e.rows],
        tilesLoaded: s.tilesLoaded + 1,
        hashed: s.hashed && e.checked,
      };
    case "tile-error":
      return { ...s, problems: [...s.problems, e.message] };
    case "done":
      return { ...s, phase: "ready" };
  }
}

type Row = StarRow & { pos: Position };
type SortKey = "name" | "distance" | "spectral" | "vMag" | "mass" | "companions" | "source";
type Sort = { key: SortKey; dir: 1 | -1 };

const CLASS_ORDER = "OBAFGKMLTYD";
const spectralKey = (sp: string) => {
  const letter = classLetter(sp);
  const sub = Number.parseFloat(sp.slice(letter ? sp.indexOf(letter) + 1 : 0));
  return (letter ? CLASS_ORDER.indexOf(letter) : 99) * 100 + (Number.isFinite(sub) ? sub : 50);
};
const KEYS: Record<SortKey, (r: Row) => number | string | null> = {
  name: (r) => r.name,
  distance: (r) => r.pos.pc,
  spectral: (r) => spectralKey(r.spectralType),
  vMag: (r) => r.vMag,
  mass: massSortKey,
  companions: (r) => r.companions.length,
  source: sourceLabel,
};

function compare(a: Row, b: Row, { key, dir }: Sort) {
  const x = KEYS[key](a);
  const y = KEYS[key](b);
  // Missing values sort last in both directions, so they never pose as smallest or largest.
  if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
  const order = typeof x === "string" ? x.localeCompare(String(y)) : x - (y as number);
  return order * dir || a.pos.pc - b.pos.pc;
}

const fmtErr = (v: number) => (v >= 0.01 ? v.toFixed(3) : v.toPrecision(2));
const kindNote = (kind: StarRow["kind"]) =>
  kind === "star" ? "" : kind === "sub-brown dwarf" ? " (sub-brown dwarf)" : ` (${kind})`;

function magnitudeText(m: { vMag: number | null; jMag: number | null }) {
  if (m.vMag !== null) return `${m.vMag}`;
  if (m.jMag !== null) return `${m.jMag} (J band)`;
  return null;
}

// Start the catalogue request when this module loads (TASK-0051 found the effect-time fetch began
// ~300 ms after the chunk arrived). A failed request is forgotten so a later visit retries.
let catalogRequest: Promise<unknown> | null = null;
function requestCatalog(): Promise<unknown> {
  catalogRequest ??= fetch(DATA_URL)
    .then((r) => {
      if (!r.ok) throw new Error(`could not load ${DATA_URL} (HTTP ${r.status})`);
      return r.json() as Promise<unknown>;
    })
    .catch((err: unknown) => {
      catalogRequest = null;
      throw err;
    });
  return catalogRequest;
}
requestCatalog().catch(() => {});

/** Nearby stars: every system within 5 pc as a 3D map and an equivalent sortable table. */
export function StarsPage() {
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [sort, setSort] = useState<Sort>({ key: "distance", dir: 1 });
  const [v2, setV2] = useState<V2>(V2_START);
  const [filter, setFilter] = useState<Filter>({
    shells: new Set([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]),
    membership: "all",
  });

  // The document title belongs to main.tsx (routes.ts); this page must not set or restore it
  // (HCI-0080 H1: restoring on unmount overwrote the next route's title).
  useEffect(() => {
    let live = true;
    requestCatalog()
      .then((json: unknown) => live && setCatalog(parseCatalog(json)))
      .catch((err: unknown) => live && setError(String((err as Error)?.message ?? err)));
    return () => {
      live = false;
    };
  }, []);

  // The 25 pc catalogue loads after the index (its rows are matched against it), tile by tile.
  useEffect(() => {
    if (!catalog) return;
    let live = true;
    setV2(V2_START);
    loadCatalogV2(
      V2_URL,
      catalog.rows,
      (e) => setV2((s) => reduceV2(s, e)),
      () => live,
    ).catch((err: unknown) => setV2((s) => reduceV2(s, { kind: "error", message: String(err) })));
    return () => {
      live = false;
    };
  }, [catalog]);

  const rows = useMemo<Row[]>(
    () =>
      catalog?.rows.map((r) => ({
        ...r,
        pos: positionOf(r.raDeg, r.decDeg, r.parallaxMas, r.parallaxErrorMas),
      })) ?? [],
    [catalog],
  );
  const byDistance = useMemo(() => [...rows].sort((a, b) => a.pos.pc - b.pos.pc), [rows]);
  const sorted = useMemo(() => [...rows].sort((a, b) => compare(a, b, sort)), [rows, sort]);
  const mapStars = useMemo<MapStar[]>(() => {
    const brightness = [...rows].sort(
      (a, b) => (a.vMag ?? a.jMag ?? 99) - (b.vMag ?? b.jMag ?? 99),
    );
    return byDistance.map((r) => ({
      id: r.id,
      name: r.name,
      kind: r.kind,
      xyzPc: r.pos.xyzPc,
      rgb: r.kind === "star" ? (blackbodyRgb(representativeTeffK(r.spectralType)) ?? null) : null,
      labelRank: brightness.indexOf(r),
    }));
  }, [rows, byDistance]);
  const selected = rows.find((r) => r.id === selectedId) ?? null;
  const gaiaById = useMemo(() => new Map(v2.rows.map((r) => [gaiaId(r), r])), [v2.rows]);
  const selectedGaia = !selected && selectedId ? (gaiaById.get(selectedId) ?? null) : null;
  // Gaia-only rows become map points (index matches are already drawn as labelled markers).
  const points = useMemo<MapPoints | null>(() => {
    if (!v2.index) return null;
    const shown = v2.rows.filter((r) => r.indexId === null && passes(r, filter));
    const xyzPc = new Float32Array(shown.length * 3);
    const absG = new Float32Array(shown.length);
    shown.forEach((r, i) => {
      xyzPc.set(r.xyzPc, i * 3);
      absG[i] = r.absG;
    });
    return {
      ids: shown.map(gaiaId),
      labels: shown.map((r) => r.name ?? `Gaia DR3 ${r.sourceId}`),
      xyzPc,
      absG,
    };
  }, [v2.index, v2.rows, filter]);
  const extentPc = v2.index ? Math.max(5, ...v2.index.tiles.map((t) => t.maxPc)) : 5;

  const header = (key: SortKey, label: React.ReactNode) => {
    const active = sort.key === key;
    return (
      <th scope="col" aria-sort={active ? (sort.dir === 1 ? "ascending" : "descending") : "none"}>
        <button
          type="button"
          className="stars-sort"
          onClick={() => setSort({ key, dir: active ? (sort.dir === 1 ? -1 : 1) : 1 })}
        >
          {label}
          <span aria-hidden="true">{active ? (sort.dir === 1 ? " ▲" : " ▼") : ""}</span>
        </button>
      </th>
    );
  };

  return (
    <div className="stars-page">
      <header className="stars-masthead">
        <h1>Nearby stars</h1>
        <p className="stars-sub">
          Every known star system within 5 parsecs (about 16.3 light-years) of the Sun, from
          measured parallaxes
          {v2.index
            ? `, with ${v2.total.toLocaleString("en")} Gaia DR3 stars out to ${extentPc} parsecs (about ${Math.round(extentPc * 3.26156)} light-years)`
            : ""}
          . Observed catalogue data, not a simulation.
        </p>
        <LabsNav current="stars" />
      </header>
      <main className="stars-main">
        {error && (
          <p className="stars-error" role="alert">
            The star catalogue could not be shown: {error}
          </p>
        )}
        {!catalog && !error && <p role="status">Loading the star catalogue…</p>}
        {catalog && (
          <>
            <section className="stars-stage" aria-labelledby="stars-map-heading">
              <h2 id="stars-map-heading" className="sr-only">
                3D map
              </h2>
              <StarMap
                stars={mapStars}
                selectedId={selectedId}
                onSelect={setSelectedId}
                selectedName={
                  selected?.name ??
                  (selectedGaia ? (selectedGaia.name ?? `Gaia DR3 ${selectedGaia.sourceId}`) : null)
                }
                points={points}
                extentPc={extentPc}
              />
              <V2Status v2={v2} />
              <ul className="stars-legend" aria-label="Map legend">
                <li>
                  <span className="swatch swatch-star" aria-hidden="true" /> Star. Approximate
                  colour from the spectral class letter only (a blackbody at a typical class
                  temperature), not a measurement.
                </li>
                <li>
                  <span className="swatch swatch-wd" aria-hidden="true" /> White dwarf (smaller
                  sphere, no colour claimed).
                </li>
                <li>
                  <span className="swatch swatch-bd" aria-hidden="true" /> Brown dwarf or sub-brown
                  dwarf (diamond, no colour claimed).
                </li>
                {points && (
                  <li>
                    <span className="swatch swatch-gaia" aria-hidden="true" /> Gaia DR3 star without
                    its own index row (point), including other members of index systems. Size and
                    brightness follow absolute G, {V2_LABEL}; faint distant points are hidden until
                    you zoom in. No colour claimed. {v2.index && <GaiaCredit index={v2.index} />}
                  </li>
                )}
                <li>
                  Marker size does not represent physical radius. Rings mark{" "}
                  {extentPc > 5 ? "1–5, 10, 15, 20 and 25 pc" : "1–5 pc"} in the celestial
                  equatorial plane; thin lines drop each index object to that plane.
                </li>
              </ul>
            </section>
            {selectedGaia && v2.index ? (
              <section className="stars-details" aria-labelledby="stars-details-heading">
                <p className="sr-only" role="status" aria-live="polite">
                  Selected {selectedGaia.name ?? `Gaia DR3 ${selectedGaia.sourceId}`},{" "}
                  {selectedGaia.pc.toFixed(2)} parsecs.
                </p>
                <GaiaDetails row={selectedGaia} index={v2.index} />
              </section>
            ) : (
              <Details row={selected} catalog={catalog} />
            )}
            <section className="stars-table-wrap" aria-labelledby="stars-table-heading">
              <h2 id="stars-table-heading">All {rows.length} objects</h2>
              <p className="stars-help">
                Sort with the column buttons. Choose a name to select it on the map. Companions
                share their primary's row and position. Masses are in solar masses (M☉): 1 M☉ is the
                mass of the Sun.
              </p>
              <div className="stars-scroll">
                <table className="stars-table">
                  <caption className="sr-only">
                    Star systems within 5 parsecs, one row per object with its own parallax
                  </caption>
                  <thead>
                    <tr>
                      {header("name", "Name")}
                      {header("distance", "Distance (ly)")}
                      <th scope="col">Distance (pc) ± 1σ</th>
                      {header("spectral", "Spectral type")}
                      {header("vMag", "V mag")}
                      {header("mass", "Mass (M☉)")}
                      {header("companions", "Companions")}
                      {header("source", "Parallax source")}
                    </tr>
                  </thead>
                  <tbody>
                    {sorted.map((r) => (
                      <tr key={r.id} className={r.id === selectedId ? "is-selected" : undefined}>
                        <th scope="row">
                          <button
                            type="button"
                            className="stars-pick"
                            aria-pressed={r.id === selectedId}
                            onClick={() => setSelectedId(r.id)}
                          >
                            {r.name}
                          </button>
                          {r.kind !== "star" && <span className="stars-kind">{r.kind}</span>}
                        </th>
                        <td className="num">
                          {r.pos.ly.toFixed(3)} ± {fmtErr(r.pos.lyError)}
                        </td>
                        <td className="num">
                          {r.pos.pc.toFixed(4)} ± {fmtErr(r.pos.pcError)}
                        </td>
                        <td>{r.spectralType}</td>
                        <td className="num">{magnitudeText(r) ?? <Missing />}</td>
                        <td className="num">{massText(r) ?? <Missing />}</td>
                        <td>
                          {r.companions.length === 0
                            ? "None listed"
                            : r.companions.map((c) => c.name).join(", ")}
                        </td>
                        <td>{sourceLabel(r)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Provenance catalog={catalog} />
            </section>
            {v2.index && (
              <section className="stars-table-wrap stars-gaia" aria-labelledby="stars-gaia-heading">
                <h2 id="stars-gaia-heading">Gaia DR3 stars within 25 parsecs</h2>
                <p className="stars-help">
                  Generated from the Gaia DR3 archive (parallax ≥ 40 mas, parallax over error ≥ 10).
                  Distance and absolute G are {V2_LABEL}. Filter by distance shell or by whether the
                  star matches a verified index system, belongs to an index system without its own
                  row, or is Gaia only; choose a name to select it on the map.{" "}
                  <GaiaCredit index={v2.index} />
                </p>
                <GaiaTable
                  index={v2.index}
                  rows={v2.rows}
                  filter={filter}
                  onFilter={setFilter}
                  selectedId={selectedId}
                  onSelect={setSelectedId}
                />
                <details className="stars-provenance">
                  <summary>Gaia catalogue source, licence and query</summary>
                  <p>
                    {v2.index.citation}. Licence: {v2.index.licence}. Retrieved {v2.index.retrieved}
                    .
                  </p>
                  <p>
                    Each tile's sha256 is{" "}
                    {v2.hashed
                      ? "checked against index.json"
                      : "not checked (no SubtleCrypto here)"}
                    ; rows are checked for shape, range and shell before they are shown.
                  </p>
                  <p className="stars-adql">ADQL: {v2.index.adql}</p>
                </details>
              </section>
            )}
          </>
        )}
      </main>
    </div>
  );
}

function V2Status({ v2 }: { v2: V2 }) {
  const problems = v2.phase === "absent" ? [] : v2.problems;
  return (
    <div className="stars-v2-status">
      <p role="status">
        {v2.phase === "loading" && "Looking for the 25 pc Gaia catalogue…"}
        {v2.phase === "absent" &&
          "The 25 pc Gaia catalogue is not installed in this build, so the map and table show the 53-object index within 5 pc only."}
        {(v2.phase === "partial" || v2.phase === "ready") &&
          `Loaded ${v2.rows.length.toLocaleString("en")} of ${v2.total.toLocaleString("en")} stars (${v2.tilesLoaded} of ${v2.index?.tiles.length ?? 0} distance shells, nearest first).`}
        {v2.phase === "error" && "The 25 pc Gaia catalogue could not be loaded."}
      </p>
      {problems.length > 0 && (
        <ul className="stars-error" role="alert">
          {problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Missing() {
  return (
    <span className="stars-missing">
      <span aria-hidden="true">—</span>
      <span className="sr-only">not listed</span>
    </span>
  );
}

function CompanionItem({ c }: { c: Companion }) {
  const mag = magnitudeText(c);
  const mass = massText(c);
  return (
    <li>
      {c.name}
      {kindNote(c.kind)}: {c.spectralType}
      {mag !== null && `, magnitude ${mag}`}
      {mass !== null && `, mass ${mass} M☉`}
    </li>
  );
}

function Details({ row, catalog }: { row: Row | null; catalog: Catalog }) {
  const announce = row
    ? `Selected ${row.name}, ${row.pos.pc.toFixed(2)} parsecs, ${row.pos.ly.toFixed(2)} light-years.`
    : "";
  return (
    <section className="stars-details" aria-labelledby="stars-details-heading">
      <p className="sr-only" role="status" aria-live="polite">
        {announce}
      </p>
      {!row ? (
        <>
          <h2 id="stars-details-heading">Details</h2>
          <p className="stars-help">
            Select an object on the map or in the table to see its catalogue values.
          </p>
        </>
      ) : (
        <>
          <h2 id="stars-details-heading">{row.name}</h2>
          <p className="stars-sub">
            {row.kind === "star" ? "Star" : row.kind[0]?.toUpperCase() + row.kind.slice(1)}
            {row.system && row.role === "member" && `, member of the ${row.system} system`}
            {row.system && row.role === "primary" && `, primary of the ${row.system} system`}
            {row.aliases.length > 0 && `. Also: ${row.aliases.join(", ")}`}
          </p>
          <dl className="stars-facts">
            <dt>Distance</dt>
            <dd className="num">
              {row.pos.pc.toFixed(4)} ± {fmtErr(row.pos.pcError)} pc ({row.pos.ly.toFixed(3)} ±{" "}
              {fmtErr(row.pos.lyError)} ly)
            </dd>
            <dt>Parallax</dt>
            <dd className="num">
              {row.parallaxMas} ± {row.parallaxErrorMas} mas
            </dd>
            <dt>Parallax source</dt>
            <dd>
              {catalog.sources[row.parallaxSource]?.citation ?? row.parallaxSource}.{" "}
              {row.verification.status === "verified" ? (
                <>
                  Checked against the Gaia DR3 archive (source_id {row.verification.gaiaDr3SourceId}
                  ) on {catalog.verification.date}.
                </>
              ) : row.verification.status === "companion" ? (
                <strong className="stars-unverified">
                  This is the Gaia DR3 parallax of {row.verification.parallaxComponent} (source_id{" "}
                  {row.verification.parallaxSourceId}), checked against the archive; the system
                  shares one parallax.{" "}
                  {row.verification.componentSourceId === null
                    ? `${row.name} has no Gaia DR3 source of its own here.`
                    : `${row.name} itself is Gaia DR3 ${row.verification.componentSourceId}.`}{" "}
                  {row.verification.erratum}
                </strong>
              ) : (
                <strong className="stars-unverified">Unverified: {row.verification.reason}</strong>
              )}
            </dd>
            <dt>Position (J2000, ICRS)</dt>
            <dd className="num">
              RA {row.raText}, Dec {row.decText}
            </dd>
            <dt>Heliocentric x, y, z (pc, ICRS axes)</dt>
            <dd className="num">{row.pos.xyzPc.map((v) => v.toFixed(3)).join(", ")}</dd>
            <dt>Spectral type</dt>
            <dd>{row.spectralType}</dd>
            <dt>Apparent magnitude</dt>
            <dd className="num">{magnitudeText(row) ?? "Not listed"}</dd>
            <dt>Mass estimate (M☉, solar masses: 1 is the Sun’s mass)</dt>
            <dd className="num">
              {massText(row) !== null ? `${massText(row)} M☉` : "No published estimate listed"}
            </dd>
            <dt>Companions</dt>
            <dd>
              {row.companions.length === 0 ? (
                "None listed"
              ) : (
                <ul className="stars-companions">
                  {row.companions.map((c) => (
                    <CompanionItem key={c.name} c={c} />
                  ))}
                </ul>
              )}
            </dd>
          </dl>
          <p className="stars-help">
            Spectral type, magnitude, mass and companions are index values (Wikipedia, "List of
            nearest stars"), not checked against their primary papers.
          </p>
          {buildableInLab(row) && (
            <p className="stars-lab-note">
              You can build a star of this mass in the Lab (zero-age relations; the real star's age
              and composition differ).
            </p>
          )}
        </>
      )}
    </section>
  );
}

function Provenance({ catalog }: { catalog: Catalog }) {
  const verified = catalog.rows.filter((r) => r.verification.status === "verified").length;
  const companion = catalog.rows.filter((r) => r.verification.status === "companion").length;
  return (
    <details className="stars-provenance">
      <summary>Sources, licences and what was checked</summary>
      <p>
        {verified} of {catalog.rows.length} rows have their parallax, parallax error and position
        checked against the Gaia DR3 archive ({catalog.verification.date}).{" "}
        {companion > 0 &&
          `${companion} more carry a companion's checked Gaia DR3 parallax (erratum 2026-12-22). `}
        The rest are marked unverified. {catalog.verification.method}
      </p>
      <p>{catalog.epoch}</p>
      <ul>
        {Object.entries(catalog.sources).map(([key, s]) => (
          <li key={key}>
            {s.citation}. Licence: {s.licence}.
          </li>
        ))}
      </ul>
      <p>
        Distances use 1 pc = 648000/π au and 1 ly = 365.25 days of light travel; the uncertainty is
        first-order propagation of the parallax error.
      </p>
    </details>
  );
}
