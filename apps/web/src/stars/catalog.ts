// Nearby-star catalogue: schema, validation and static geometry (TASK-0046).
//
// This is catalogue geometry, not simulation state. Nothing here touches the Rust model or the
// worker. The JSON in apps/web/public/data/nearby-stars.json is an immutable input: the page
// reads it, validates it and derives display values from copies. Provenance for every value is
// in docs/DATA_SOURCES.md ("Nearby stars (TASK-0046)").

export type Kind = "star" | "white dwarf" | "brown dwarf" | "sub-brown dwarf";
export type Role = "single" | "primary" | "member";

export type Companion = {
  name: string;
  spectralType: string;
  vMag: number | null;
  jMag: number | null;
  massSolar: number | null;
  massRangeSolar: [number, number] | null;
  kind: Kind;
};

export type Verification =
  | {
      status: "verified";
      against: "gaia-dr3-archive";
      gaiaDr3SourceId: string;
      gaiaRaDeg2016: number;
      gaiaDecDeg2016: number;
      fields: string[];
    }
  /**
   * TASK-0094 erratum (CLAUDE-0092 M1): the row's parallax, error and position equal a Gaia DR3
   * source that is a companion of this object, not the object itself. The index values are kept
   * (they are the system's parallax); `componentSourceId` is this object's own source, if any.
   */
  | {
      status: "companion";
      against: "gaia-dr3-archive";
      parallaxSourceId: string;
      parallaxComponent: string;
      gaiaRaDeg2016: number;
      gaiaDecDeg2016: number;
      fields: string[];
      componentSourceId: string | null;
      erratum: string;
    }
  | { status: "unverified"; reason: string };

export type StarRow = {
  id: string;
  name: string;
  aliases: string[];
  system: string | null;
  kind: Kind;
  role: Role;
  raDeg: number;
  decDeg: number;
  raText: string;
  decText: string;
  parallaxMas: number;
  parallaxErrorMas: number;
  parallaxSource: string;
  vMag: number | null;
  jMag: number | null;
  spectralType: string;
  massSolar: number | null;
  massRangeSolar: [number, number] | null;
  companions: Companion[];
  indexSource: string;
  verification: Verification;
};

export type SourceInfo = {
  citation: string;
  url: string | null;
  licence: string;
  checked: boolean;
};

export type Catalog = {
  schema: 1;
  title: string;
  retrieved: string;
  cutoffPc: number;
  epoch: string;
  notes: string[];
  sources: Record<string, SourceInfo>;
  verification: { date: string; method: string; query: string; returnedRows: number };
  rows: StarRow[];
};

// ---------- Geometry ----------

/** Metres per astronomical unit (IAU 2012 B2, exact). */
const AU_M = 149_597_870_700;
/** Metres per parsec: 648000/π au (IAU 2015 B2, exact by definition). */
export const PC_M = (648_000 / Math.PI) * AU_M;
/** Metres per light-year: 365.25 d × 86400 s × c (IAU, exact). */
export const LY_M = 365.25 * 86_400 * 299_792_458;
/** Light-years per parsec, derived from the two exact definitions above (≈ 3.26156). */
export const LY_PER_PC = PC_M / LY_M;

export type Position = {
  /** Distance in parsecs, 1000 / parallax(mas). */
  pc: number;
  /** One-sigma distance uncertainty in parsecs, first order: σd = d · σϖ / ϖ. */
  pcError: number;
  ly: number;
  lyError: number;
  /** Heliocentric Cartesian position on ICRS axes, in parsecs: x to RA 0h, z to the north pole. */
  xyzPc: [number, number, number];
};

/**
 * RA/Dec (degrees, ICRS) and parallax (mas) to heliocentric distance and Cartesian position.
 * The distance error is the first-order propagation of the parallax error; it is a fair
 * description only while σϖ/ϖ is small (at most 1.3%, WISE 1741+2553, in this catalogue; the second-order bias is then about 0.02%).
 * Throws on a non-finite input or a non-positive parallax: no position is better than a wrong one.
 */
