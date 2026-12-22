// Display formatting only. Nothing here feeds back into the simulation.
import type { Body, Vec3 } from "../model";

/** Astronomical unit in metres (IAU 2012 Resolution B2, exact). */
export const AU_M = 1.495978707e11;
export const SECONDS_PER_DAY = 86_400;
export const DASH = "—";

export function isNum(v: number | null | undefined): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

const formatters = new Map<string, Intl.NumberFormat>();
function nf(key: string, options: Intl.NumberFormatOptions): Intl.NumberFormat {
  let f = formatters.get(key);
  if (!f) {
    f = new Intl.NumberFormat("en", options);
    formatters.set(key, f);
  }
  return f;
}

/** Replace the ASCII hyphen with a true minus sign so screen readers say "minus". */
const minus = (s: string) => s.replace("-", "\u2212");

export function fixed(v: number | null | undefined, digits: number): string {
  if (!isNum(v)) return DASH;
  const f = nf(`f${digits}`, { minimumFractionDigits: digits, maximumFractionDigits: digits });
  return minus(f.format(v));
}

export function significant(v: number | null | undefined, digits = 4, pad = false): string {
  if (!isNum(v)) return DASH;
  const f = nf(`s${digits}${pad ? "p" : ""}`, {
    maximumSignificantDigits: digits,
    ...(pad ? { minimumSignificantDigits: digits } : {}),
  });
  return minus(f.format(v));
}

export type Scientific = { mantissa: string; exponent: number };

/** Split a value into a 4-significant-digit mantissa and a power of ten. */
export function scientific(v: number | null | undefined, digits = 4): Scientific | null {
  if (!isNum(v)) return null;
  if (v === 0) return { mantissa: "0", exponent: 0 };
  const f = nf(`e${digits}`, {
    notation: "scientific",
    minimumSignificantDigits: digits,
    maximumSignificantDigits: digits,
  });
  let mantissa = "";
  let exponent = "";
  let seenSeparator = false;
  for (const part of f.formatToParts(v)) {
    if (part.type === "exponentSeparator") seenSeparator = true;
    else if (seenSeparator) exponent += part.value;
    else mantissa += part.value;
  }
  return { mantissa: minus(mantissa), exponent: Number(exponent) };
}

const SUPERSCRIPT = "⁰¹²³⁴⁵⁶⁷⁸⁹";
export function superscript(n: number): string {
  const digits = String(Math.abs(n))
    .split("")
    .map((d) => SUPERSCRIPT[Number(d)] ?? d)
    .join("");
  return n < 0 ? `⁻${digits}` : digits;
}

/** Plain-text scientific notation, used in labels and messages. */
export function sciText(v: number | null | undefined, digits = 4): string {
  const s = scientific(v, digits);
  if (!s) return DASH;
  if (s.exponent === 0) return s.mantissa;
  return `${s.mantissa} × 10${superscript(s.exponent)}`;
}

/** Compact, re-parseable e-notation for form drafts, e.g. "3.301e23". */
export function draftText(v: number, digits = 4): string {
  return v.toPrecision(digits).replace("e+", "e");
}

export function norm(v: Vec3): number {
  return Math.hypot(v[0], v[1], v[2]);
}

export function distanceBetween(a: Vec3, b: Vec3): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

export const elapsedDays = (elapsedS: number | null | undefined): number | null =>
  isNum(elapsedS) ? elapsedS / SECONDS_PER_DAY : null;

export function daysText(days: number | null | undefined): string {
  return fixed(days, 1);
}

/** Catalog mass of the named body: the single source of truth for relative mass units. */
export function catalogMass(bodies: readonly Body[], name: string): number | null {
  const kg = bodies.find((b) => b.name === name)?.catalogMassKg;
  return isNum(kg) && kg > 0 ? kg : null;
}

/** Longest accepted numeric draft. Bounded in the field (maxLength) and in the parser. */
export const MAX_NUMBER_INPUT = 32;

// Linear-time: the decimal point is required before optional fraction digits, so two digit runs
// can never split the same text (review M1a #7).
const DECIMAL = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;

/**
 * Parse a user-entered decimal such as 1.5, .5, 6.4e23 or 6.4E-3. Leading and trailing spaces are
 * ignored; embedded spaces, commas and over-long text are rejected. Returns null when the text is
 * not a finite number.
 */
export function parseDecimal(text: string): number | null {
  if (text.length > MAX_NUMBER_INPUT * 2) return null;
  const t = text.trim();
  if (t === "" || t.length > MAX_NUMBER_INPUT || !DECIMAL.test(t)) return null;
  const v = Number(t);
  return Number.isFinite(v) ? v : null;
}

