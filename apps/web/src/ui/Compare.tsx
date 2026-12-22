import { type Dispatch, type SetStateAction, useEffect, useMemo, useRef, useState } from "react";
import type { Body, Vec3 } from "../model";
import {
  AU_M,
  distanceBetween,
  fixed,
  isNum,
  norm,
  referenceBody,
  referenceName,
  relativeMass,
  SECONDS_PER_DAY,
  significant,
} from "./format";

/** At most 2 Hz while running, so the table can be read and is not a moving target. */
const RUNNING_INTERVAL_MS = 500;

/** One body's comparable readings, all computed from the same snapshot copy. */
export type BodyRow = {
  index: number;
  name: string;
  generated: boolean;
  /**
   * TASK-0101: center-to-center distance in AU from `reference`, the top of the body's host chain,
   * or from a star pair's centre of mass when the chain reaches a pair host (TASK-0110); null for
   * a body with no host.
   */
  distanceAu: number | null;
  reference: string | null;
  /** Barycentric speed in km/s. */
  speedKmS: number | null;
  /** Mass in kg, the sort key. */
  massKg: number;
  /** TASK-0101: mass in the body's own unit, M☉ for stars and black holes, M⊕ otherwise. */
  mass: { value: number; symbol: "M☉" | "M⊕"; words: string };
  /** TASK-0031: osculating period about the host (or pair) in days; null without one or if unbound. */
  periodDays: number | null;
};

/** What distances are measured from: one body, or a star pair's centre of mass (wasm-v1.16). */
export type Reference = {
  /** "the Sun", "Star 1", or "Star 1 and Star 2 (both stars)". */
  name: string;
  /** The body, or the pair's barycentre, in the snapshot frame. */
  positionM: Vec3;
  /** The single reference body; null for a pair. */
  body: Body | null;
  /** The two stars when the reference is a pair's centre of mass. */
  pair: readonly [Body, Body] | null;
};

/** "Star 1 and Star 2 (both stars)": how the UI names a pair host (TASK-0110). */
export const pairName = (a: Body, b: Body) => `${a.name} and ${b.name} (both stars)`;

/** The pair host of `body` as two bodies, or null (wasm-v1.16 `derived.pair`). */
export function pairOf(
  bodies: readonly Body[],
  body: Body | undefined,
): readonly [Body, Body] | null {
  const pair = body?.derived.pair ?? null;
  const a = pair ? bodies[pair[0]] : undefined;
  const b = pair ? bodies[pair[1]] : undefined;
  return a && b ? [a, b] : null;
}

/**
 * TASK-0101's reference, following the TASK-0110 pair host: walk the host chain (wasm-v1.5) to
 * its top, but stop at the first body that orbits a star pair and measure from that pair's centre
 * of mass (mass-weighted mean of the two stars' snapshot positions; display only). A moon of a
 * circumbinary planet is therefore measured from the pair too. Null without any host.
 */
export function hostReference(bodies: readonly Body[], index: number): Reference | null {
  const seen = new Set<number>();
  let at = index;
  for (;;) {
    seen.add(at);
    const pair = pairOf(bodies, bodies[at]);
    if (pair) {
      const [a, b] = pair;
      const m = a.massKg + b.massKg;
      const positionM = a.positionM.map(
        (x, k) => (a.massKg * x + b.massKg * (b.positionM[k] as number)) / m,
      ) as unknown as Vec3;
      return { name: pairName(a, b), positionM, body: null, pair };
    }
    const up = bodies[at]?.derived.host ?? null;
    if (up === null || seen.has(up) || !bodies[up]) break;
    at = up;
  }
  if (at === index) return null;
  // Same top-of-chain body as format.ts referenceBody when no pair is involved.
  const top = referenceBody(bodies, index) ?? (bodies[at] as Body);
  return { name: referenceName(top), positionM: top.positionM, body: top, pair: null };
}