export function positionOf(
  raDeg: number,
  decDeg: number,
  parallaxMas: number,
  parallaxErrorMas: number,
): Position {
  for (const v of [raDeg, decDeg, parallaxMas, parallaxErrorMas]) {
    if (!Number.isFinite(v)) throw new Error(`positionOf: non-finite input ${v}`);
  }
  if (parallaxMas <= 0)
    throw new Error(`positionOf: parallax must be positive, got ${parallaxMas}`);
  if (parallaxErrorMas < 0) throw new Error("positionOf: parallax error must not be negative");
  const pc = 1000 / parallaxMas;
  const pcError = (pc * parallaxErrorMas) / parallaxMas;
  const ra = (raDeg * Math.PI) / 180;
  const dec = (decDeg * Math.PI) / 180;
  const c = Math.cos(dec);
  return {
    pc,
    pcError,
    ly: pc * LY_PER_PC,
    lyError: pcError * LY_PER_PC,
    xyzPc: [pc * c * Math.cos(ra), pc * c * Math.sin(ra), pc * Math.sin(dec)],
  };
}

// ---------- Spectral class and approximate colour ----------

export type ClassLetter = "O" | "B" | "A" | "F" | "G" | "K" | "M" | "L" | "T" | "Y" | "D";

/** First class letter of a spectral type ("M5.5Ve" → "M", "DA2" → "D"), or null. */
export function classLetter(spectralType: string): ClassLetter | null {
  const m = /^\s*([OBAFGKMLTYD])/.exec(spectralType);
  return m ? (m[1] as ClassLetter) : null;
}

/**
 * A representative temperature for each class letter O–M: the midpoint of the class range that
 * the Learn panel's "Spectral classes" entry gives (OpenStax Astronomy 2e, 17.3), and that
 * Readout.spectralClass uses. O has no upper bound there, so 35,000 K is used as a model choice.
 * This is a coarse display approximation that ignores the subtype digit. L, T, Y (brown
 * dwarfs) and D (white dwarfs) get no temperature, so no colour is claimed for them.
 */
const CLASS_TEFF_K: Partial<Record<ClassLetter, number>> = {
  O: 35_000,
  B: 20_000,
  A: 8_750,
  F: 6_750,
  G: 5_600,
  K: 4_450,
  M: 3_050,
};

export function representativeTeffK(spectralType: string): number | null {
  const letter = classLetter(spectralType);
  return letter ? (CLASS_TEFF_K[letter] ?? null) : null;
}

// ---------- Lab note ----------

/** The builder's star-mass domain (docs/DATA_SOURCES.md, Builder: clipped to 0.1–100 M☉). */
export const BUILDER_MASS_RANGE: readonly [number, number] = [0.1, 100];

/**
 * True when the page may say the star can be built in the Lab: an ordinary star (not a white or
 * brown dwarf), single or a system's primary, with a published mass (or whole published range)
 * inside the builder's domain.
 */
export function buildableInLab(row: StarRow): boolean {
  if (row.kind !== "star" || row.role === "member") return false;
  const [lo, hi] = BUILDER_MASS_RANGE;
  if (row.massSolar !== null) return row.massSolar >= lo && row.massSolar <= hi;
  if (row.massRangeSolar !== null)
    return row.massRangeSolar[0] >= lo && row.massRangeSolar[1] <= hi;
  return false;
}

// ---------- Validation ----------

const KINDS = new Set<Kind>(["star", "white dwarf", "brown dwarf", "sub-brown dwarf"]);
const ROLES = new Set<Role>(["single", "primary", "member"]);
const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const text = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0;
const finiteOrNull = (v: unknown) => v === null || finite(v);
const rangeOrNull = (v: unknown) =>
  v === null ||
  (Array.isArray(v) && v.length === 2 && finite(v[0]) && finite(v[1]) && v[0] <= v[1]);