/**
 * Round a limit for display so that typing the displayed number is always accepted:
 * minimums round up, maximums round down.
 */
export function boundText(v: number, side: "min" | "max", digits = 4): string {
  if (!isNum(v) || v === 0) return String(v);
  const unit = 10 ** (Math.floor(Math.log10(Math.abs(v))) - digits + 1);
  const scaled = v / unit;
  const nearest = Math.round(scaled);
  // Values already at a short decimal (e.g. 0.3 or 2) display as-is despite binary roundoff.
  const r =
    Math.abs(scaled - nearest) < 1e-9
      ? nearest
      : side === "min"
        ? Math.ceil(scaled)
        : Math.floor(scaled);
  return draftText(r * unit, digits).replace(/\.?0+(e|$)/, "$1");
}

/**
 * True when `v` lies in [min, max], allowing only binary roundoff from a unit conversion
 * (a few parts in 10^12), never a genuine out-of-range value.
 */
export function inRange(v: number, min: number, max: number): boolean {
  const tol = 1e-12;
  return v >= min - Math.abs(min) * tol && v <= max + Math.abs(max) * tol;
}

/** Clamp a value accepted by `inRange` onto the exact limits, removing conversion roundoff only. */
export function clampRoundoff(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

/** Julian date of the Unix epoch, 1970-01-01T00:00. */
const JD_UNIX_EPOCH = 2440587.5;

/**
 * Calendar date and time of a TDB Julian date, as "2026-01-01 00:00 TDB". This is calendar
 * arithmetic on the TDB time scale itself (no conversion to UTC), so it is labelled TDB.
 */
export function tdbCalendar(jdTdb: number | null | undefined): string {
  if (!isNum(jdTdb)) return DASH;
  const d = new Date(Math.round((jdTdb - JD_UNIX_EPOCH) * 86_400_000));
  if (Number.isNaN(d.getTime())) return DASH;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} TDB`;
}

/** Date of the run's current instant for an epoch preset: epoch plus elapsed simulated time. */
export function runDateJd(
  epochJdTdb: number | null | undefined,
  elapsedS: number | null | undefined,
) {
  return isNum(epochJdTdb) && isNum(elapsedS) ? epochJdTdb + elapsedS / SECONDS_PER_DAY : null;
}

/** Bodies whose Horizons preset value is a whole-system GM (docs/DATA_SOURCES.md). */
export const SYSTEM_MASS_BODIES: ReadonlySet<string> = new Set([
  "Mars",
  "Jupiter",
  "Saturn",
  "Uranus",
  "Neptune",
  "Pluto",
]);

// ---------- TASK-0047 fast time (worker-v1.7): rates in words ----------

export const DAYS_PER_YEAR = 365.25;
const RATE_UNITS = [
  { years: 1e6, short: "Myr/s", long: "million years per second" },
  { years: 1e3, short: "kyr/s", long: "thousand years per second" },
  { years: 1, short: "yr/s", long: "years per second" },
] as const;

/** Rounds to `digits` significant figures and drops trailing zeros ("42", "1.5", "0.31"). */
function sig(v: number, digits: number): string {
  return String(Number(v.toPrecision(digits)));
}

/**
 * A rate in simulated days per real second, short: "1 day/s", "60 days/s", "1 yr/s", "10 kyr/s",
 * "1 Myr/s". Below one year per second it stays in days. Two significant figures for measured
 * values; exact for the offered rates.
 */
export function rateShort(daysPerS: number): string {
  if (!Number.isFinite(daysPerS)) return DASH;
  const years = daysPerS / DAYS_PER_YEAR;
  for (const u of RATE_UNITS) {
    if (years >= u.years * 0.995) return `${sig(years / u.years, 2)} ${u.short}`;
  }
  const d = sig(daysPerS, 2);
  return `${d} ${d === "1" ? "day" : "days"}/s`;
}

/** The same rate in words for screen readers and announcements: "1 thousand years per second". */
export function rateLong(daysPerS: number): string {
  if (!Number.isFinite(daysPerS)) return "an unknown rate";
  const years = daysPerS / DAYS_PER_YEAR;
  for (const u of RATE_UNITS) {
    if (years >= u.years * 0.995) {
      const n = sig(years / u.years, 2);
      return u.years === 1 && n === "1" ? "1 year per second" : `${n} ${u.long}`;
    }
  }
  const d = sig(daysPerS, 2);
  return `${d} ${d === "1" ? "day" : "days"} per second`;
}

/** A period as "27 d" below two years, else "11.9 yr". */
export function periodShort(periodS: number): string {
  const days = periodS / SECONDS_PER_DAY;
  return days < 2 * DAYS_PER_YEAR ? `${sig(days, 2)} d` : `${sig(days / DAYS_PER_YEAR, 3)} yr`;
}

/** "1 hour", "6 hours", "1 day", "30 days": the engine's external step h. */
export function stepText(stepS: number): string {
  if (!(stepS > 0)) return DASH;
  if (stepS < SECONDS_PER_DAY) {
    const h = sig(stepS / 3600, 3);
    return `${h} ${h === "1" ? "hour" : "hours"}`;
  }
  const d = sig(stepS / SECONDS_PER_DAY, 3);
  return `${d} ${d === "1" ? "day" : "days"}`;
}

/** Largest step the worker uses (worker-v1.7 ladder top), and core's local phase limit (rad). */
export const MAX_STEP_S = 30 * SECONDS_PER_DAY;
const MAX_LOCAL_PHASE = 0.1;

/**
 * Why the achieved rate falls short, in words (worker-v1.7). "budget": if some orbit is short
 * enough that the 30-day step must be split into substeps (period below 2π/0.1 x 30 d, about
 * 5.2 years), the shortest orbit is named; otherwise it is computing speed. "encounter": a close
 * pass lowered the step. Null when there is no known reason.
 */
export function rateLimitText(
  limit: "budget" | "encounter" | null,
  bodies: readonly Body[],
  stepS: number,
): string | null {
  if (limit === "encounter") return "a close pass needs smaller steps for a few seconds";
  if (limit !== "budget") return null;
  let shortest: Body | null = null;
  for (const b of bodies) {
    const p = b.derived.periodS;
    if (p !== null && p > 0 && (shortest === null || p < (shortest.derived.periodS ?? p))) {
      shortest = b;
    }
  }
  const limitS = ((2 * Math.PI) / MAX_LOCAL_PHASE) * MAX_STEP_S;
  if (shortest?.derived.periodS && shortest.derived.periodS < limitS) {
    return `limited by the shortest orbit (${shortest.name}, ${periodShort(shortest.derived.periodS)})`;
  }
  return `limited by computing speed (${bodies.length} bodies at ${stepText(stepS)} steps)`;
}

// ---------- TASK-0101 readout identity (WALKTHROUGH-0100 H1, H2, M7, L5) ----------

/** Newtonian constant of gravitation (CODATA 2018), the value the engine uses. */
const G_SI = 6.6743e-11;
/**
 * Earth-mass unit M⊕ = GM⊕ / G with the engine's catalog GM⊕ (JPL DE440), so a catalog Earth is
 * exactly 1 and the unit needs no body named "Earth". About 5.9722 × 10²⁴ kg. Same value as
 * `earth_mass_kg()` in crates/simulation-wasm/src/lab.rs.
 */
export const EARTH_MASS_KG = 3.986_004_355_07e14 / G_SI;
/** Solar-mass unit M☉ = GM☉ / G (DE440 GM☉), bit-identical to astro_models::SOLAR_MASS_KG. */
export const SOLAR_MASS_KG = 1.327_124_400_412_794_2e20 / G_SI;

export const isStarLike = (b: Body) => b.kind === "star" || b.kind === "blackHole";

/** Nova, the planet the "Add a planet" panel adds: generated, with no template or star kind. */
export const isNova = (b: Body) => b.generated && b.originId === null;

/** "1 Earth mass" but "1.000 Earth masses" and "2 Earth masses" (L5). */
export function earthMassesText(text: string): string {
  return `${text} ${text === "1" ? "Earth mass" : "Earth masses"}`;
}

/** A body's mass in the unit that suits it: M☉ for stars and black holes, M⊕ otherwise. */
export function relativeMass(b: Body): { value: number; symbol: "M☉" | "M⊕"; words: string } {
  return isStarLike(b)
    ? { value: b.massKg / SOLAR_MASS_KG, symbol: "M☉", words: "solar masses" }
    : { value: b.massKg / EARTH_MASS_KG, symbol: "M⊕", words: "Earth masses" };
}

/**
 * The body that distances are measured from: the top of `bodies[index]`'s host chain (wasm-v1.5
 * Hill-sphere hosts), so a moon is measured from the star its planet orbits, as from the Sun.
 * Null when the body has no host. A cycle stops at the last new host.
 */
export function referenceBody(bodies: readonly Body[], index: number): Body | null {
  let at = bodies[index]?.derived.host ?? null;
  const seen = new Set([index]);
  while (at !== null) {
    const host = bodies[at];
    if (!host) return null;
    const up = host.derived.host;
    if (up === null || seen.has(up)) return host;
    seen.add(at);
    at = up;
  }
  return null;
}

/** "the Sun", else the body's own name ("Sun (black hole)", "Star 1"). */
export const referenceName = (b: Body) => (b.name === "Sun" ? "the Sun" : b.name);

/** Builder templates 0–17 (wasm-v1.3 `TEMPLATES`); 0–9 carry the catalog body's radius. */
const CATALOG_TEMPLATES = [
  "Mercury",
  "Venus",
  "Earth",
  "Mars",
  "Jupiter",
  "Saturn",
  "Uranus",
  "Neptune",
  "Moon",
  "Pluto",
];
/** Archetypes 10–17: name and measured representative (docs/DATA_SOURCES.md, Builder). */
const ARCHETYPES: Record<number, readonly [string, string]> = {
  10: ["Super-Earth", "Kepler-10 b"],
  11: ["Mini-Neptune", "GJ 1214 b"],
  12: ["Hot Jupiter", "HD 209458 b"],
  13: ["Ice giant", "GJ 436 b"],
  14: ["Ocean world", "LHS 1140 b"],
  15: ["Rocky world", "Mars"],
  16: ["Asteroid", "1 Ceres"],
  17: ["Comet", "1P/Halley's nucleus"],
};
/** wasm-v1.3 star kind 4, the present-day Sun with observed (IAU nominal) values. */
const PRESENT_SUN_KIND = 4;

export type Source = { tag: string; text: string };

/** Where a body's radius comes from, by its origin (H1): Nova's text is for Nova alone. */
export function radiusSource(b: Body): Source {
  if (b.kind === "blackHole")
    return {
      tag: "Approximation",
      text: "Schwarzschild radius 2GM/c², used only as the contact radius. It changes with the mass.",
    };
  if (isNova(b))
    return { tag: "Generated", text: "From Earth's bulk density, so it changes with Nova's mass." };
  if (!b.generated)
    return { tag: "Measured (JPL/NASA)", text: "Fixed. Mass edits do not change it." };
  const id = b.originId ?? -1;
  if (b.kind === "star") {
    if (id === PRESENT_SUN_KIND)
      return {
        tag: "Observed",
        text: "The present-day Sun's radius (IAU 2015 nominal). Fixed: mass edits do not change it.",
      };
    return b.stellarProvenance === "evolved"
      ? {
          tag: "Evolved (Hurley et al. 2000)",
          text: "From the main-sequence model at this mass and age, so it changes with both.",
        }
      : {
          tag: "Zero-age fit (Tout et al. 1996)",
          text: "From the zero-age main-sequence fit at this mass, so it changes with the mass.",
        };
  }
  const catalog = CATALOG_TEMPLATES[id];
  if (catalog)
    return {
      tag: "Measured (JPL/NASA)",
      text: `${catalog}'s catalog radius, kept by the ${catalog} template. Fixed: mass edits do not change it.`,
    };
  const archetype = ARCHETYPES[id];
  if (archetype) {
    const rule =
      id >= 16
        ? "at constant density"
        : "by the Chen & Kipping (2017) mass-radius power law for its class";
    return {
      tag: "Template, scaled with mass",
      text: `${archetype[0]} template: the measured radius of ${archetype[1]}, scaled ${rule}.`,
    };
  }
  return { tag: "Generated", text: "Set by the body's template." };
}

