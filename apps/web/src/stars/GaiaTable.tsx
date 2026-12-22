// Virtualised, sortable, filterable table of the Gaia DR3 25 pc catalogue (catalog-v2 view,
// TASK-0084). Only the rows in view (plus overscan) are in the DOM; aria-rowcount and
// aria-rowindex tell assistive technology the full size and each row's place in it.
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  type Filter,
  type GaiaRow,
  gaiaId,
  type IndexV2,
  type Membership,
  membershipLabel,
  passes,
  shellLabel,
  V2_LABEL,
} from "./catalogV2";

type SortKey = "name" | "distance" | "absG" | "gMag" | "bpRp" | "status";
type Sort = { key: SortKey; dir: 1 | -1 };

/** Expected row height; the rendered height is measured and used once known. */
export const ROW_PX = 40;
const VIEW_ROWS = 14;
const OVERSCAN = 8;

const displayName = (r: GaiaRow) => r.name ?? `Gaia DR3 ${r.sourceId}`;
const KEYS: Record<SortKey, (r: GaiaRow) => number | string | null> = {
  name: (r) => (r.name === null ? `~${r.sourceId}` : r.name),
  distance: (r) => r.pc,
  absG: (r) => r.absG,
  gMag: (r) => r.gMag,
  bpRp: (r) => r.bpRp,
  status: membershipLabel,
};

function compare(a: GaiaRow, b: GaiaRow, { key, dir }: Sort) {
  const x = KEYS[key](a);
  const y = KEYS[key](b);
  // Missing values sort last in both directions.
  if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
  const order = typeof x === "string" ? x.localeCompare(String(y)) : x - (y as number);
  return order * dir || a.pc - b.pc;
}

const MEMBERSHIP: { value: Membership; label: string }[] = [
  { value: "all", label: "All" },
  { value: "verified", label: "Verified index systems" },
  { value: "gaia", label: "Gaia only" },
];

type Props = {
  index: IndexV2;
  rows: readonly GaiaRow[];
  filter: Filter;
  onFilter: (f: Filter) => void;
  selectedId: string | null;
  onSelect: (id: string) => void;
};

export function GaiaTable({ index, rows, filter, onFilter, selectedId, onSelect }: Props) {
  const [sort, setSort] = useState<Sort>({ key: "distance", dir: 1 });
  const [top, setTop] = useState(0);
  const [rowPx, setRowPx] = useState(ROW_PX);
  const body = useRef<HTMLTableSectionElement>(null);
  const shellCounts = useMemo(() => {
    const counts = index.tiles.map(() => 0);
    for (const r of rows) counts[r.shell] = (counts[r.shell] ?? 0) + 1;
    return counts;
  }, [index, rows]);
  const shown = useMemo(
    () => rows.filter((r) => passes(r, filter)).sort((a, b) => compare(a, b, sort)),
    [rows, filter, sort],
  );
  // Spacer heights must match real rows exactly or long scrolls drift: measure one row.
  useLayoutEffect(() => {
    const row = body.current?.querySelector("tr[aria-rowindex]");
    const h = row?.getBoundingClientRect().height;
    if (h && Math.abs(h - rowPx) > 0.01) setRowPx(h);
  });
  const first = Math.max(0, Math.floor(top / rowPx) - OVERSCAN);
  const last = Math.min(shown.length, first + VIEW_ROWS + 2 * OVERSCAN);
  const visible = shown.slice(first, last);

  const toggleShell = (i: number) => {
    const shells = new Set(filter.shells);
    if (shells.has(i)) shells.delete(i);
    else shells.add(i);
    onFilter({ ...filter, shells });
  };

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
    <>
      <div className="stars-filters">
        <fieldset>
          <legend>Distance shells</legend>
          {index.tiles.map((t, i) => (
            <label key={t.file}>
              <input
                type="checkbox"
                checked={filter.shells.has(i)}
                onChange={() => toggleShell(i)}
              />{" "}
              {shellLabel(t)} ({shellCounts[i] ?? 0})
            </label>
          ))}
        </fieldset>
        <fieldset>
          <legend>Systems</legend>
          {MEMBERSHIP.map((m) => (
            <label key={m.value}>
              <input
                type="radio"
                name="stars-membership"
                value={m.value}
                checked={filter.membership === m.value}
                onChange={() => onFilter({ ...filter, membership: m.value })}
              />{" "}
              {m.label}
            </label>
          ))}
        </fieldset>
      </div>
      <p className="stars-help" role="status" aria-live="polite">
        Showing {shown.length.toLocaleString("en")} of {rows.length.toLocaleString("en")} loaded
        stars.
      </p>
      <section
        className="stars-vscroll"
        aria-label="Gaia DR3 catalogue rows, scrollable"
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable region must be keyboard-focusable (WCAG 2.1.1).
        tabIndex={0}
        style={{ maxHeight: `${(VIEW_ROWS + 1) * ROW_PX}px` }}
        onScroll={(e) => setTop(e.currentTarget.scrollTop)}
      >
        <table className="stars-table stars-gaia-table" aria-rowcount={shown.length + 1}>
          <caption className="sr-only">
            Gaia DR3 stars within 25 parsecs; distance and absolute magnitude {V2_LABEL}
          </caption>
          <thead>
            <tr aria-rowindex={1}>
              {header("name", "Name or source_id")}
              {header("distance", "Distance (pc) ± 1σ")}
              {header("absG", "Abs. G")}
              {header("gMag", "G mag")}
              {header("bpRp", "BP − RP")}
              {header("status", "Index match")}
            </tr>
          </thead>
          <tbody ref={body}>
            {first > 0 && (
              // biome-ignore lint/a11y/noAriaHiddenOnFocusable: a spacer row holds nothing focusable; hiding it keeps it out of the row count.
              <tr aria-hidden="true" className="stars-spacer">
                <td colSpan={6} style={{ height: `${first * rowPx}px` }} />
              </tr>
            )}
            {visible.map((r, i) => {
              const id = gaiaId(r);
              return (
                <tr
                  key={r.sourceId}
                  aria-rowindex={first + i + 2}
                  className={id === selectedId ? "is-selected" : undefined}
                >
                  <th scope="row">
                    <button
                      type="button"
                      className="stars-pick"
                      aria-pressed={id === selectedId}
                      onClick={() => onSelect(id)}
                    >
                      {displayName(r)}
                    </button>
                  </th>
                  <td className="num">
                    {r.pc.toFixed(3)} ± {r.pcError.toPrecision(2)}
                  </td>
                  <td className="num">{r.absG.toFixed(2)}</td>
                  <td className="num">{r.gMag.toFixed(3)}</td>
                  <td className="num">
                    {r.bpRp === null ? (
                      <span className="stars-missing">none</span>
                    ) : (
                      r.bpRp.toFixed(3)
                    )}
                  </td>
                  <td>{membershipLabel(r)}</td>
                </tr>
              );
            })}
            {last < shown.length && (
              // biome-ignore lint/a11y/noAriaHiddenOnFocusable: a spacer row holds nothing focusable; hiding it keeps it out of the row count.
              <tr aria-hidden="true" className="stars-spacer">
                <td colSpan={6} style={{ height: `${(shown.length - last) * rowPx}px` }} />
              </tr>
            )}
          </tbody>
        </table>
      </section>
    </>
  );
}