/** Every problem found in `data`, as readable strings. An empty list means the catalogue is valid. */
export function catalogProblems(data: unknown): string[] {
  const problems: string[] = [];
  if (!isObj(data)) return ["catalogue is not an object"];
  if (data.schema !== 1) problems.push(`unsupported schema ${String(data.schema)}`);
  if (!finite(data.cutoffPc) || data.cutoffPc <= 0)
    problems.push("cutoffPc is not a positive number");
  // Every string the page displays must be a string (SECURITY-0087 L2: an alias object with
  // toString: null passed validation and threw during render).
  if (!text(data.epoch)) problems.push("epoch missing");
  if (!isObj(data.verification) || !text(data.verification.date) || !text(data.verification.method))
    problems.push("verification date or method missing");
  const sources = isObj(data.sources) ? data.sources : {};
  if (!isObj(data.sources)) problems.push("sources is missing");
  for (const [key, s] of Object.entries(sources)) {
    if (!isObj(s) || !text(s.citation) || !text(s.licence) || typeof s.checked !== "boolean")
      problems.push(`source ${key} lacks citation, licence or checked flag`);
  }
  if (!Array.isArray(data.rows) || data.rows.length === 0) {
    problems.push("rows is missing or empty");
    return problems;
  }
  const names = new Set<string>();
  const ids = new Set<string>();
  const cutoff = finite(data.cutoffPc) ? data.cutoffPc : 0;
  data.rows.forEach((r: unknown, i: number) => {
    const at = isObj(r) && text(r.name) ? r.name : `row ${i}`;
    if (!isObj(r)) {
      problems.push(`${at}: not an object`);
      return;
    }
    for (const k of ["id", "name", "raText", "decText", "spectralType"])
      if (!text(r[k])) problems.push(`${at}: ${k} missing`);
    for (const k of ["raDeg", "decDeg", "parallaxMas", "parallaxErrorMas"])
      if (!finite(r[k])) problems.push(`${at}: ${k} is not a finite number`);
    for (const k of ["vMag", "jMag", "massSolar"])
      if (!finiteOrNull(r[k])) problems.push(`${at}: ${k} must be a finite number or null`);
    if (!rangeOrNull(r.massRangeSolar)) problems.push(`${at}: massRangeSolar malformed`);
    if (!KINDS.has(r.kind as Kind)) problems.push(`${at}: unknown kind ${String(r.kind)}`);
    if (!ROLES.has(r.role as Role)) problems.push(`${at}: unknown role ${String(r.role)}`);
    if (finite(r.raDeg) && (r.raDeg < 0 || r.raDeg >= 360)) problems.push(`${at}: RA out of range`);
    if (finite(r.decDeg) && Math.abs(r.decDeg) > 90) problems.push(`${at}: Dec out of range`);
    if (finite(r.parallaxMas) && finite(r.parallaxErrorMas)) {
      if (r.parallaxMas <= 0 || r.parallaxErrorMas < 0)
        problems.push(`${at}: parallax must be positive with a non-negative error`);
      else if (1000 / r.parallaxMas > cutoff) problems.push(`${at}: beyond ${cutoff} pc`);
    }
    if (!text(r.parallaxSource) || !Object.hasOwn(sources, r.parallaxSource))
      problems.push(`${at}: parallaxSource ${String(r.parallaxSource)} is not a listed source`);
    if (!text(r.indexSource) || !Object.hasOwn(sources, r.indexSource))
      problems.push(`${at}: indexSource ${String(r.indexSource)} is not a listed source`);
    if (text(r.name)) {
      if (names.has(r.name)) problems.push(`${at}: duplicate name`);
      names.add(r.name);
    }
    if (text(r.id)) {
      if (ids.has(r.id)) problems.push(`${at}: duplicate id`);
      ids.add(r.id);
    }
    if (!Array.isArray(r.aliases)) problems.push(`${at}: aliases missing`);
    else if (!r.aliases.every(text)) problems.push(`${at}: every alias must be a string`);
    if (!(r.system === null || text(r.system)))
      problems.push(`${at}: system must be a string or null`);
    if (!Array.isArray(r.companions)) problems.push(`${at}: companions missing`);
    else
      for (const c of r.companions as unknown[]) {
        if (!isObj(c) || !text(c.name) || !text(c.spectralType) || !KINDS.has(c.kind as Kind)) {
          problems.push(`${at}: malformed companion`);
          continue;
        }
        for (const k of ["vMag", "jMag", "massSolar"])
          if (!finiteOrNull(c[k])) problems.push(`${at}: companion ${c.name} ${k} not finite`);
        if (!rangeOrNull(c.massRangeSolar)) problems.push(`${at}: companion ${c.name} range`);
        if (text(c.name)) {
          if (names.has(c.name)) problems.push(`${at}: duplicate name ${c.name}`);
          names.add(c.name);
        }
      }
    const v = r.verification;
    if (!isObj(v)) problems.push(`${at}: verification missing`);
    else if (v.status === "verified") {
      if (r.parallaxSource !== "gaia-dr3")
        problems.push(`${at}: verified rows must take their parallax from gaia-dr3`);
      if (typeof v.gaiaDr3SourceId !== "string" || !/^\d{6,20}$/.test(v.gaiaDr3SourceId))
        problems.push(`${at}: verified row lacks a Gaia DR3 source_id`);
      if (!finite(v.gaiaRaDeg2016) || !finite(v.gaiaDecDeg2016))
        problems.push(`${at}: verified row lacks the Gaia comparison position`);
    } else if (v.status === "companion") {
      if (r.parallaxSource !== "gaia-dr3")
        problems.push(`${at}: companion-parallax rows must take their parallax from gaia-dr3`);
      if (typeof v.parallaxSourceId !== "string" || !/^\d{6,20}$/.test(v.parallaxSourceId))
        problems.push(`${at}: companion-parallax row lacks the parallax source_id`);
      const companions = Array.isArray(r.companions) ? (r.companions as unknown[]) : [];
      if (
        !text(v.parallaxComponent) ||
        !companions.some((c) => isObj(c) && c.name === v.parallaxComponent)
      )
        problems.push(
          `${at}: parallaxComponent ${String(v.parallaxComponent)} is not one of its companions`,
        );
      if (
        !(
          v.componentSourceId === null ||
          (typeof v.componentSourceId === "string" && /^\d{6,20}$/.test(v.componentSourceId))
        )
      )
        problems.push(`${at}: componentSourceId must be a source_id or null`);
      if (!finite(v.gaiaRaDeg2016) || !finite(v.gaiaDecDeg2016))
        problems.push(`${at}: companion-parallax row lacks the Gaia comparison position`);
      if (!text(v.erratum)) problems.push(`${at}: companion-parallax row gives no erratum`);
    } else if (v.status === "unverified") {
      if (!text(v.reason)) problems.push(`${at}: unverified row gives no reason`);
    } else
      problems.push(`${at}: verification status must be "verified", "companion" or "unverified"`);
  });
  return problems;
}

