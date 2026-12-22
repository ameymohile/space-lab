import { type Dispatch, type SetStateAction, useEffect, useMemo, useRef, useState } from "react";
import type { Body } from "../model";
import { AU_M, distanceBetween, fixed, isNum, norm, SECONDS_PER_DAY, significant } from "./format";

/** At most 2 Hz while running, so the table can be read and is not a moving target. */
const RUNNING_INTERVAL_MS = 500;

/** One body's comparable readings, all computed from the same snapshot copy. */
export type BodyRow = {
  index: number;
  name: string;
  generated: boolean;
  /** Center-to-center distance from the Sun in AU; null for the Sun or without a Sun. */
  distanceAu: number | null;
  /** Barycentric speed in km/s. */
  speedKmS: number | null;
  /** Mass in Earth masses (Earth's catalog mass); null without that unit. */
  earthMasses: number | null;
  /** TASK-0031: osculating period about the host in days; null without a host or if unbound. */
  periodDays: number | null;
};

export function bodyRow(body: Body, index: number, sun: Body | undefined, earthKg: number | null) {
  const fromSun = sun && body !== sun ? distanceBetween(body.positionM, sun.positionM) : null;
  const speed = norm(body.velocityMS);
  return {
    index,
    name: body.name,
    generated: body.generated,
    distanceAu: isNum(fromSun) ? fromSun / AU_M : null,
    speedKmS: isNum(speed) ? speed / 1000 : null,
    earthMasses: earthKg === null ? null : body.massKg / earthKg,
    periodDays: isNum(body.derived.periodS) ? body.derived.periodS / SECONDS_PER_DAY : null,
  } satisfies BodyRow;
}

export const sunOf = (bodies: readonly Body[]) => bodies.find((b) => b.name === "Sun");

/** Passes `value` through at once while `live` is false, and at most once per `ms` while true. */
function useThrottled<T>(value: T, ms: number, live: boolean): T {
  const [shown, setShown] = useState(value);
  const last = useRef(0);
  useEffect(() => {
    const show = () => {
      last.current = performance.now();
      setShown(value);
    };
    const wait = live ? last.current + ms - performance.now() : 0;
    if (wait <= 0) return show();
    const timer = setTimeout(show, wait);
    return () => clearTimeout(timer);
  }, [value, ms, live]);
  return live ? shown : value;
}

type Key = "name" | "distanceAu" | "speedKmS" | "earthMasses" | "periodDays";
type Sort = { key: Key; dir: "ascending" | "descending" } | null;

const COLUMNS: readonly { key: Key; label: string; unit?: string }[] = [
  { key: "name", label: "Body" },
  { key: "distanceAu", label: "Distance from the Sun", unit: "AU" },
  { key: "speedKmS", label: "Speed", unit: "km/s" },
  { key: "earthMasses", label: "Mass", unit: "Earth masses" },
  { key: "periodDays", label: "Orbital period", unit: "days" },
];

function compare(a: BodyRow, b: BodyRow, sort: Sort): number {
  if (!sort) return a.index - b.index;
  const sign = sort.dir === "ascending" ? 1 : -1;
  if (sort.key === "name") return sign * a.name.localeCompare(b.name);
  const x = a[sort.key];
  const y = b[sort.key];
  // Values that do not apply (the Sun's distance from itself) stay last in either direction.
  if (x === null || y === null) return x === y ? a.index - b.index : x === null ? 1 : -1;
  return sign * (x - y) || a.index - b.index;
}

function NotApplicable({ why }: { why: string }) {
  return (
    <>
      <span aria-hidden="true">—</span>
      <span className="sr-only">{why}</span>
    </>
  );
}

/**
 * All bodies side by side (HCI-M1a F4), so comparing speeds needs no memory. A plain table,
 * deliberately outside any live region: the numbers change while running and are not announced.
 */
type CompareProps = {
  bodies: readonly Body[];
  selected: string | null;
  onSelect: (name: string) => void;
  running: boolean;
  earthKg: number | null;
};