/** Where a body's starting distance comes from (H1). */
export function orbitSource(b: Body, epoch: boolean): string {
  if (isNova(b)) return "Chosen when Nova was added, on an idealized circular orbit.";
  if (b.generated) return "Set when this body was added with Build: its distance from its host.";
  return epoch
    ? "At the epoch, from JPL Horizons state vectors."
    : "Catalog semi-major axis, used as a circular orbit.";
}

/**
 * Merges seen in the run so far, from consecutive snapshots (M7). A merge is the only way a run
 * loses a body while its clock moves forward: every edit restarts at day 0. A clock that goes
 * back starts a new run with no merges.
 */
export type MergeWatch = Readonly<{
  elapsedS: number;
  count: number;
  /** Bodies lost to merges in this run. */
  merges: number;
  /** End of the step in which the latest merge was first seen; null before any merge. */
  lastByS: number | null;
}>;

export function watchMerges(
  prev: MergeWatch | null,
  s: Readonly<{ elapsedS: number; bodies: readonly unknown[] }>,
): MergeWatch {
  const count = s.bodies.length;
  if (!prev || !(s.elapsedS >= prev.elapsedS))
    return { elapsedS: s.elapsedS, count, merges: 0, lastByS: null };
  const lost = s.elapsedS > prev.elapsedS ? prev.count - count : 0;
  return lost > 0
    ? { elapsedS: s.elapsedS, count, merges: prev.merges + lost, lastByS: s.elapsedS }
    : { ...prev, elapsedS: s.elapsedS, count };
}
// ---------- end TASK-0101 ----------
