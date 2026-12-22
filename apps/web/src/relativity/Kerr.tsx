import { type CSSProperties, type RefObject, useEffect, useId, useRef, useState } from "react";
import { getEntry } from "../education/relativityEntries";
import { KERR_LIMITS, type KerrView, type RelEngine } from "./engine";
import { KerrImageView } from "./KerrImage";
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
// TASK-0082 adds the ray-traced image (KerrImage.tsx) and the HCI-0080 fixes: glossed terms up
// front (M1), spin direction and edge labels on the plot (M2), the r_s bridge (M3), one citation
// per source (L6), slider value text and a quiet summary announcement (L7).
/** Per-value provenance tags; the citations are given once, in the section's footnote (L6). */
const KERR = "Established theory [1]";
const SHADOW = "Established theory [2]";
const POINTS = KERR_LIMITS.defaultShadowPoints;
const DEG = Math.PI / 180;
const SPIN_REASON = "0.998 is the Thorne limit; at a* = 1 the two horizons would merge.";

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

/** One line for screen readers after the inputs settle (HCI-0080 L7). */
function summary(v: KerrView): string {
  const alpha = Array.from(v.shadowAlphaM, (a) => a / v.unitM);
  const beta = Array.from(v.shadowBetaM, (b) => b / v.unitM);
  const e = extent(alpha, beta);
  const offset = (e.left + e.right) / 2;
  const shift =
    Math.abs(offset) < 0.01
      ? "centred"
      : `shifted ${fmt(Math.abs(offset), 3)} ${offset > 0 ? "right" : "left"}`;
  return `a* ${fmt(v.spin)}, ${fmt(v.inclinationRad / DEG)}°: shadow ${fmt(e.right - e.left, 3)} wide, ${fmt(e.top - e.bottom, 3)} tall, ${shift}; prograde ISCO ${fmt(v.iscoProM / v.unitM, 3)} GM/c².`;
}

