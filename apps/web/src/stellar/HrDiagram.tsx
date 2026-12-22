import { useId, useState } from "react";
import { fmt } from "../relativity/units";
import { type Point, SOLAR_LUMINOSITY_W, type Track, type ZamsLine } from "./worker";

// Hertzsprung–Russell diagram: log T_eff (hot on the left) against log L/L☉. The default frame is
// fixed for every mass, so that tracks can be compared, and covers the whole 0.1–100 M☉ model
// domain; "Zoom to this star" fits the frame to the track instead. Shape and line style carry
// every meaning that colour carries (WCAG 1.4.1).
const W = 640;
const H = 440;
const PAD = { left: 64, right: 16, top: 16, bottom: 52 } as const;
/** log10 bounds: T from hot (left) to cool (right), L from bottom to top. */
type Frame = { tHot: number; tCool: number; lMin: number; lMax: number };
const WHOLE: Frame = { tHot: Math.log10(60_000), tCool: Math.log10(1_800), lMin: -4, lMax: 7 };
const T_CANDIDATES = [
  2_000, 2_500, 3_000, 3_500, 4_000, 4_500, 5_000, 5_500, 6_000, 7_000, 8_000, 9_000, 10_000,
  12_000, 15_000, 20_000, 25_000, 30_000, 40_000, 50_000,
];
/** The present Sun: IAU 2015 B3 nominal T_eff 5772 K and 1 L☉ (observed reference). */
export const SUN_TODAY = { tK: 5772, lSun: 1 } as const;

const SUP: Record<string, string> = {
  "-": "⁻",
  "0": "⁰",
  "1": "¹",
  "2": "²",
  "3": "³",
  "4": "⁴",
  "5": "⁵",
  "6": "⁶",
  "7": "⁷",
  "8": "⁸",
  "9": "⁹",
};
const pow10 = (k: number) =>
  k === 0
    ? "1"
    : `10${String(k)
        .split("")
        .map((c) => SUP[c] ?? c)
        .join("")}`;

/** A frame around the track with a margin, at least 0.06 dex in T and 0.3 dex in L. */
function fitFrame(track: Track): Frame {
  let tLo = Number.POSITIVE_INFINITY;
  let tHi = Number.NEGATIVE_INFINITY;
  let lLo = Number.POSITIVE_INFINITY;
  let lHi = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < track.tK.length; i += 1) {
    const t = Math.log10(track.tK[i] ?? Number.NaN);
    const l = Math.log10((track.lW[i] ?? Number.NaN) / SOLAR_LUMINOSITY_W);
    tLo = Math.min(tLo, t);
    tHi = Math.max(tHi, t);
    lLo = Math.min(lLo, l);
    lHi = Math.max(lHi, l);
  }
  const widen = (lo: number, hi: number, min: number): [number, number] => {
    const mid = (lo + hi) / 2;
    const span = Math.max(min, hi - lo);
    return [mid - 0.65 * span, mid + 0.65 * span];
  };
  const [tCool, tHot] = widen(tLo, tHi, 0.06);
  const [lMin, lMax] = widen(lLo, lHi, 0.3);
  return { tHot, tCool, lMin, lMax };
}

/** Temperature ticks inside the frame, at most about seven. */
function tTicks(f: Frame): number[] {
  if (f === WHOLE) return [50_000, 30_000, 20_000, 10_000, 6_000, 4_000, 3_000, 2_000];
  const inside = T_CANDIDATES.filter((t) => {
    const lt = Math.log10(t);
    return lt <= f.tHot && lt >= f.tCool;
  });
  const step = Math.ceil(inside.length / 7);
  return inside.filter((_, i) => i % step === 0);
}

