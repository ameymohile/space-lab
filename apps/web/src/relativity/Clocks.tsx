import { useId, useState } from "react";
import { getEntry } from "../education/relativityEntries";
import type { RelEngine } from "./engine";
import { Fact, LearnMore, LogField, QueryError, Tag, useQuery } from "./parts";
import { fmt, rsFromMsun } from "./units";

// The rates depend only on r / r_s, so any r_s gives the same numbers; 1 M☉ is used.
const RS = rsFromMsun(1);
const R_MIN = 1.01;
const R_MAX = 100;
const CURVE = Array.from({ length: 121 }, (_, i) => R_MIN * (R_MAX / R_MIN) ** (i / 120));
/** Radii for the table alternative (includes the photon sphere and the ISCO). */
const TABLE_R = [1.01, 1.1, 1.25, 1.5, 2, 3, 5, 10, 30, 100];
const SCHW = "Established theory (Schwarzschild)";

type Rates = { staticRate: number; orbitRate: number | null; redshift: number };

function rateText(rate: number | null, r: number): string {
  if (rate === null) return "no circular orbit inside the photon sphere";
  return r < 3 ? `${fmt(rate, 5)} (unstable orbit)` : fmt(rate, 5);
}

export function Clocks({ engine }: { engine: RelEngine }) {
  const [r, setR] = useState(3);
  const now = useQuery(engine, (e) => e.clock(RS, r * RS), [r]);
  const curve = useQuery(engine, (e) => Promise.all(CURVE.map((x) => e.clock(RS, x * RS))), []);
  const rows = useQuery(engine, (e) => Promise.all(TABLE_R.map((x) => e.clock(RS, x * RS))), []);
  const c = now.value;
  return (
    <section className="rel-section" aria-labelledby="rel-clocks">
      <h2 id="rel-clocks" tabIndex={-1}>
        Clocks: time runs slower near the horizon
      </h2>
      <p className="rel-model">
        <Tag>Model</Tag> Schwarzschild, non-rotating. Each rate compares a local clock with one far
        away. The rates depend only on r / r_s, so they are the same for every mass.
      </p>
      <div className="rel-split">
        <div className="rel-controls">
          <LogField
            label="Radius"
            unit="r_s"
            min={R_MIN}
            max={R_MAX}
            value={r}
            onChange={setR}
            hint="1.5 r_s is the photon sphere; 3 r_s is the innermost stable circular orbit (ISCO)."
          />
          <QueryError error={now.error || curve.error || rows.error} />
          <dl className="facts rel-facts" aria-label="Clock values">
            <Fact label="Hovering (static) clock rate dτ/dt" tag={SCHW}>
              {c ? fmt(c.staticRate, 5) : "…"}
            </Fact>
            <Fact label="Circular-orbit clock rate dτ/dt" tag={SCHW}>
              {c ? rateText(c.orbitRate, r) : "…"}
            </Fact>
            <Fact label="Redshift z of light sent far away" tag={SCHW}>
              {c ? fmt(c.redshift, 5) : "…"}
            </Fact>
            <Fact label="One hour far away, on the hovering clock" tag={SCHW}>
              {c ? `${fmt(60 * c.staticRate, 4)} minutes` : "…"}
            </Fact>
          </dl>
        </div>
        <RateChart r={r} curve={curve.value} rows={rows.value} />
      </div>
      <LearnMore entry={getEntry("gravitational-time-dilation")} />
    </section>
  );
}