function useSettledAnnouncement(v: KerrView | undefined): string {
  const [text, setText] = useState("");
  const first = useRef(true);
  useEffect(() => {
    if (!v) return;
    if (first.current) {
      first.current = false;
      return;
    }
    const t = setTimeout(() => setText(summary(v)), 500);
    return () => clearTimeout(t);
  }, [v]);
  return text;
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
  const announcement = useSettledAnnouncement(v);
  const shown = (fn: (v: KerrView) => string) => (v ? fn(v) : "…");
  return (
    <section className="rel-section" aria-labelledby="rel-kerr">
      <h2 id="rel-kerr" tabIndex={-1}>
        Spinning black hole (Kerr): spin squashes the shadow
      </h2>
      <p className="rel-model">
        <Tag>Model</Tag> Kerr: an isolated, uncharged, spinning black hole in vacuum, with no
        accretion disk, seen by a distant observer. Radii are Boyer–Lindquist coordinates in units
        of GM/c², not distances you could measure with a ruler. The Schwarzschild radius used above
        is r_s = 2 GM/c², so at a* = 0 these match the non-spinning sections: the ISCO at 6 GM/c² is
        the 3 r_s shown under Lensing, and the photon orbit at 3 GM/c² is the 1.5 r_s photon sphere.
      </p>
      <div className="rel-howto">
        <h3>How to read this</h3>
        <p>
          The <strong>shadow</strong> is the dark patch a distant camera would see against bright
          light behind the hole: light aimed inside it falls in. <strong>Prograde</strong> means
          going round the same way as the hole spins, <strong>retrograde</strong> the opposite way.
          Spin also <strong>drags space</strong> round with it (frame dragging), fastest near the
          hole.
        </p>
      </div>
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
            rangeReason={SPIN_REASON}
            valueText={(x) =>
              x === 0 ? "a* 0, not spinning" : `a* ${fmt(x)} of the 0.998 maximum`
            }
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
            valueText={(x) => `${fmt(x)}° from the spin axis`}
            hint="Angle between the spin axis and your line of sight: 0° looks down the axis, 90° sees the equator edge-on."
          />
          <LogField
            label="Black hole mass"
            unit="M☉"
            min={1}
            max={1e10}
            value={massMsun}
            onChange={setMass}
            valueText={(x) => `${fmt(x)} solar masses`}
            hint="Mass sets only the scale: the GM/c² values are the same for every mass."
          />
          <LogField
            label="Frame-dragging radius"
            unit="GM/c²"
            min={1.1}
            max={1000}
            value={dragX}
            onChange={setDragX}
            valueText={(x) => `${fmt(x)} GM/c² from the centre, on the equator`}
            hint="Spin drags space round with it. Pick a radius on the equator to see how fast space turns there. It must be outside the outer horizon (2 GM/c² at a* = 0, down to 1.06 at 0.998)."
          />
          <QueryError error={q.error} />
        </div>
        <Shadow v={v} />
      </div>
      <p className="sr-only" role="status">
        {announcement}
      </p>
      <dl className="facts rel-facts rel-kerr-facts" aria-label="Spinning black hole values">
        <Fact label="Outer (event) horizon r₊: nothing inside gets out" tag={KERR}>
          {shown((v) => lengthText(v.outerHorizonM, v.unitM))}
        </Fact>
        <Fact label="Inner horizon r₋" tag={KERR}>
          {shown((v) =>
            v.innerHorizonM === 0
              ? "none (a* = 0; the limiting root is 0)"
              : lengthText(v.innerHorizonM, v.unitM),
          )}
        </Fact>
        <Fact label="Ergosphere edge at the equator (inside it nothing can stay still)" tag={KERR}>
          {shown((v) => lengthText(v.ergosphereM, v.unitM))}
        </Fact>
        <Fact label="Photon orbit, prograde (light circles the hole here)" tag={KERR}>
          {shown((v) => lengthText(v.photonProM, v.unitM))}
        </Fact>
        <Fact label="Photon orbit, retrograde" tag={KERR}>
          {shown((v) => lengthText(v.photonRetroM, v.unitM))}
        </Fact>
        <Fact
          label="ISCO, prograde (innermost stable circular orbit: the closest stable orbit for gas)"
          tag={KERR}
        >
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
        Efficiency is the fraction of rest-mass energy an ideal thin disk radiates before its gas
        reaches the ISCO. ω is how fast space itself is dragged round, in distant-observer time.
      </p>
      <ol className="rel-sources" aria-label="Sources for the values">
        <li>[1] Kerr 1963; Bardeen, Press &amp; Teukolsky 1972.</li>
        <li>[2] Bardeen 1973; the outline is sampled at {POINTS} points.</li>
      </ol>
      <KerrImageView engine={engine} v={v} />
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
/** Width/height below this counts as visibly flattened (HCI-0080 L4). */
export const FLAT_RATIO = 0.98;

/**
 * SVG text size in viewBox units that renders at 0.8125 rem whatever the plot's width, so the
 * axis labels follow the reader's text size (HCI-0080 L5).
 */
function useSvgFont(ref: RefObject<SVGSVGElement | null>): number {
  const [font, setFont] = useState(13);
  useEffect(() => {
    const svg = ref.current;
    if (!svg || typeof ResizeObserver !== "function") return;
    const update = () => {
      const width = svg.getBoundingClientRect().width;
      const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      if (width > 0) setFont(Math.min(40, Math.max(10, (0.8125 * rem * SIZE) / width)));
    };
    const ro = new ResizeObserver(update);
    ro.observe(svg);
    update();
    return () => ro.disconnect();
  }, [ref]);
  return font;
}

/** Curved arrow round the centre: the equator's rotation as seen from here (HCI-0080 M2). */
function SpinArrow({ inclinationRad }: { inclinationRad: number }) {
  const rx = 1.7 * scale;
  const ry = Math.max(0.12 * rx, rx * Math.cos(inclinationRad));
  const cx = sx(0);
  const cy = sy(0);
  // Near (lower) half, drawn left to right: the prograde (left) side comes towards you.
  const d = `M ${cx - rx} ${cy} A ${rx} ${ry} 0 0 0 ${cx + rx} ${cy}`;
  return (
    <g className="rel-kerr-spin">
      <path d={d} markerEnd="url(#rel-kerr-arrow)" />
      <path d={`M ${cx + rx} ${cy} A ${rx} ${ry} 0 0 0 ${cx - rx} ${cy}`} strokeDasharray="3 4" />
    </g>
  );
}

function Shadow({ v }: { v: KerrView | undefined }) {
  const titleId = useId();
  const wordsId = useId();
  const svgRef = useRef<SVGSVGElement | null>(null);
  const font = useSvgFont(svgRef);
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
  const offset = box ? (box.left + box.right) / 2 : 0;
  const sided = box !== undefined && Math.abs(offset) >= 0.01;
  const flat = box !== undefined && (box.right - box.left) / (box.top - box.bottom) < FLAT_RATIO;
  const clampX = (x: number) => Math.min(SIZE - PAD - 40, Math.max(PAD + 40, x));
  const edgeY = sy(-SPAN + 0.9);
  return (
    <figure className="rel-chart rel-kerr-shadow">
      <svg
        ref={svgRef}
        viewBox={`0 0 ${SIZE} ${SIZE}`}
        role="img"
        aria-labelledby={titleId}
        aria-describedby={wordsId}
        style={{ "--kerr-svg-font": `${font.toFixed(2)}px` } as CSSProperties}
      >
        <title id={titleId}>
          {v
            ? `Shadow outline at a* = ${fmt(v.spin)}, inclination ${fmt(v.inclinationRad / DEG)}°`
            : "Shadow outline"}
        </title>
        <defs>
          <marker
            id="rel-kerr-arrow"
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth="7"
            markerHeight="7"
            orient="auto-start-reverse"
          >
            <path d="M 0 0 L 10 5 L 0 10 z" className="rel-kerr-arrowhead" />
          </marker>
        </defs>
        <g className="rel-axis">
          {TICKS.map((t) => (
            <g key={t}>
              <line x1={sx(t)} x2={sx(t)} y1={PAD} y2={SIZE - PAD} className="rel-grid" />
              <line x1={PAD} x2={SIZE - PAD} y1={sy(t)} y2={sy(t)} className="rel-grid" />
              <text x={sx(t)} y={SIZE - PAD + 4 + font} textAnchor="middle">
                {t}
              </text>
              <text x={PAD - 6} y={sy(t) + font / 3} textAnchor="end">
                {t}
              </text>
            </g>
          ))}
          <text x={mid} y={SIZE - 6} textAnchor="middle">
            α (GM/c²)
          </text>
          <text x={font} y={mid} textAnchor="middle" transform={`rotate(-90 ${font} ${mid})`}>
            β (GM/c²)
          </text>
        </g>
        {Number.isFinite(circle) ? (
          <circle cx={sx(0)} cy={sy(0)} r={circle * scale} className="rel-kerr-circle" />
        ) : null}
        {points ? <polygon points={points} className="rel-kerr-outline" /> : null}
        {v && v.spin > 0 ? <SpinArrow inclinationRad={v.inclinationRad} /> : null}
        <g className="rel-kerr-centre">
          <line x1={sx(0) - 6} x2={sx(0) + 6} y1={sy(0)} y2={sy(0)} />
          <line x1={sx(0)} x2={sx(0)} y1={sy(0) - 6} y2={sy(0) + 6} />
        </g>
        {box && sided ? (
          <g className="rel-kerr-edge-labels">
            <text x={clampX(sx(box.left))} y={edgeY} textAnchor="middle">
              {flat ? "prograde (flattened)" : "prograde side"}
            </text>
            <text x={clampX(sx(box.right))} y={edgeY + font * 1.2} textAnchor="middle">
              retrograde side
            </text>
          </g>
        ) : null}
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
            Non-spinning shadow, {Number.isFinite(circle) ? fmt(2 * circle, 4) : "…"} GM/c² across
            (radius √27)
          </li>
          <li>
            <svg width="32" height="10" aria-hidden="true">
              <line x1="10" x2="22" y1="5" y2="5" className="rel-kerr-centre-key" />
            </svg>
            Centre of the black hole; β runs along the projected spin axis
          </li>
          {v && v.spin > 0 ? (
            <li>
              <svg width="32" height="10" aria-hidden="true">
                <path
                  d="M 2 5 L 26 5"
                  className="rel-kerr-spin-key"
                  markerEnd="url(#rel-kerr-arrow)"
                />
              </svg>
              Spin: the near side moves left to right, so the left side comes towards you
            </li>
          ) : null}
        </ul>
        <Tag>{`${SHADOW}, ${POINTS} sampled points`}</Tag>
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
      <p className="rel-kerr-words" id={wordsId}>
        {words}
      </p>
    </figure>
  );
}
