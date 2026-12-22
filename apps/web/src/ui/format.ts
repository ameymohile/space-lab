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

/**
 * Parse a user-entered decimal (accepts 1.5, 1,5e3 is rejected, 6.4e23 accepted).
 * Returns null when the text is not a finite number.
 */
export function parseDecimal(text: string): number | null {
  const t = text.trim().replace(/\s+/g, "");
  if (t === "" || !/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(t)) return null;
  const v = Number(t);
  return Number.isFinite(v) ? v : null;
}

/**
 * Snap a value within 0.05 % of a bound to the exact bound, so a learner typing the
 * rounded limit shown in a label is not rejected by floating-point rounding.
 */
export function snapToBounds(v: number, min: number, max: number): number {
  const tol = 5e-4;
  if (Math.abs(v - min) <= Math.abs(min) * tol) return min;
  if (Math.abs(v - max) <= Math.abs(max) * tol) return max;
  return v;
}
