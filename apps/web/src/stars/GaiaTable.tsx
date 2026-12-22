// Virtualised, sortable, filterable table of the Gaia DR3 25 pc catalogue (catalog-v2 view,
// TASK-0084). Only the rows in view (plus overscan) are in the DOM; aria-rowcount and
// aria-rowindex tell assistive technology the full size and each row's place in it.
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  compareGaiaRows,
  type Filter,
  type GaiaRow,
  type GaiaSort,
  type GaiaSortKey,
  gaiaId,
  type IndexV2,
  type Membership,
  membershipLabel,
  passes,
  shellLabel,
  V2_LABEL,
} from "./catalogV2";

type SortKey = GaiaSortKey;
type Sort = GaiaSort;

/** Expected row height; the rendered height is measured and used once known. */
export const ROW_PX = 40;
const VIEW_ROWS = 14;
const OVERSCAN = 8;

const displayName = (r: GaiaRow) => r.name ?? `Gaia DR3 ${r.sourceId}`;

const MEMBERSHIP: { value: Membership; label: string }[] = [
  { value: "all", label: "All" },
  { value: "verified", label: "Verified index systems" },
  { value: "members", label: "Other members of index systems" },
  { value: "gaia", label: "Gaia only" },
];

/** The visible Gaia credit line (CLAUDE-0092 L6), from the licence and citation of index.json. */
export function GaiaCredit({ index, className }: { index: IndexV2; className?: string }) {
  const licence = /CC BY-NC 3\.0 IGO/.test(index.licence) ? "CC BY-NC 3.0 IGO" : index.licence;
  return (
    <span className={`stars-gaia-credit${className ? ` ${className}` : ""}`}>
      Gaia DR3 data: Credit: ESA, Gaia DPAC ({licence}).
    </span>
  );
}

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
  // CLAUDE-0092 L4: the row whose button has focus stays mounted when it scrolls out of view.
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const body = useRef<HTMLTableSectionElement>(null);
  const shellCounts = useMemo(() => {
    const counts = index.tiles.map(() => 0);
    for (const r of rows) counts[r.shell] = (counts[r.shell] ?? 0) + 1;
    return counts;
  }, [index, rows]);
  const shown = useMemo(
    () => rows.filter((r) => passes(r, filter)).sort((a, b) => compareGaiaRows(a, b, sort)),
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
  const focusedAt = focusedId === null ? -1 : shown.findIndex((r) => r.sourceId === focusedId);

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
          <tbody ref={body}>{bodyRows()}</tbody>
        </table>
      </section>
    </>
  );

  /**
   * The window's rows plus, when it has scrolled out, the focused row at its true place, with
   * spacer rows for the gaps. Rows keep their keys and relative order, so React never has to move
   * the focused row's node (moving a focused node would drop focus to <body>).
   */
  function bodyRows() {
    const at = Array.from({ length: last - first }, (_, i) => first + i);
    if (focusedAt >= 0 && (focusedAt < first || focusedAt >= last)) {
      at.push(focusedAt);
      at.sort((x, y) => x - y);
    }
    const out: React.ReactNode[] = [];
    let cursor = 0;
    const gap = (to: number) => {
      if (to > cursor)
        out.push(
          // biome-ignore lint/a11y/noAriaHiddenOnFocusable: a spacer row holds nothing focusable; hiding it keeps it out of the row count.
          <tr key={`gap-${out.length}`} aria-hidden="true" className="stars-spacer">
            <td colSpan={6} style={{ height: `${(to - cursor) * rowPx}px` }} />
          </tr>,
        );
    };
    for (const i of at) {
      gap(i);
      out.push(renderRow(shown[i] as GaiaRow, i));
      cursor = i + 1;
    }
    gap(shown.length);
    return out;
  }

  function renderRow(r: GaiaRow, at: number) {
    const id = gaiaId(r);
    return (
      <tr
        key={r.sourceId}
        aria-rowindex={at + 2}
        className={id === selectedId ? "is-selected" : undefined}
      >
        <th scope="row">
          <button
            type="button"
            className="stars-pick"
            aria-pressed={id === selectedId}
            onClick={() => onSelect(id)}
            onFocus={() => setFocusedId(r.sourceId)}
            onBlur={() => setFocusedId((f) => (f === r.sourceId ? null : f))}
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
          {r.bpRp === null ? <span className="stars-missing">none</span> : r.bpRp.toFixed(3)}
        </td>
        <td>{membershipLabel(r)}</td>
      </tr>
    );
  }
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