/**
 * TASK-0062: the table is built only while the disclosure is open. Closed (the default), a
 * snapshot re-renders just the summary instead of 16 rows of formatted values.
 */
export function Compare(props: CompareProps) {
  const [open, setOpen] = useState(false);
  // Kept here, so closing and reopening the table keeps its order.
  const [sort, setSort] = useState<Sort>(null);
  if (props.bodies.length === 0) return null;
  return (
    <details className="compare" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>Compare all bodies</summary>
      {open && <CompareTable {...props} sort={sort} setSort={setSort} />}
    </details>
  );
}

function CompareTable({
  bodies,
  selected,
  onSelect,
  running,
  earthKg,
  sort,
  setSort,
}: CompareProps & { sort: Sort; setSort: Dispatch<SetStateAction<Sort>> }) {
  const shown = useThrottled(bodies, RUNNING_INTERVAL_MS, running);
  const rows = useMemo(() => {
    const sun = sunOf(shown);
    return shown.map((b, i) => bodyRow(b, i, sun, earthKg)).sort((a, b) => compare(a, b, sort));
  }, [shown, earthKg, sort]);

  const toggle = (key: Key) =>
    setSort((s) =>
      s?.key === key
        ? { key, dir: s.dir === "ascending" ? "descending" : "ascending" }
        : { key, dir: key === "name" ? "ascending" : "descending" },
    );
  const order = sort
    ? `Sorted by ${COLUMNS.find((c) => c.key === sort.key)?.label.toLowerCase()}, ${sort.dir}.`
    : "In starting order.";

  return (
    <div className="compare-scroll">
      <table className="compare-table">
        <caption>
          Bodies side by side <span className="sub">{order}</span>
          <span className="sub">
            Distance, speed and orbital period are simulated
            {running ? ", refreshed twice a second while running" : ""}. Mass is the starting input:
            the catalog value, derived from JPL GM, or your edit. Speed is relative to the starting
            barycenter. Orbital period is osculating, around each body's host. Select a row to
            inspect that body.
          </span>
        </caption>
        <thead>
          <tr>
            {COLUMNS.map((c) => (
              <th
                key={c.key}
                scope="col"
                aria-sort={sort?.key === c.key ? sort.dir : undefined}
                className={c.key === "name" ? undefined : "compare-num"}
              >
                <button type="button" className="compare-sort" onClick={() => toggle(c.key)}>
                  <span>
                    {c.label} {c.unit && <span className="compare-unit">({c.unit})</span>}
                  </span>
                  <span aria-hidden="true" className="compare-arrow">
                    {sort?.key === c.key ? (sort.dir === "ascending" ? "▲" : "▼") : "↕"}
                  </span>
                </button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const isSelected = r.name === selected;
            return (
              // The row is a large pointer target; the named button carries keyboard
              // activation (Enter and Space), and its click bubbles here.
              <tr
                key={r.name}
                className={isSelected ? "compare-selected" : undefined}
                onClick={() => onSelect(r.name)}
              >
                <th scope="row">
                  <button
                    type="button"
                    className="compare-pick"
                    aria-current={isSelected ? "true" : undefined}
                  >
                    {r.name}
                    {r.generated && <span className="pick-note"> (generated)</span>}
                  </button>
                </th>
                <td className="compare-num num">
                  {r.distanceAu === null ? (
                    <NotApplicable why="not applicable, the Sun is the reference" />
                  ) : (
                    fixed(r.distanceAu, 3)
                  )}
                </td>
                <td className="compare-num num">{fixed(r.speedKmS, 3)}</td>
                <td className="compare-num num">{significant(r.earthMasses, 4, true)}</td>
                <td className="compare-num num">
                  {r.periodDays === null ? (
                    <NotApplicable why="no orbit: the dominant body, or unbound from its host" />
                  ) : (
                    significant(r.periodDays, 4, true)
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