/** Details for a Gaia-only star (index-matched rows use the index details instead). */
export function GaiaDetails({ row, index }: { row: GaiaRow; index: IndexV2 }) {
  const tile = index.tiles[row.shell];
  return (
    <>
      <h2 id="stars-details-heading">{displayName(row)}</h2>
      <p className="stars-sub">
        Gaia DR3 star{tile ? `, ${shellLabel(tile)} shell` : ""}. {membershipLabel(row)}.
      </p>
      <dl className="stars-facts">
        <dt>Gaia DR3 source_id</dt>
        <dd className="num">{row.sourceId}</dd>
        <dt>Distance ({V2_LABEL})</dt>
        <dd className="num">
          {row.pc.toFixed(3)} ± {row.pcError.toPrecision(2)} pc
        </dd>
        <dt>Parallax (measured)</dt>
        <dd className="num">
          {row.parallaxMas.toFixed(4)} ± {row.parallaxErrorMas.toFixed(4)} mas
        </dd>
        <dt>Position (epoch 2016.0, ICRS)</dt>
        <dd className="num">
          RA {row.raDeg.toFixed(5)}°, Dec {row.decDeg.toFixed(5)}°
        </dd>
        <dt>Heliocentric x, y, z (pc, ICRS axes; derived)</dt>
        <dd className="num">{row.xyzPc.map((v) => v.toFixed(3)).join(", ")}</dd>
        <dt>Proper motion (measured)</dt>
        <dd className="num">
          {row.pmraMasYr.toFixed(2)}, {row.pmdecMasYr.toFixed(2)} mas/yr (RA·cos Dec, Dec)
        </dd>
        <dt>G magnitude (measured)</dt>
        <dd className="num">{row.gMag.toFixed(3)}</dd>
        <dt>Absolute G ({V2_LABEL}, no extinction)</dt>
        <dd className="num">{row.absG.toFixed(2)}</dd>
        <dt>BP − RP colour</dt>
        <dd className="num">{row.bpRp === null ? "Not in Gaia DR3" : row.bpRp.toFixed(3)}</dd>
        <dt>Radial velocity</dt>
        <dd className="num">
          {row.rvKms === null ? "Not in Gaia DR3" : `${row.rvKms.toFixed(2)} km/s`}
        </dd>
      </dl>
      <p className="stars-help">
        Values from {index.citation}, retrieved {index.retrieved}. Not checked by hand; the distance
        error is first-order and grows unreliable as σϖ/ϖ approaches 10%.
      </p>
    </>
  );
}
