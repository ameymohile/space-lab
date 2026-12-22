import { useId, useState } from "react";
import { getEntry } from "../education";
import { KERR_LIMITS, type KerrView, type RelEngine } from "./engine";
import { Fact, LearnMore, LogField, QueryError, Tag, useQuery } from "./parts";
import {
  describeShadow,
  type Extent,
  extent,
  fmt,
  fmtDuration,
  gmFromMsun,
  rsFromMsun,
} from "./units";

// TASK-0076 "Spinning black hole (Kerr)". Every number comes from the wasm-v1.14 kerr_* exports
// through the relativity worker (ADR-0003); this file only converts units and draws.
const KERR = "Established theory (Kerr 1963; Bardeen, Press & Teukolsky 1972)";
const SHADOW = `Established theory (Bardeen 1973), ${KERR_LIMITS.defaultShadowPoints} sampled points`;
const POINTS = KERR_LIMITS.defaultShadowPoints;
const DEG = Math.PI / 180;

/** "x GM/c² (y km)" for a length in metres. */
function lengthText(m: number, unitM: number): string {
  return `${fmt(m / unitM, 5)} GM/c² (${fmt(m / 1e3, 4)} km)`;
}

const percent = (x: number) => `${fmt(100 * x, 4)}%`;

function DragText({ v }: { v: KerrView }) {
  if (v.frameDraggingRadS === null) {
    return (
      <>
        inside the outer horizon ({fmt(v.outerHorizonM / v.unitM, 5)} GM/c²); choose a larger radius
      </>
    );
  }
  if (v.frameDraggingRadS === 0) return <>0 rad/s (no spin, no dragging)</>;
  return <>{fmt(v.frameDraggingRadS, 4)} rad/s</>;
}

function periodText(v: KerrView): string {
  if (v.frameDraggingRadS === null) return "not defined inside the horizon";
  if (v.frameDraggingRadS === 0) return "never (no spin)";
  return fmtDuration((2 * Math.PI) / v.frameDraggingRadS);
}