/** Luminosity ticks (log10 L/L☉): whole decades, or 1-2-5 steps when zoomed in. */
function lTicks(f: Frame): number[] {
  if (f === WHOLE) return [-4, -2, 0, 2, 4, 6];
  const steps = f.lMax - f.lMin < 1.5 ? [1, 2, 5] : [1];
  const out: number[] = [];
  for (let k = Math.floor(f.lMin); k <= Math.ceil(f.lMax); k += 1) {
    for (const s of steps) {
      const v = k + Math.log10(s);
      if (v >= f.lMin && v <= f.lMax) out.push(v);
    }
  }
  return out;
}

function lLabel(v: number): string {
  const k = Math.round(v);
  return Math.abs(v - k) < 1e-9 ? pow10(k) : fmt(10 ** v, 2);
}

const square = (cx: number, cy: number, s = 6) =>
  `M${cx - s} ${cy - s}h${2 * s}v${2 * s}h${-2 * s}z`;
const triangle = (cx: number, cy: number, s = 7) =>
  `M${cx} ${cy - s}L${cx + s} ${cy + s * 0.8}L${cx - s} ${cy + s * 0.8}z`;
const diamond = (cx: number, cy: number, s = 7) =>
  `M${cx} ${cy - s}L${cx + s} ${cy}L${cx} ${cy + s}L${cx - s} ${cy}z`;

type Props = {
  massMsun: number;
  zams: ZamsLine | undefined;
  track: Track | undefined;
  now: Point | undefined;
};

/** Legend swatches reuse the plot's own shapes. */
function Swatch({ kind }: { kind: "zams" | "track" | "start" | "end" | "now" | "sun" }) {
  return (
    <svg width="28" height="16" viewBox="0 0 28 16" aria-hidden="true" focusable="false">
      {kind === "zams" ? <path className="star-zams" d="M2 8H26" /> : null}
      {kind === "track" ? <path className="star-track" d="M2 8H26" /> : null}
      {kind === "start" ? <path className="star-start" d={square(14, 8, 5)} /> : null}
      {kind === "end" ? <path className="star-end" d={triangle(14, 8, 6)} /> : null}
      {kind === "now" ? <circle className="star-now" cx="14" cy="8" r="5" /> : null}
      {kind === "sun" ? <path className="star-sun" d={diamond(14, 8, 6)} /> : null}
    </svg>
  );
}

