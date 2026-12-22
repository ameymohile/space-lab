// Unit conversions, slider mappings, formatting and table resampling for the relativity page.
// No relativity formulas live here (ADR-0003): r_s, rates, tides and the deflection come from the
// engine. The only geometry is the thin-lens mapping of the distant observer, stated on the page.

/** Speed of light, exact (NIST CODATA). */
export const C_M_S = 299_792_458;
/** GM of the Sun, JPL SSD astro_par (DE440); the same binary64 value lab.rs uses. */
export const GM_SUN = 1.327_124_400_412_794_2e20;
/**
 * Mass of Sgr A* in solar masses: "M = 4.30 x 10^6 M_sun with a precision of about +-0.25%"
 * (GRAVITY Collaboration 2022, A&A, arXiv:2112.07478 abstract, read 2026-12-22).
 */
export const SGR_A_MSUN = 4.3e6;
export const STANDARD_G = 9.806_65;

/**
 * Converts a mass to the r_s argument the engine takes. This is a unit conversion: the engine's
 * landmarks() returns r_s back, and the readouts display that value, not this one.
 */
export const rsFromMsun = (msun: number): number => (2 * GM_SUN * msun) / (C_M_S * C_M_S);
export const gmFromMsun = (msun: number): number => GM_SUN * msun;

/** A log-scaled slider: position 0..STEPS maps to min..max geometrically. */
export const STEPS = 1000;
export function toPos(value: number, min: number, max: number): number {
  const v = Math.min(max, Math.max(min, value));
  return Math.round((STEPS * Math.log(v / min)) / Math.log(max / min));
}
export function fromPos(pos: number, min: number, max: number): number {
  return min * (max / min) ** (pos / STEPS);
}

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

// One shared formatter: toLocaleString with options builds a new Intl.NumberFormat per call, the
// largest script cost on several pages (TASK-0088). Same output on 200,000 random values.
const FIXED = new Intl.NumberFormat("en-US", { maximumFractionDigits: 10 });

/** n significant figures; scientific "1.23 × 10⁶" outside 1e-3..1e5. */
export function fmt(x: number, sig = 4): string {
  if (!Number.isFinite(x)) return String(x);
  if (x === 0) return "0";
  const a = Math.abs(x);
  if (a >= 1e-3 && a < 1e5) {
    return FIXED.format(Number(x.toPrecision(sig)));
  }
  const [raw, e] = x.toExponential(sig - 1).split("e");
  // Trailing zeros are dropped, as in the fixed-point branch ("1 × 10¹⁰", "4.3 × 10⁶").
  const m = String(Number(raw));
  const exp = String(Number(e))
    .split("")
    .map((ch) => SUP[ch] ?? ch)
    .join("");
  return `${m} × 10${exp}`;
}

/** A length with a readable unit (m, km, au). */
export function fmtLength(m: number): string {
  const AU = 1.495_978_707e11;
  if (m < 1e4) return `${fmt(m)} m`;
  if (m < 1e10) return `${fmt(m / 1e3)} km`;
  return `${fmt(m / AU)} au`;
}

/** An angle with a readable unit (degrees, arcminutes, arcseconds, microarcseconds). */
export function fmtAngle(rad: number): string {
  const deg = (rad * 180) / Math.PI;
  if (deg >= 1) return `${fmt(deg, 3)}°`;
  if (deg * 60 >= 1) return `${fmt(deg * 60, 3)}′`;
  if (deg * 3600 >= 1e-3) return `${fmt(deg * 3600, 3)}″`;
  return `${fmt(deg * 3.6e9, 3)} µas`;
}

// ---------- Deflection table (relativity-ui-v1) ----------

/**
 * The engine's table as uploaded to the GPU: ln α at u = ln(b/b_c − 1), uniform from uMin to uMax
 * (worker.ts tableBOverBc). Interpolating ln α linearly in u has a measured relative error of
 * 4.1e-5 at 512 samples (RELATIVITY.md, "Deflection table").
 */
export type LensTable = { lnAlpha: Float32Array; uMin: number; uMax: number };