export function Kerr({ engine }: { engine: RelEngine }) {
  const [massMsun, setMass] = useState(10);
  const [spin, setSpin] = useState(0.9);
  const [inclinationDeg, setInclination] = useState(90);
  const [dragX, setDragX] = useState(6);
  const gm = gmFromMsun(massMsun);
  // The radius is set in GM/c² = r_s / 2; rsFromMsun is the page's usual unit conversion.
  const dragM = (dragX * rsFromMsun(massMsun)) / 2;
  const q = useQuery(engine, (e) => e.kerr(gm, spin, inclinationDeg * DEG, dragM, POINTS), [
    gm,
    spin,
    inclinationDeg,
    dragM,
  ]);
  const v = q.value;
  const shown = (fn: (v: KerrView) => string) => (v ? fn(v) : "…");
  return (
    <section className="rel-section" aria-labelledby="rel-kerr">
      <h2 id="rel-kerr" tabIndex={-1}>
        Spinning black hole (Kerr): spin squashes the shadow
      </h2>
      <p className="rel-model">
        <Tag>Model</Tag> Kerr: an isolated, uncharged, spinning black hole in vacuum, with no
        accretion disk, seen by a distant observer. Radii are Boyer–Lindquist coordinates in units
        of GM/c² (half the Schwarzschild radius), not distances you could measure with a ruler.
      </p>
      <div className="rel-split">
        <div className="rel-controls">
          <LogField
            label="Spin a*"
            unit="dimensionless"
            min={0}
            max={KERR_LIMITS.maxSpin}
            value={spin}
            onChange={setSpin}
            linear
            hint="a* = Jc/(GM²): 0 is not spinning. The page stops at 0.998, the Thorne limit: a hole fed by a thin disk spins up, but it swallows more of the disk's light that orbits against the spin, which holds a* near 0.998. At a* = 1 the two horizons would merge, so the engine accepts only a* below 1."
          />
          <LogField
            label="Inclination i"
            unit="°"
            min={0}
            max={90}
            value={inclinationDeg}
            onChange={setInclination}
            linear
            hint="Angle between the spin axis and your line of sight: 0° looks down the axis, 90° sees the equator edge-on."
          />
          <LogField
            label="Black hole mass"
            unit="M☉"
            min={1}
            max={1e10}
            value={massMsun}
            onChange={setMass}
            hint="Mass sets only the scale: the GM/c² values are the same for every mass."
          />
          <LogField
            label="Frame-dragging radius"
            unit="GM/c²"
            min={1.1}
            max={1000}
            value={dragX}
            onChange={setDragX}
            hint="On the equator. Must be outside the outer horizon (2 GM/c² at a* = 0, down to 1.06 at 0.998)."
          />
          <QueryError error={q.error} />
        </div>
        <Shadow v={v} />
      </div>
      <dl className="facts rel-facts rel-kerr-facts" aria-label="Spinning black hole values">
        <Fact label="Outer (event) horizon r₊" tag={KERR}>
          {shown((v) => lengthText(v.outerHorizonM, v.unitM))}
        </Fact>
        <Fact label="Inner horizon r₋" tag={KERR}>
          {shown((v) =>
            v.innerHorizonM === 0
              ? "none (a* = 0; the limiting root is 0)"
              : lengthText(v.innerHorizonM, v.unitM),
          )}
        </Fact>
        <Fact label="Ergosphere edge at the equator" tag={KERR}>
          {shown((v) => lengthText(v.ergosphereM, v.unitM))}
        </Fact>
        <Fact label="Photon orbit, prograde" tag={KERR}>
          {shown((v) => lengthText(v.photonProM, v.unitM))}
        </Fact>
        <Fact label="Photon orbit, retrograde" tag={KERR}>
          {shown((v) => lengthText(v.photonRetroM, v.unitM))}
        </Fact>
        <Fact label="ISCO, prograde" tag={KERR}>
          {shown((v) => lengthText(v.iscoProM, v.unitM))}
        </Fact>
        <Fact label="ISCO, retrograde" tag={KERR}>
          {shown((v) => lengthText(v.iscoRetroM, v.unitM))}
        </Fact>
        <Fact label="Radiative efficiency, prograde disk" tag={KERR}>
          {shown((v) => percent(v.efficiencyPro))}
        </Fact>
        <Fact label="Radiative efficiency, retrograde disk" tag={KERR}>
          {shown((v) => percent(v.efficiencyRetro))}
        </Fact>
        <Fact
          label={`Frame-dragging angular velocity ω at ${fmt(v ? v.dragRadiusM / v.unitM : dragX)} GM/c²`}
          tag={KERR}
        >
          {v ? <DragText v={v} /> : "…"}
        </Fact>
        <Fact label="One frame-dragging turn at that radius takes" tag={KERR}>
          {shown(periodText)}
        </Fact>
      </dl>
      <p className="hint">
        Prograde orbits go round in the same direction as the spin, retrograde ones against it.
        Efficiency is the fraction of rest-mass energy an ideal thin disk radiates before its gas
        reaches the ISCO. ω is how fast space itself is dragged round, in distant-observer time.
      </p>
      <LearnMore entry={getEntry("kerr-black-hole")} />
    </section>
  );
}

// ---------- Shadow outline (SVG) ----------

const SIZE = 400;
const PAD = 44;
const SPAN = 8; // GM/c² from the centre to each edge of the plot
const TICKS = [-6, -3, 0, 3, 6];
const sx = (a: number) => PAD + ((a + SPAN) / (2 * SPAN)) * (SIZE - 2 * PAD);
const sy = (b: number) => SIZE - PAD - ((b + SPAN) / (2 * SPAN)) * (SIZE - 2 * PAD);
const scale = (SIZE - 2 * PAD) / (2 * SPAN);