export function HrDiagram({ massMsun, zams, track, now }: Props) {
  const titleId = useId();
  const descId = useId();
  // useId() may contain characters that url(#…) does not accept.
  const clipId = `star-hr-clip-${useId().replace(/[^\w-]/g, "")}`;
  const [zoom, setZoom] = useState(false);
  const f = zoom && track ? fitFrame(track) : WHOLE;
  const x = (tK: number) =>
    PAD.left + ((f.tHot - Math.log10(tK)) / (f.tHot - f.tCool)) * (W - PAD.left - PAD.right);
  const yLog = (logL: number) =>
    H - PAD.bottom - ((logL - f.lMin) / (f.lMax - f.lMin)) * (H - PAD.top - PAD.bottom);
  const y = (lSun: number) => yLog(Math.log10(lSun));
  const path = (tK: Float64Array, lW: Float64Array) => {
    let d = "";
    for (let i = 0; i < tK.length; i += 1) {
      const px = x(tK[i] ?? Number.NaN);
      const py = y((lW[i] ?? Number.NaN) / SOLAR_LUMINOSITY_W);
      d += `${i === 0 ? "M" : "L"}${px.toFixed(1)} ${py.toFixed(1)}`;
    }
    return d;
  };

  const n = track ? track.tK.length : 0;
  const first =
    track && n > 0 ? { t: track.tK[0] ?? 0, l: (track.lW[0] ?? 0) / SOLAR_LUMINOSITY_W } : null;
  const last =
    track && n > 0
      ? { t: track.tK[n - 1] ?? 0, l: (track.lW[n - 1] ?? 0) / SOLAR_LUMINOSITY_W }
      : null;
  const nowL = now ? now.lW / SOLAR_LUMINOSITY_W : null;
  const desc =
    first && last && now && nowL !== null
      ? `The ${fmt(massMsun, 3)} M☉ track runs from ${fmt(first.t, 4)} K and ${fmt(first.l, 3)} L☉ at zero age to ${fmt(last.t, 4)} K and ${fmt(last.l, 3)} L☉ at the end of the main sequence. The marker is at ${fmt(now.tK, 4)} K and ${fmt(nowL, 3)} L☉. The same values are in the tables below.`
      : "The track is loading.";
  return (
    <figure className="rel-chart star-hr">
      <fieldset className="segmented-field">
        <legend>Diagram frame</legend>
        <div className="segmented">
          {(
            [
              [false, "All stars (compare masses)"],
              [true, "Zoom to this star"],
            ] as const
          ).map(([value, label]) => (
            <label key={label} className="seg">
              <input
                type="radio"
                name="star-hr-frame"
                checked={zoom === value}
                onChange={() => setZoom(value)}
              />
              <span>{label}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <ul className="rel-legend" aria-label="Legend">
        <li>
          <Swatch kind="zams" /> Zero-age main sequence, 0.1–100 M☉
        </li>
        <li>
          <Swatch kind="track" /> This star’s main-sequence track
        </li>
        <li>
          <Swatch kind="start" /> Zero age
        </li>
        <li>
          <Swatch kind="end" /> End of the main sequence
        </li>
        <li>
          <Swatch kind="now" /> Chosen age
        </li>
        <li>
          <Swatch kind="sun" /> The Sun today (observed)
        </li>
      </ul>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-labelledby={titleId} aria-describedby={descId}>
        <title id={titleId}>
          {`Hertzsprung–Russell diagram: luminosity against surface temperature, hotter to the left${zoom ? ", zoomed to this star" : ""}`}
        </title>
        <desc id={descId}>{desc}</desc>
        <defs>
          <clipPath id={clipId}>
            <rect
              x={PAD.left}
              y={PAD.top}
              width={W - PAD.left - PAD.right}
              height={H - PAD.top - PAD.bottom}
            />
          </clipPath>
        </defs>
        <g className="rel-axis">
          {tTicks(f).map((t) => (
            <g key={t}>
              <line className="rel-grid" x1={x(t)} x2={x(t)} y1={PAD.top} y2={H - PAD.bottom} />
              <text x={x(t)} y={H - PAD.bottom + 18} textAnchor="middle">
                {t >= 10_000 ? `${t / 1000}k` : t.toLocaleString("en-US")}
              </text>
            </g>
          ))}
          {lTicks(f).map((v) => (
            <g key={v}>
              <line
                className="rel-grid"
                x1={PAD.left}
                x2={W - PAD.right}
                y1={yLog(v)}
                y2={yLog(v)}
              />
              <text x={PAD.left - 8} y={yLog(v) + 4} textAnchor="end">
                {lLabel(v)}
              </text>
            </g>
          ))}
          <text x={(PAD.left + W - PAD.right) / 2} y={H - 10} textAnchor="middle">
            Surface temperature T_eff (K), hotter to the left
          </text>
          <text
            transform={`translate(16 ${(PAD.top + H - PAD.bottom) / 2}) rotate(-90)`}
            textAnchor="middle"
          >
            Luminosity (L☉)
          </text>
        </g>
        <g clipPath={`url(#${clipId})`}>
          {zams ? <path className="star-zams" d={path(zams.tK, zams.lW)} /> : null}
          {track ? <path className="star-track" d={path(track.tK, track.lW)} /> : null}
          <path className="star-sun" d={diamond(x(SUN_TODAY.tK), y(SUN_TODAY.lSun))} />
          {first ? <path className="star-start" d={square(x(first.t), y(first.l))} /> : null}
          {last ? <path className="star-end" d={triangle(x(last.t), y(last.l))} /> : null}
          {now && nowL !== null ? (
            <circle className="star-now" cx={x(now.tK)} cy={y(nowL)} r="7" />
          ) : null}
        </g>
      </svg>
    </figure>
  );
}