const W = 640;
const H = 300;
const M = { l: 56, r: 16, t: 16, b: 48 };
const X = (r: number) => M.l + (Math.log(r / R_MIN) / Math.log(R_MAX / R_MIN)) * (W - M.l - M.r);
const Y = (v: number) => M.t + (1 - v) * (H - M.t - M.b);
const path = (pts: [number, number][]) =>
  pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`).join("");
const GUIDES: [number, string][] = [
  [1.5, "photon sphere"],
  [3, "ISCO"],
];

function RateChart(props: { r: number; curve: Rates[] | undefined; rows: Rates[] | undefined }) {
  const titleId = useId();
  const descId = useId();
  const { curve, rows, r } = props;
  const staticPts: [number, number][] = [];
  const unstable: [number, number][] = [];
  const stable: [number, number][] = [];
  curve?.forEach((v, i) => {
    const x = CURVE[i] ?? R_MIN;
    staticPts.push([X(x), Y(v.staticRate)]);
    if (v.orbitRate !== null) (x < 3 ? unstable : stable).push([X(x), Y(v.orbitRate)]);
  });
  if (unstable.length > 0 && stable[0]) unstable.push(stable[0]);
  // Markers are drawn at the nearest curve sample; the readouts give the exact values.
  let k = -1;
  CURVE.forEach((x, i) => {
    if (k < 0 || Math.abs(Math.log(x / r)) < Math.abs(Math.log((CURVE[k] ?? x) / r))) k = i;
  });
  const mark = curve?.[k];
  const midY = (M.t + H - M.b) / 2;
  return (
    <figure className="rel-chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-labelledby={`${titleId} ${descId}`}>
        <title id={titleId}>Clock rate against radius</title>
        <desc id={descId}>
          Both rates rise towards 1 as the radius grows from 1 to 100 r_s. The hovering clock runs
          at 0.577 at 1.5 r_s and 0.816 at 3 r_s; the orbiting clock is always slower and has no
          circular orbit inside 1.5 r_s. The table below the chart lists the values.
        </desc>
        <g className="rel-axis">
          {[0, 0.25, 0.5, 0.75, 1].map((v) => (
            <g key={v}>
              <line x1={M.l} x2={W - M.r} y1={Y(v)} y2={Y(v)} className="rel-grid" />
              <text x={M.l - 8} y={Y(v) + 4} textAnchor="end">
                {v}
              </text>
            </g>
          ))}
          {[2, 5, 10, 20, 50, 100].map((v) => (
            <text key={v} x={X(v)} y={H - M.b + 18} textAnchor="middle">
              {v}
            </text>
          ))}
          {GUIDES.map(([v, name]) => (
            <g key={v}>
              <line x1={X(v)} x2={X(v)} y1={M.t} y2={H - M.b} className="rel-guide" />
              <text x={X(v) + 4} y={v === 3 ? M.t + 30 : M.t + 12} className="rel-guide-name">
                {name}
              </text>
              <text x={X(v)} y={H - M.b + 18} textAnchor="middle">
                {v}
              </text>
            </g>
          ))}
          <text x={(M.l + W - M.r) / 2} y={H - 8} textAnchor="middle">
            radius r / r_s (logarithmic)
          </text>
          <text x={14} y={midY} textAnchor="middle" transform={`rotate(-90 14 ${midY})`}>
            clock rate dτ/dt
          </text>
        </g>
        <g>
          <path d={path(staticPts)} className="rel-line-static" />
          <path d={path(unstable)} className="rel-line-unstable" />
          <path d={path(stable)} className="rel-line-orbit" />
          {mark ? (
            <>
              <line x1={X(r)} x2={X(r)} y1={M.t} y2={H - M.b} className="rel-now" />
              <circle cx={X(r)} cy={Y(mark.staticRate)} r={5} className="rel-dot-static" />
              {mark.orbitRate !== null ? (
                <rect
                  x={X(r) - 5}
                  y={Y(mark.orbitRate) - 5}
                  width={10}
                  height={10}
                  className="rel-dot-orbit"
                />
              ) : null}
            </>
          ) : null}
        </g>
      </svg>
      <figcaption>
        <ul className="rel-legend">
          <li>
            <svg width="32" height="10" aria-hidden="true">
              <line x1="0" x2="32" y1="5" y2="5" className="rel-line-static" />
            </svg>
            Hovering clock (circle at your radius)
          </li>
          <li>
            <svg width="32" height="10" aria-hidden="true">
              <line x1="0" x2="32" y1="5" y2="5" className="rel-line-orbit" />
            </svg>
            Orbiting clock, stable orbit (square)
          </li>
          <li>
            <svg width="32" height="10" aria-hidden="true">
              <line x1="0" x2="32" y1="5" y2="5" className="rel-line-unstable" />
            </svg>
            Orbiting clock, unstable orbit (1.5 to 3 r_s)
          </li>
        </ul>
        <Tag>{SCHW}</Tag>
      </figcaption>
      <details className="rel-table">
        <summary>Show the chart as a table</summary>
        <table>
          <caption className="sr-only">Clock rates at selected radii</caption>
          <thead>
            <tr>
              <th scope="col">r / r_s</th>
              <th scope="col">Hovering rate</th>
              <th scope="col">Orbiting rate</th>
              <th scope="col">Redshift z</th>
            </tr>
          </thead>
          <tbody>
            {TABLE_R.map((x, i) => {
              const v = rows?.[i];
              return (
                <tr key={x}>
                  <th scope="row" className="num">
                    {x}
                  </th>
                  <td className="num">{v ? fmt(v.staticRate, 5) : "…"}</td>
                  <td className="num">{v ? rateText(v.orbitRate, x) : "…"}</td>
                  <td className="num">{v ? fmt(v.redshift, 5) : "…"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </details>
    </figure>
  );
}