function Shadow({ v }: { v: KerrView | undefined }) {
  const titleId = useId();
  const descId = useId();
  let points = "";
  let box: Extent | undefined;
  let circle = Number.NaN;
  let words = "Calculating the shadow…";
  if (v) {
    const alpha = Array.from(v.shadowAlphaM, (a) => a / v.unitM);
    const beta = Array.from(v.shadowBetaM, (b) => b / v.unitM);
    points = alpha.map((a, i) => `${sx(a).toFixed(2)},${sy(beta[i] ?? 0).toFixed(2)}`).join(" ");
    box = extent(alpha, beta);
    circle = v.schwarzschildShadowM / v.unitM;
    words = describeShadow(box, circle);
  }
  const mid = SIZE / 2;
  return (
    <figure className="rel-chart rel-kerr-shadow">
      <svg viewBox={`0 0 ${SIZE} ${SIZE}`} role="img" aria-labelledby={`${titleId} ${descId}`}>
        <title id={titleId}>
          {v
            ? `Shadow outline at a* = ${fmt(v.spin)}, inclination ${fmt(v.inclinationRad / DEG)}°`
            : "Shadow outline"}
        </title>
        <desc id={descId}>{words}</desc>
        <g className="rel-axis">
          {TICKS.map((t) => (
            <g key={t}>
              <line x1={sx(t)} x2={sx(t)} y1={PAD} y2={SIZE - PAD} className="rel-grid" />
              <line x1={PAD} x2={SIZE - PAD} y1={sy(t)} y2={sy(t)} className="rel-grid" />
              <text x={sx(t)} y={SIZE - PAD + 16} textAnchor="middle">
                {t}
              </text>
              <text x={PAD - 6} y={sy(t) + 4} textAnchor="end">
                {t}
              </text>
            </g>
          ))}
          <text x={mid} y={SIZE - 8} textAnchor="middle">
            α (GM/c²)
          </text>
          <text x={12} y={mid} textAnchor="middle" transform={`rotate(-90 12 ${mid})`}>
            β (GM/c²)
          </text>
        </g>
        {Number.isFinite(circle) ? (
          <circle cx={sx(0)} cy={sy(0)} r={circle * scale} className="rel-kerr-circle" />
        ) : null}
        {points ? <polygon points={points} className="rel-kerr-outline" /> : null}
        <g className="rel-kerr-centre">
          <line x1={sx(0) - 6} x2={sx(0) + 6} y1={sy(0)} y2={sy(0)} />
          <line x1={sx(0)} x2={sx(0)} y1={sy(0) - 6} y2={sy(0) + 6} />
        </g>
      </svg>
      <figcaption>
        <ul className="rel-legend">
          <li>
            <svg width="32" height="10" aria-hidden="true">
              <line x1="0" x2="32" y1="5" y2="5" className="rel-kerr-outline" />
            </svg>
            Edge of the spinning hole's shadow
          </li>
          <li>
            <svg width="32" height="10" aria-hidden="true">
              <line x1="0" x2="32" y1="5" y2="5" className="rel-kerr-circle" />
            </svg>
            Non-spinning shadow, radius √27 ≈ {Number.isFinite(circle) ? fmt(circle, 4) : "…"} GM/c²
          </li>
          <li>
            <svg width="32" height="10" aria-hidden="true">
              <line x1="10" x2="22" y1="5" y2="5" className="rel-kerr-centre-key" />
            </svg>
            Centre of the black hole; β runs along the projected spin axis
          </li>
        </ul>
        <Tag>{SHADOW}</Tag>
      </figcaption>
      <dl className="facts rel-facts" aria-label="Shadow size">
        <Fact label="Shadow width" tag={SHADOW}>
          {box ? `${fmt(box.right - box.left, 4)} GM/c²` : "…"}
        </Fact>
        <Fact label="Shadow height" tag={SHADOW}>
          {box ? `${fmt(box.top - box.bottom, 4)} GM/c²` : "…"}
        </Fact>
        <Fact label="Centre shifted by" tag={SHADOW}>
          {box ? `${fmt((box.left + box.right) / 2, 3)} GM/c² (right is positive)` : "…"}
        </Fact>
      </dl>
      <p className="rel-kerr-words">{words}</p>
    </figure>
  );
}