export function lensTable(bOverBc: Float64Array, alphaRad: Float64Array): LensTable {
  const n = bOverBc.length;
  const first = bOverBc[0];
  const last = bOverBc[n - 1];
  if (n < 2 || first === undefined || last === undefined)
    throw new Error("Deflection table is empty");
  const uMin = Math.log(first - 1);
  const uMax = Math.log(last - 1);
  const lnAlpha = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = alphaRad[i] ?? Number.NaN;
    const q = bOverBc[i] ?? Number.NaN;
    const expected = uMin + ((uMax - uMin) * i) / (n - 1);
    if (!(a > 0) || Math.abs(Math.log(q - 1) - expected) > 1e-6 * Math.max(1, Math.abs(expected))) {
      throw new Error(`Deflection table sample ${i} is not usable (b/b_c ${q}, alpha ${a})`);
    }
    lnAlpha[i] = Math.log(a);
  }
  return { lnAlpha, uMin, uMax };
}

/**
 * Deflection at b/b_c. Captured (Infinity) below the table's first sample, 1 + 1e-6, where the
 * ray loops more than twice and the table does not apply (and α is NaN exactly at b_c); the
 * weak-field 2 r_s / b beyond its last, 1e4 (relative error below 7.7e-5 there).
 */
export function alphaAt(table: LensTable, q: number, bcOverRs: number): number {
  const u = Math.log(q - 1);
  if (!(u >= table.uMin)) return Number.POSITIVE_INFINITY;
  if (u >= table.uMax) return 2 / (q * bcOverRs);
  const n = table.lnAlpha.length;
  const x = ((u - table.uMin) / (table.uMax - table.uMin)) * (n - 1);
  const i = Math.min(n - 2, Math.floor(x));
  const a0 = table.lnAlpha[i] ?? 0;
  const a1 = table.lnAlpha[i + 1] ?? 0;
  return Math.exp(a0 + (a1 - a0) * (x - i));
}

/** b_c / r_s = 3√3/2, from the engine's landmarks (criticalBM / rsM). */
export type Geometry = { bcOverRs: number; distanceRs: number };

/**
 * Shadow angular radius in the thin-lens picture: sin θ = b_c / D (b = D sin θ, straight-line
 * geometry). This is the shadow the lensing image draws; the readout uses shadowRadiusStaticRad.
 */
export const shadowRadiusRad = ({ bcOverRs, distanceRs }: Geometry): number =>
  Math.asin(Math.min(1, bcOverRs / distanceRs));

/**
 * Exact shadow angular radius for a static observer at D: sin θ = (b_c / D) √(1 − r_s / D)
 * (Synge 1966, MNRAS 131, 463; Perlick & Tsupko 2022, Phys. Rep. 947, 1, eq. 6, read
 * 2026-12-22). √(1 − r_s / D) is passed in as the engine's static clock rate at D
 * (rel_static_rate), so no relativity formula is evaluated here. The arcsin branch holds for
 * D ≥ 1.5 r_s (the page's minimum is 10 r_s); NaN inside that.
 */
export function shadowRadiusStaticRad(g: Geometry, staticRateAtD: number): number {
  if (!(g.distanceRs >= 1.5 && staticRateAtD > 0 && staticRateAtD <= 1)) return Number.NaN;
  return Math.asin(Math.min(1, (g.bcOverRs / g.distanceRs) * staticRateAtD));
}

/**
 * Einstein ring angular radius: the image angle θ at which a ray leaving the observer is bent by
 * α(b) = θ onto the axis behind the black hole, with b = D sin θ. Bisection on b/b_c.
 */
export function einsteinRadiusRad(table: LensTable, g: Geometry): number {
  const theta = (q: number) => Math.asin(Math.min(1, (q * g.bcOverRs) / g.distanceRs));
  const f = (q: number) => alphaAt(table, q, g.bcOverRs) - theta(q);
  let lo = 1 + 1.01e-6;
  let hi = g.distanceRs / g.bcOverRs;
  if (!(f(lo) > 0) || !(f(hi) < 0)) return Number.NaN;
  for (let k = 0; k < 80; k++) {
    const mid = 0.5 * (lo + hi);
    if (f(mid) > 0) lo = mid;
    else hi = mid;
  }
  return theta(0.5 * (lo + hi));
}

/** Half field of view of the lensing view: shows the shadow and the Einstein ring. */
export function halfFov(shadow: number, einstein: number): number {
  const want = Math.max(6 * shadow, Number.isFinite(einstein) ? 1.8 * einstein : 0);
  return Math.min((60 * Math.PI) / 180, want);
}

