// TASK-0060 graphs over time for the selected body: osculating semi-major axis, distance from its
// host, eccentricity, and the system's |ΔE/E₀| on a log axis. Display only: samples are copies of
// snapshots the UI already receives, taken at most 4 times per wall second into preallocated
// Float64Array rings (graphData.ts), and cleared on every rebuild.
import { type PointerEvent as ReactPointerEvent, useEffect, useId, useRef, useState } from "react";
import { getEntry } from "../education/lab";
import type { Snapshot } from "../model";
import type { Merge } from "../sim/protocol";
import { Tag } from "./bits";
import { sciText, significant, superscript } from "./format";
import {
  dueForSample,
  extent,
  GraphRing,
  logTicks,
  MIN_SAMPLE_MS,
  niceTicks,
  type Sample,
  tickDecimals,
  toCsv,
} from "./graphData";

export const GRAPHS_HEADING_ID = "graphs-heading";
const TABLE_ROWS = 50;
const AU_KM = 149_597_870.7;
const DAYS_PER_YEAR = 365.25;
const W = 360;
const H = 132;
const M = { l: 62, r: 12, t: 10, b: 24 };
const PLOT_W = W - M.l - M.r;
const PLOT_H = H - M.t - M.b;

type Props = {
  snapshot: Snapshot | null;
  /** Name of the selected body. */
  body: string;
  /** Changes on every rebuild (an edit, Reset or load completed): the graphs start over. */
  rebuild: number;
  merges: { latest: readonly Merge[]; seq: number };
};

const tickText = (v: number, step: number) => {
  if (Math.abs(v) >= 1e6) return sciText(v, 3);
  return v.toLocaleString("en-US", {
    minimumFractionDigits: tickDecimals(step),
    maximumFractionDigits: tickDecimals(step),
  });
};

/** SVG path through the finite values; NaN (no value) breaks the line. */
function linePath(n: number, x: (i: number) => number, y: (i: number) => number): string {
  let d = "";
  let pen = false;
  for (let i = 0; i < n; i++) {
    const yi = y(i);
    if (!Number.isFinite(yi)) {
      pen = false;
      continue;
    }
    d += `${pen ? "L" : "M"}${x(i).toFixed(1)} ${yi.toFixed(1)}`;
    pen = true;
  }
  return d;
}

type Series = { name: string; cls: string; value: (i: number) => number };
type PanelProps = {
  title: string;
  axis: string;
  n: number;
  x: (i: number) => number;
  xTicks: { values: number[]; step: number; toX: (v: number) => number };
  series: Series[];
  log: boolean;
  cursor: number;
  noteXs: { x: number; kind: string }[];
};

/** One small multiple: its own y axis, the shared x axis, crosshair and event lines. */
function Panel(p: PanelProps) {
  const titleId = useId();
  let toY: (v: number) => number;
  let yTicks: { y: number; label: string }[];
  if (p.log) {
    const ext = extent(p.n, (i) => p.series[0]?.value(i) ?? Number.NaN, true);
    const t = logTicks(ext?.[0] ?? Number.NaN, ext?.[1] ?? Number.NaN, 5);
    const span = t.maxExp - t.minExp;
    toY = (v) => (v > 0 ? M.t + PLOT_H * (1 - (Math.log10(v) - t.minExp) / span) : Number.NaN);
    yTicks = t.exps.map((e) => ({ y: toY(10 ** e), label: `10${superscript(e)}` }));
  } else {
    let lo = Number.POSITIVE_INFINITY;
    let hi = Number.NEGATIVE_INFINITY;
    for (const s of p.series) {
      const e = extent(p.n, s.value);
      if (e) {
        lo = Math.min(lo, e[0]);
        hi = Math.max(hi, e[1]);
      }
    }
    const t = lo <= hi ? niceTicks(lo, hi, 3) : niceTicks(0, 1, 3);
    const span = t.max - t.min;
    toY = (v) => M.t + PLOT_H * (1 - (v - t.min) / span);
    yTicks = t.values.map((v) => ({ y: toY(v), label: tickText(v, t.step) }));
  }
  const cx = p.cursor >= 0 ? p.x(p.cursor) : null;
  const midY = M.t + PLOT_H / 2;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="graph-panel" role="img" aria-labelledby={titleId}>
      <title id={titleId}>{`${p.title}. The table below lists the values.`}</title>
      <g className="graph-axis">
        {yTicks.map((t) => (
          <g key={t.label}>
            <line x1={M.l} x2={W - M.r} y1={t.y} y2={t.y} className="graph-grid" />
            <text x={M.l - 6} y={t.y + 4} textAnchor="end">
              {t.label}
            </text>
          </g>
        ))}
        {p.xTicks.values.map((v) => (
          <text key={v} x={p.xTicks.toX(v)} y={H - M.b + 15} textAnchor="middle">
            {tickText(v, p.xTicks.step)}
          </text>
        ))}
        <line x1={M.l} x2={W - M.r} y1={H - M.b} y2={H - M.b} className="graph-base" />
        <text x={12} y={midY} textAnchor="middle" transform={`rotate(-90 12 ${midY})`}>
          {p.axis}
        </text>
      </g>
      {p.noteXs.map((note, i) => (
        <line
          // biome-ignore lint/suspicious/noArrayIndexKey: notes are append-only, drawn in order
          key={i}
          x1={note.x}
          x2={note.x}
          y1={M.t}
          y2={H - M.b}
          className={`graph-note graph-note-${note.kind}`}
        />
      ))}
      {p.series.map((s) => (
        <path key={s.name} d={linePath(p.n, p.x, (i) => toY(s.value(i)))} className={s.cls} />
      ))}
      {cx !== null && (
        <g>
          <line x1={cx} x2={cx} y1={M.t} y2={H - M.b} className="graph-cursor" />
          {p.series.map((s) => {
            const y = toY(s.value(p.cursor));
            return Number.isFinite(y) ? (
              <circle key={s.name} cx={cx} cy={y} r={4} className="graph-dot" />
            ) : null;
          })}
        </g>
      )}
    </svg>
  );
}