export function compareRow(bodies: readonly Body[], index: number): BodyRow {
  const body = bodies[index] as Body;
  const reference = hostReference(bodies, index);
  const from = reference ? distanceBetween(body.positionM, reference.positionM) : null;
  const speed = norm(body.velocityMS);
  return {
    index,
    name: body.name,
    generated: body.generated,
    distanceAu: isNum(from) ? from / AU_M : null,
    reference: reference ? reference.name : null,
    speedKmS: isNum(speed) ? speed / 1000 : null,
    massKg: body.massKg,
    mass: relativeMass(body),
    periodDays: isNum(body.derived.periodS) ? body.derived.periodS / SECONDS_PER_DAY : null,
  };
}

/** The distance column's heading: the one reference all rows share, if they do. */
export function distanceLabel(rows: readonly BodyRow[]): string {
  const names = new Set(rows.flatMap((r) => (r.reference === null ? [] : [r.reference])));
  const [only] = names;
  return names.size === 1 && only ? `Distance from ${only}` : "Distance from host star";
}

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

type Key = "name" | "distanceAu" | "speedKmS" | "massKg" | "periodDays";
type Sort = { key: Key; dir: "ascending" | "descending" } | null;

const COLUMNS: readonly { key: Key; label: string; unit?: string }[] = [
  { key: "name", label: "Body" },
  { key: "distanceAu", label: "Distance", unit: "AU" },
  { key: "speedKmS", label: "Speed", unit: "km/s" },
  { key: "massKg", label: "Mass", unit: "M☉ or M⊕" },
  { key: "periodDays", label: "Orbital period", unit: "days" },
];

function compare(a: BodyRow, b: BodyRow, sort: Sort): number {
  if (!sort) return a.index - b.index;
  const sign = sort.dir === "ascending" ? 1 : -1;
  if (sort.key === "name") return sign * a.name.localeCompare(b.name);
  const x = a[sort.key];
  const y = b[sort.key];
  // Values that do not apply (a host's distance from itself) stay last in either direction.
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
  sort,
  setSort,
}: CompareProps & { sort: Sort; setSort: Dispatch<SetStateAction<Sort>> }) {
  const shown = useThrottled(bodies, RUNNING_INTERVAL_MS, running);
  const rows = useMemo(
    () => shown.map((_, i) => compareRow(shown, i)).sort((a, b) => compare(a, b, sort)),
    [shown, sort],
  );
  const distance = distanceLabel(rows);
  const mixed = distance === "Distance from host star";
  const labelOf = (key: Key) =>
    key === "distanceAu" ? distance : (COLUMNS.find((c) => c.key === key)?.label ?? key);

  const toggle = (key: Key) =>
    setSort((s) =>
      s?.key === key
        ? { key, dir: s.dir === "ascending" ? "descending" : "ascending" }
        : { key, dir: key === "name" ? "ascending" : "descending" },
    );
  const order = sort
    ? `Sorted by ${labelOf(sort.key).toLowerCase()}, ${sort.dir}.`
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
            barycenter. Distance is center to center from the top of each body's host chain
            {mixed ? ", named in each row" : ""}. Mass is in solar masses (M☉) for stars and black
            holes and in Earth masses (M⊕, 5.972 × 10²⁴ kg) otherwise. Orbital period is osculating,
            around each body's host. Select a row to inspect that body.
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
                    {labelOf(c.key)} {c.unit && <span className="compare-unit">({c.unit})</span>}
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
                    <NotApplicable why="not applicable: no host, so distances are measured from this body" />
                  ) : (
                    <>
                      {fixed(r.distanceAu, 3)}
                      {mixed && <span className="pick-note"> from {r.reference}</span>}
                    </>
                  )}
                </td>
                <td className="compare-num num">{fixed(r.speedKmS, 3)}</td>
                <td className="compare-num num">
                  {significant(r.mass.value, 4, true)}{" "}
                  <span aria-hidden="true">{r.mass.symbol}</span>
                  <span className="sr-only">{r.mass.words}</span>
                </td>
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