// ---------- Tides ----------

export type TideVerdict = "outside" | "inside";
/** Where the tidal limit is reached relative to the horizon. */
export const tideVerdict = (spaghettiM: number, rsM: number): TideVerdict =>
  spaghettiM > rsM ? "outside" : "inside";
export const VERDICT_TEXT: Record<TideVerdict, string> = {
  outside: "You would be stretched apart outside the horizon.",
  inside: "You would cross the horizon intact (tides only).",
};

// ---------- Kerr (TASK-0076) ----------
// Display helpers only: every Kerr quantity comes from the kerr_* exports through the worker.

/** A duration with a readable unit (s, min, h, days, years of 365.25 days). */
export function fmtDuration(s: number): string {
  if (!Number.isFinite(s)) return String(s);
  if (s < 60) return `${fmt(s)} s`;
  if (s < 3600) return `${fmt(s / 60)} min`;
  if (s < 86_400) return `${fmt(s / 3600)} h`;
  if (s < 3.155_76e7) return `${fmt(s / 86_400)} days`;
  return `${fmt(s / 3.155_76e7)} years`;
}

/** Bounding box of the shadow polygon, in the units of its coordinates. */
export type Extent = { left: number; right: number; bottom: number; top: number };

export function extent(alpha: ArrayLike<number>, beta: ArrayLike<number>): Extent {
  let left = Number.POSITIVE_INFINITY;
  let right = Number.NEGATIVE_INFINITY;
  let bottom = Number.POSITIVE_INFINITY;
  let top = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < alpha.length; i++) {
    const a = alpha[i] ?? Number.NaN;
    const b = beta[i] ?? Number.NaN;
    left = Math.min(left, a);
    right = Math.max(right, a);
    bottom = Math.min(bottom, b);
    top = Math.max(top, b);
  }
  return { left, right, bottom, top };
}

/** Signed percentage change, worded: "7% narrower", "the same width" (below 0.5%). */
function change(ratio: number, more: string, less: string, same: string): string {
  const pct = 100 * (ratio - 1);
  if (Math.abs(pct) < 0.5) return same;
  return `${fmt(Math.abs(pct), 2)}% ${pct > 0 ? more : less}`;
}

/**
 * The shadow in words, from its measured extent (in GM/c²) and the comparison radius (HCI-0080
 * L4: diameters throughout, the comparison first, flattening only when width/height < 0.98).
 * In Bardeen's coordinates α = −λ / sin i, so photons orbiting with the spin (λ > 0) form the left
 * (α < 0) edge. Shifts below 0.01 GM/c² are reported as centred.
 */
export function describeShadow(e: Extent, circleRadius: number): string {
  const width = e.right - e.left;
  const height = e.top - e.bottom;
  const offset = (e.left + e.right) / 2;
  const across = 2 * circleRadius;
  const out = [
    `The shadow is ${fmt(width, 4)} GM/c² wide and ${fmt(height, 4)} GM/c² tall: ` +
      `${change(width / across, "wider", "narrower", "the same width")} and ` +
      // "the same height as", but "7% taller than" (TASK-0104, WALKTHROUGH-0100 L1).
      `${change(height / across, "taller than", "shorter than", "the same height as")} the non-spinning ` +
      `shadow, a circle ${fmt(across, 4)} GM/c² across.`,
  ];
  if (Math.abs(offset) < 0.01) {
    out.push(
      Math.abs(width / height - 1) < 1 - 0.98
        ? "It is centred on the black hole and looks round from here."
        : "It is centred on the black hole.",
    );
    return out.join(" ");
  }
  out.push(
    `Its centre is shifted ${fmt(Math.abs(offset), 3)} GM/c² to the ` +
      `${offset > 0 ? "right" : "left"} of the black hole. The left edge, at ${fmt(e.left, 4)} ` +
      "GM/c², is the prograde side, where light orbits in the same direction as the spin and is " +
      `pulled in; the right edge, at ${fmt(e.right, 4)} GM/c², is the retrograde side, where light ` +
      "orbits against the spin and is pushed out.",
  );
  if (width / height < 0.98) out.push("The prograde side is visibly flattened.");
  return out.join(" ");
}