export function Graphs({ snapshot, body, rebuild, merges }: Props) {
  const [ring] = useState(() => new GraphRing());
  const [version, setVersion] = useState(0);
  const [open, setOpen] = useState(false);
  /** Simulated day being inspected, or null to follow the latest sample. */
  const [inspect, setInspect] = useState<number | null>(null);
  const lastMs = useRef(Number.NEGATIVE_INFINITY);
  const latest = useRef<Snapshot | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const uid = useId();
  latest.current = snapshot;

  // A rebuild starts the graphs over (declared first, so the rebuilt t = 0 sample follows).
  // biome-ignore lint/correctness/useExhaustiveDependencies: rebuild is the trigger
  useEffect(() => {
    ring.clear();
    lastMs.current = Number.NEGATIVE_INFINITY;
    setInspect(null);
    setVersion((v) => v + 1);
  }, [rebuild, ring]);

  // Hot path: at most one push per MIN_SAMPLE_MS, into preallocated rings. A trailing timer
  // records the newest snapshot too, so the last sample before a pause is never lost.
  useEffect(() => {
    if (!snapshot) return;
    const sample = () => {
      timer.current = null;
      const s = latest.current;
      if (!s) return;
      // The clock went backwards without an edit (engine reloaded): a different run.
      const k = ring.length > 0 ? ring.slot(ring.length - 1) : -1;
      if (k >= 0 && s.elapsedS / 86_400 < (ring.day[k] ?? 0)) ring.clear();
      lastMs.current = performance.now();
      if (ring.push(s)) setVersion((v) => v + 1);
    };
    const now = performance.now();
    if (dueForSample(now, lastMs.current)) {
      if (timer.current !== null) clearTimeout(timer.current);
      sample();
    } else if (timer.current === null) {
      timer.current = setTimeout(sample, MIN_SAMPLE_MS - (now - lastMs.current));
    }
  }, [snapshot, ring]);
  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current);
    },
    [],
  );

  // biome-ignore lint/correctness/useExhaustiveDependencies: one note per merged event (seq)
  useEffect(() => {
    if (merges.latest.length === 0) return;
    for (const m of merges.latest) {
      ring.note({
        day: m.timeS / 86_400,
        kind: "merge",
        text: `${m.absorbed} merged into ${m.survivor}`,
      });
    }
    setVersion((v) => v + 1);
  }, [merges.seq, ring]);

  const n = ring.length;
  const cols = ring.body(body);
  const all = snapshot?.bodies ?? [];
  const self = all.find((b) => b.name === body);
  const hostless = self !== undefined && self.derived.host === null;
  const satellite = hostless
    ? undefined
    : all.find((b) => b.derived.host !== null && all[b.derived.host]?.name === body);
  const satName = satellite?.name === "Moon" ? "the Moon" : satellite?.name;
  const entry = getEntry("reading-orbit-graphs");
  const first = n > 0 ? (ring.day[ring.slot(0)] ?? 0) : 0;
  const last = n > 0 ? (ring.day[ring.slot(n - 1)] ?? 0) : 0;
  const cursor = n === 0 ? -1 : inspect === null ? n - 1 : ring.nearest(inspect);
  const current: Sample | null = cursor >= 0 ? ring.sample(cursor, body) : null;

  // Distances in AU, or km for a moon's small orbit.
  const at = (arr: Float64Array | undefined) => (i: number) => arr?.[ring.slot(i)] ?? Number.NaN;
  const aAt = at(cols?.a);
  const rAt = at(cols?.r);
  const dist = extent(n, (i) => Math.max(Math.abs(aAt(i)), Math.abs(rAt(i))));
  const km = dist !== null && dist[1] < 0.01;
  const distUnit = km ? "km" : "AU";
  const toUnit = km ? AU_KM : 1;
  const distText = (v: number) =>
    Number.isFinite(v) ? `${significant(v * toUnit, 7)} ${distUnit}` : "none";
  const years = last > 36_525;
  const xScale = years ? 1 / DAYS_PER_YEAR : 1;
  const xt = niceTicks(first * xScale, Math.max(last, first + 1e-9) * xScale, 4);
  const toX = (v: number) => M.l + (PLOT_W * (v - xt.min)) / (xt.max - xt.min);
  const x = (i: number) => toX((ring.day[ring.slot(i)] ?? 0) * xScale);
  const xTicks = { values: xt.values, step: xt.step, toX };
  const noteXs = ring.notes
    .filter((note) => note.day * xScale >= xt.min)
    .map((note) => ({ x: toX(note.day * xScale), kind: note.kind }));
  const timeText = (day: number) =>
    years ? `year ${significant(day / DAYS_PER_YEAR, 6)}` : `day ${significant(day, 6)}`;
  const readout = current
    ? `${timeText(current.day)}: semi-major axis ${distText(current.a)}, distance from host ${distText(current.r)}, eccentricity ${Number.isFinite(current.e) ? significant(current.e, 5) : "none"}, |ΔE/E₀| ${current.drift > 0 ? sciText(current.drift, 3) : current.drift === 0 ? "0" : "none"}`
    : "No samples yet.";

  const onPointer = (e: ReactPointerEvent<HTMLDivElement>) => {
    const svg = (e.target as Element).closest("svg");
    if (!svg || n === 0) return;
    const box = svg.getBoundingClientRect();
    const vx = ((e.clientX - box.left) / box.width) * W;
    const v = xt.min + ((vx - M.l) / PLOT_W) * (xt.max - xt.min);
    setInspect(v / xScale);
  };

  const download = () => {
    const blob = new Blob([toCsv(ring, body)], { type: "text/csv" });
    const href = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = href;
    a.download = `space-lab-${body.replace(/\W+/g, "-").toLowerCase()}-graphs.csv`;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(href), 0);
  };

  const rows: Sample[] = [];
  if (open) for (let i = Math.max(0, n - TABLE_ROWS); i < n; i++) rows.push(ring.sample(i, body));
  const common = { n, x, xTicks, cursor, noteXs };
  const xAxisName = years ? "simulated years" : "simulated days";

  return (
    <section className="editor graphs" aria-labelledby={GRAPHS_HEADING_ID} data-version={version}>
      <h3 id={GRAPHS_HEADING_ID} tabIndex={-1}>
        Graphs over time
      </h3>
      <details open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
        <summary>Show graphs for {body}</summary>
        <p className="hint">
          <Tag kind="Simulated" /> Simulated values (osculating elements
          {satName
            ? `; ${satName} makes ${body}'s a wobble — that is physics, not noise`
            : "; pulls from other bodies make them vary — that is physics, not noise"}
          ). Energy drift is a <Tag kind="Numerical check" />.
        </p>
        {hostless && (
          <p className="hint">
            {body} has no host (it is the dominant body), so it has no orbital elements; only the
            energy drift is graphed.
          </p>
        )}
        <p className="hint" id={`${uid}-status`}>
          {n === 0
            ? "Nothing recorded yet. Press Play to record."
            : `${n} ${n === 1 ? "sample" : "samples"}, ${timeText(first)} to ${timeText(last)}. Sampled at most 4 times per second of wall time, up to 2000 samples; an edit, Reset or load starts over.`}
        </p>
        {open && n > 0 && (
          <>
            <div
              className="graph-stack"
              onPointerMove={onPointer}
              onPointerLeave={() => setInspect(null)}
            >
              <Panel
                {...common}
                title={`Semi-major axis (solid) and distance from host (dashed) of ${body} against ${xAxisName}`}
                axis={distUnit}
                log={false}
                series={[
                  { name: "a", cls: "graph-line-solid", value: (i) => aAt(i) * toUnit },
                  { name: "r", cls: "graph-line-dashed", value: (i) => rAt(i) * toUnit },
                ]}
              />
              <Panel
                {...common}
                title={`Eccentricity of ${body} against ${xAxisName}`}
                axis="e"
                log={false}
                series={[{ name: "e", cls: "graph-line-solid", value: at(cols?.e) }]}
              />
              <Panel
                {...common}
                title={`System energy drift |ΔE/E₀| on a logarithmic axis against ${xAxisName}`}
                axis="|ΔE/E₀|"
                log
                series={[{ name: "drift", cls: "graph-line-dotted", value: at(ring.drift) }]}
              />
              <p className="graph-xlabel">{xAxisName}</p>
            </div>
            <ul className="graph-legend">
              <li className="graph-key">
                <svg width="32" height="10" aria-hidden="true">
                  <line x1="0" x2="32" y1="5" y2="5" className="graph-line-solid" />
                </svg>
                Semi-major axis a; eccentricity e
              </li>
              <li className="graph-key">
                <svg width="32" height="10" aria-hidden="true">
                  <line x1="0" x2="32" y1="5" y2="5" className="graph-line-dashed" />
                </svg>
                Distance from host r
              </li>
              <li className="graph-key">
                <svg width="32" height="10" aria-hidden="true">
                  <line x1="0" x2="32" y1="5" y2="5" className="graph-line-dotted" />
                </svg>
                |ΔE/E₀| (log)
              </li>
              <li className="graph-key">
                <svg width="32" height="10" aria-hidden="true">
                  <line x1="0" x2="32" y1="5" y2="5" className="graph-note graph-note-merge" />
                </svg>
                Merge
              </li>
              <li className="graph-key">
                <svg width="32" height="10" aria-hidden="true">
                  <line x1="0" x2="32" y1="5" y2="5" className="graph-note graph-note-step" />
                </svg>
                Step-size change
              </li>
            </ul>
            <label className="graph-inspect">
              <span>Inspect a sample</span>
              <input
                type="range"
                min={0}
                max={Math.max(0, n - 1)}
                step={1}
                value={Math.max(0, cursor)}
                aria-valuetext={readout}
                onChange={(e) => {
                  const i = Number(e.target.value);
                  setInspect(i >= n - 1 ? null : (ring.day[ring.slot(i)] ?? null));
                }}
              />
            </label>
            <p className="graph-readout num" data-testid="graph-readout">
              {readout}
            </p>
            {ring.notes.length > 0 && (
              <ul className="graph-notes" aria-label="Events on the graphs">
                {ring.notes.slice(-5).map((note, i) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: notes are append-only
                  <li key={i}>
                    {timeText(note.day)}: {note.text}
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
        {open && (
          <div className="graph-actions">
            <details className="graph-table">
              <summary>Show as table</summary>
              <div className="compare-scroll">
                <table className="compare-table">
                  <caption>
                    Last {rows.length} {rows.length === 1 ? "sample" : "samples"} of {body}
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">{years ? "Year" : "Day"}</th>
                      <th scope="col">a ({distUnit})</th>
                      <th scope="col">r ({distUnit})</th>
                      <th scope="col">e</th>
                      <th scope="col">|ΔE/E₀|</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((s) => (
                      <tr key={s.day}>
                        <th scope="row" className="num">
                          {significant(s.day * xScale, 6)}
                        </th>
                        <td className="num">
                          {Number.isFinite(s.a) ? significant(s.a * toUnit, 7) : "none"}
                        </td>
                        <td className="num">
                          {Number.isFinite(s.r) ? significant(s.r * toUnit, 7) : "none"}
                        </td>
                        <td className="num">
                          {Number.isFinite(s.e) ? significant(s.e, 5) : "none"}
                        </td>
                        <td className="num">
                          {s.drift > 0 ? sciText(s.drift, 3) : s.drift === 0 ? "0" : "none"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
            <button
              type="button"
              className="btn btn-small"
              disabled={n === 0}
              aria-describedby={`${uid}-status`}
              onClick={download}
            >
              Download CSV
            </button>
          </div>
        )}
        {open && entry && (
          <details className="graph-help">
            <summary>{entry.title}</summary>
            <p>{entry.beginner}</p>
            <p>{entry.advanced}</p>
            <p className="hint">{entry.limitations[0]}</p>
          </details>
        )}
      </details>
    </section>
  );
}