/**
 * Returns a detached, typed copy of the catalogue, or throws with every problem listed (fail
 * visibly). The copy means later changes to the input object cannot reach the page.
 */
export function parseCatalog(data: unknown): Catalog {
  const problems = catalogProblems(data);
  if (problems.length > 0)
    throw new Error(`Nearby-star catalogue is invalid: ${problems.slice(0, 5).join("; ")}`);
  return structuredClone(data) as Catalog;
}

// ---------- Display helpers ----------

/** Short source label for the table: which catalogue the parallax came from and its status. */
export function sourceLabel(row: StarRow): string {
  const status = row.verification.status;
  if (row.parallaxSource === "gaia-dr3") {
    if (status === "verified") return "Gaia DR3 (checked)";
    if (status === "companion") return "Gaia DR3, companion's parallax (checked)";
    return "Gaia DR3 (unverified)";
  }
  return "Cited by index (unverified)";
}

export function massText(m: { massSolar: number | null; massRangeSolar: [number, number] | null }) {
  if (m.massSolar !== null) return `${m.massSolar}`;
  if (m.massRangeSolar !== null) return `${m.massRangeSolar[0]}–${m.massRangeSolar[1]}`;
  return null;
}

/** Sort key for mass: the value, or a range's midpoint for ordering only (never displayed). */
export function massSortKey(row: StarRow): number | null {
  if (row.massSolar !== null) return row.massSolar;
  if (row.massRangeSolar !== null) return (row.massRangeSolar[0] + row.massRangeSolar[1]) / 2;
  return null;
}
