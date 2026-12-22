// Star catalogue v2: the generated Gaia DR3 25 pc set (docs/contracts/catalog-v2.md, view half,
// TASK-0084). Pure functions only: validation, row decoding, derived values, matching to the
// 53-row index and progressive nearest-first loading through an injectable fetch.
//
// The files in apps/web/public/data/stars-v2/ are immutable inputs produced by TASK-0083. The
// page never edits them. Distance, absolute magnitude and xyz are NOT stored there: they are
// derived here from the parallax (1/ϖ, no bias correction) and labelled so on the page.

import type { StarRow } from "./catalog";

export const V2_LABEL = "derived from Gaia parallax (1/ϖ, no bias correction)";

/** Column names, in the contract's order. The file's own `columns` decides the actual order. */
export const V2_COLUMNS = [
  "source_id",
  "ra_deg",
  "dec_deg",
  "parallax_mas",
  "parallax_error_mas",
  "pmra_masyr",
  "pmdec_masyr",
  "phot_g_mean_mag",
  "bp_rp",
  "radial_velocity_kms",
  "name",
] as const;
type Column = (typeof V2_COLUMNS)[number];
const NULLABLE = new Set<Column>(["bp_rp", "radial_velocity_kms", "name"]);

export type TileInfo = {
  file: string;
  minPc: number;
  maxPc: number;
  count: number;
  sha256: string;
};
export type IndexV2 = {
  schema: 2;
  retrieved: string;
  adql: string;
  licence: string;
  citation: string;
  tiles: TileInfo[];
  columns: string[];
};

/** One Gaia row with its derived values. */
export type GaiaRow = {
  sourceId: string;
  raDeg: number;
  decDeg: number;
  parallaxMas: number;
  parallaxErrorMas: number;
  pmraMasYr: number;
  pmdecMasYr: number;
  gMag: number;
  bpRp: number | null;
  rvKms: number | null;
  name: string | null;
  /** Derived: 1000 / ϖ (pc), its first-order 1σ, absolute G and heliocentric ICRS xyz (pc). */
  pc: number;
  pcError: number;
  absG: number;
  xyzPc: [number, number, number];
  /** Index of the tile (distance shell) it came from. */
  shell: number;
  /** Id of the matching row of the 53-row index, or null for a Gaia-only star. */
  indexId: string | null;
  /**
   * True only when the matched index row is verified against the Gaia DR3 archive AND its
   * verified source_id is this row's (CLAUDE-0092 L2: a name-only match is never verified).
   */
  verified: boolean;
  /** Set when this unmatched row belongs to an index system (CLAUDE-0092 L3), else null. */
  member: Member | null;
};

/**
 * Membership of an unmatched Gaia row in a system of the 53-row index. "record": named in a
 * verification record (TASK-0094 erratum: the companion whose parallax was checked, or the
 * object's own source). "position": within MEMBER_RADIUS_DEG of an index row's J2000 position
 * with a parallax within MEMBER_PARALLAX_FRACTION of it; the component is not identified.
 */
export type Member = {
  indexId: string;
  system: string;
  component: string | null;
  basis: "record" | "position";
};

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const text = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0;

/** Column names from `columns`, which may list strings or { name } objects. */
export function columnNames(columns: unknown): string[] | null {
  if (!Array.isArray(columns)) return null;
  const names = columns.map((c) => (typeof c === "string" ? c : isObj(c) ? c.name : null));
  return names.every(text) ? (names as string[]) : null;
}

/** Every problem in an index.json, as readable strings. Empty means valid. */
export function indexProblems(data: unknown): string[] {
  if (!isObj(data)) return ["index is not an object"];
  const problems: string[] = [];
  if (data.schema !== 2) problems.push(`unsupported schema ${String(data.schema)}`);
  for (const k of ["retrieved", "adql", "licence", "citation"])
    if (!text(data[k])) problems.push(`${k} missing`);
  const names = columnNames(data.columns);
  if (!names) problems.push("columns missing or malformed");
  else for (const c of V2_COLUMNS) if (!names.includes(c)) problems.push(`column ${c} missing`);
  if (!Array.isArray(data.tiles) || data.tiles.length === 0) problems.push("tiles missing");
  else
    data.tiles.forEach((t: unknown, i: number) => {
      if (
        !isObj(t) ||
        !text(t.file) ||
        !/^[\w.-]+\.json$/.test(t.file) ||
        !finite(t.minPc) ||
        !finite(t.maxPc) ||
        t.minPc < 0 ||
        t.maxPc <= t.minPc ||
        !Number.isInteger(t.count) ||
        (t.count as number) < 0 ||
        typeof t.sha256 !== "string" ||
        !/^[0-9a-f]{64}$/.test(t.sha256)
      )
        problems.push(`tile ${i} malformed`);
    });
  return problems;
}

export function parseIndex(data: unknown): IndexV2 {
  const problems = indexProblems(data);
  if (problems.length > 0)
    throw new Error(`stars-v2 index.json is invalid: ${problems.slice(0, 5).join("; ")}`);
  // A detached copy: the page never holds a reference into the parsed input.
  const d = structuredClone(data) as IndexV2;
  return { ...d, columns: columnNames(d.columns) as string[] };
}

/** Tiles nearest-first (by minPc), the loading order. */
export const nearestFirst = (tiles: readonly TileInfo[]) =>
  [...tiles].sort((a, b) => a.minPc - b.minPc);

/** Rows of a tile file: a bare array of rows, or an object with a `rows` array. */
export function tileRows(data: unknown): unknown[] | null {
  if (Array.isArray(data)) return data;
  if (isObj(data) && Array.isArray(data.rows)) return data.rows;
  return null;
}

/** Matches a Gaia row to the 53-row index: by source_id first, then by exact name. A name-only
 * match exists for test fixtures; decodeTile never marks it verified. */
export function indexMatcher(rows: readonly StarRow[]) {
  const bySource = new Map<string, StarRow>();
  const byName = new Map<string, StarRow>();
  for (const r of rows) {
    if (r.verification.status === "verified") bySource.set(r.verification.gaiaDr3SourceId, r);
    byName.set(r.name, r);
  }
  return (sourceId: string, name: string | null) =>
    bySource.get(sourceId) ?? (name !== null ? byName.get(name) : undefined) ?? null;
}

/** Angular radius (deg) and fractional parallax window of the positional member rule. The widest
 * real pair is Epsilon Indi A to B, 0.13°; Wolf 424 B's parallax differs from A's by 3.4%. */
export const MEMBER_RADIUS_DEG = 0.15;
export const MEMBER_PARALLAX_FRACTION = 0.05;

/** Finds the index system an unmatched Gaia row belongs to, if any (see Member). */
export function memberFinder(rows: readonly StarRow[]) {
  const byRecord = new Map<string, Member>();
  const systemOf = (r: StarRow) => r.system ?? r.name;
  for (const r of rows) {
    const v = r.verification;
    if (v.status !== "companion") continue;
    const base = { indexId: r.id, system: systemOf(r), basis: "record" as const };
    byRecord.set(v.parallaxSourceId, { ...base, component: v.parallaxComponent });
    if (v.componentSourceId !== null)
      byRecord.set(v.componentSourceId, { ...base, component: r.name });
  }
  const rad = Math.PI / 180;
  const cosRadius = Math.cos(MEMBER_RADIUS_DEG * rad);
  return (g: { sourceId: string; raDeg: number; decDeg: number; parallaxMas: number }) => {
    const known = byRecord.get(g.sourceId);
    if (known) return known;
    let best: { row: StarRow; cos: number } | null = null;
    for (const r of rows) {
      if (Math.abs(g.parallaxMas - r.parallaxMas) > MEMBER_PARALLAX_FRACTION * r.parallaxMas)
        continue;
      const cos =
        Math.sin(g.decDeg * rad) * Math.sin(r.decDeg * rad) +
        Math.cos(g.decDeg * rad) * Math.cos(r.decDeg * rad) * Math.cos((g.raDeg - r.raDeg) * rad);
      if (cos >= cosRadius && (best === null || cos > best.cos)) best = { row: r, cos };
    }
    if (!best) return null;
    return {
      indexId: best.row.id,
      system: systemOf(best.row),
      component: null,
      basis: "position" as const,
    };
  };
}

const SHELL_EPS = 1e-9;

/**
 * Decodes and checks one tile. Throws with the first problems listed (fail visibly): wrong row
 * length, a non-finite or out-of-range value, a non-positive parallax, a row outside the shell,
 * or a row count that disagrees with the index.
 */
export function decodeTile(
  data: unknown,
  tile: TileInfo,
  shell: number,
  columns: readonly string[],
  match: ReturnType<typeof indexMatcher>,
  member: ReturnType<typeof memberFinder> = () => null,
): GaiaRow[] {
  const raw = tileRows(data);
  if (!raw) throw new Error(`${tile.file}: no rows array`);
  const at = Object.fromEntries(V2_COLUMNS.map((c) => [c, columns.indexOf(c)])) as Record<
    Column,
    number
  >;
  const problems: string[] = [];
  const out: GaiaRow[] = [];
  const seen = new Set<string>();
  raw.forEach((r, i) => {
    if (!Array.isArray(r) || r.length !== columns.length) {
      problems.push(`row ${i}: expected ${columns.length} values`);
      return;
    }
    const get = (c: Column) => r[at[c]] as unknown;
    const bad: string[] = [];
    for (const c of V2_COLUMNS) {
      const v = get(c);
      if (c === "source_id" || c === "name") {
        if (!(text(v) || (c === "name" && v === null))) bad.push(c);
      } else if (!(finite(v) || (NULLABLE.has(c) && v === null))) bad.push(c);
    }
    if (bad.length > 0) {
      problems.push(`row ${i}: bad ${bad.join(", ")}`);
      return;
    }
    const ra = get("ra_deg") as number;
    const dec = get("dec_deg") as number;
    const plx = get("parallax_mas") as number;
    const plxErr = get("parallax_error_mas") as number;
    const g = get("phot_g_mean_mag") as number;
    if (ra < 0 || ra >= 360 || Math.abs(dec) > 90 || plx <= 0 || plxErr < 0) {
      problems.push(`row ${i}: position or parallax out of range`);
      return;
    }
    const pc = 1000 / plx;
    // Shell membership (contract amendment 2): minPc < 1000/ϖ ≤ maxPc.
    if (pc <= tile.minPc - SHELL_EPS || pc > tile.maxPc + SHELL_EPS) {
      problems.push(`row ${i}: ${pc.toFixed(3)} pc is outside ${tile.minPc}–${tile.maxPc} pc`);
      return;
    }
    const sourceId = get("source_id") as string;
    // CLAUDE-0092 L2: duplicates inside one tile, not only across tiles.
    if (seen.has(sourceId)) {
      problems.push(`row ${i}: duplicate source_id ${sourceId}`);
      return;
    }
    seen.add(sourceId);
    const name = get("name") as string | null;
    const index = match(sourceId, name);
    const v = index?.verification;
    const verified = v?.status === "verified" && v.gaiaDr3SourceId === sourceId;
    const rad = Math.PI / 180;
    const c = Math.cos(dec * rad);
    out.push({
      sourceId,
      raDeg: ra,
      decDeg: dec,
      parallaxMas: plx,
      parallaxErrorMas: plxErr,
      pmraMasYr: get("pmra_masyr") as number,
      pmdecMasYr: get("pmdec_masyr") as number,
      gMag: g,
      bpRp: get("bp_rp") as number | null,
      rvKms: get("radial_velocity_kms") as number | null,
      name,
      pc,
      pcError: (pc * plxErr) / plx,
      // M = m + 5 log10(ϖ / 100 mas), ϖ in mas (no extinction, no bias correction).
      absG: g + 5 * Math.log10(plx / 100),
      xyzPc: [pc * c * Math.cos(ra * rad), pc * c * Math.sin(ra * rad), pc * Math.sin(dec * rad)],
      shell,
      indexId: index?.id ?? null,
      verified,
      member: index ? null : member({ sourceId, raDeg: ra, decDeg: dec, parallaxMas: plx }),
    });
  });
  if (raw.length !== tile.count) problems.unshift(`${raw.length} rows, index says ${tile.count}`);
  if (problems.length > 0)
    throw new Error(`${tile.file} is invalid: ${problems.slice(0, 3).join("; ")}`);
  return out;
}

/** Selection id of a Gaia row: its index row's id when matched, otherwise "gaia:<source_id>". */
export const gaiaId = (r: GaiaRow) => r.indexId ?? `gaia:${r.sourceId}`;

export type Membership = "all" | "verified" | "members" | "gaia";
export type Filter = { shells: ReadonlySet<number>; membership: Membership };

export function passes(r: GaiaRow, f: Filter): boolean {
  if (!f.shells.has(r.shell)) return false;
  if (f.membership === "verified") return r.verified;
  if (f.membership === "members") return r.indexId === null && r.member !== null;
  if (f.membership === "gaia") return r.indexId === null && r.member === null;
  return true;
}

export function membershipLabel(r: GaiaRow): string {
  if (r.indexId !== null) return r.verified ? "Verified index system" : "Index system (unverified)";
  const m = r.member;
  if (m === null) return "Gaia only";
  if (m.component !== null) return `Member of the ${m.system} system (${m.component})`;
  return `Probable member of the ${m.system} system (position and parallax)`;
}

export type GaiaSortKey = "name" | "distance" | "absG" | "gMag" | "bpRp" | "status";
export type GaiaSort = { key: GaiaSortKey; dir: 1 | -1 };
const GAIA_KEYS: Record<
  GaiaSortKey,
  (
    r: Pick<GaiaRow, "name" | "pc" | "absG" | "gMag" | "bpRp"> & Partial<GaiaRow>,
  ) => number | string | null
> = {
  name: (r) => r.name,
  distance: (r) => r.pc,
  absG: (r) => r.absG,
  gMag: (r) => r.gMag,
  bpRp: (r) => r.bpRp,
  status: (r) => membershipLabel(r as GaiaRow),
};

/**
 * Table order. Missing values (an unnamed row's name, a missing BP − RP) sort last in both
 * directions (CLAUDE-0092 L1); ties fall back to distance, then source_id.
 */
export function compareGaiaRows(
  a: Pick<GaiaRow, "sourceId" | "pc"> & Partial<GaiaRow>,
  b: Pick<GaiaRow, "sourceId" | "pc"> & Partial<GaiaRow>,
  { key, dir }: GaiaSort,
): number {
  const x = GAIA_KEYS[key](a as GaiaRow);
  const y = GAIA_KEYS[key](b as GaiaRow);
  const tie = () => a.pc - b.pc || (a.sourceId < b.sourceId ? -1 : a.sourceId > b.sourceId ? 1 : 0);
  if (x === null || y === null) return x === y ? tie() : x === null ? 1 : -1;
  const order = typeof x === "string" ? x.localeCompare(String(y)) : x - (y as number);
  return order * dir || tie();
}

export const shellLabel = (t: { minPc: number; maxPc: number }) => `${t.minPc}–${t.maxPc} pc`;

async function sha256Hex(bytes: ArrayBuffer): Promise<string | null> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) return null;
  const digest = new Uint8Array(await subtle.digest("SHA-256", bytes));
  return Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join("");
}

export type LoadEvent =
  | { kind: "absent"; reason: string }
  | { kind: "index"; index: IndexV2; total: number }
  | { kind: "tile"; tile: TileInfo; rows: GaiaRow[]; checked: boolean }
  | { kind: "tile-error"; tile: TileInfo; message: string }
  | { kind: "error"; message: string }
  | { kind: "done" };

type Fetch = (url: string) => Promise<Response>;

/**
 * Loads index.json then each tile, nearest shell first, reporting through `emit`. A missing
 * index (HTTP 404, or the SPA fallback page instead of JSON) is "absent", not an error; a request
 * that fails outright (network) is an error. A tile
 * that fails its sha256, count or row checks is reported and skipped; the others still load.
 * Duplicate source_ids across tiles are reported as an error for the later tile.
 */
export async function loadCatalogV2(
  baseUrl: string,
  index53: readonly StarRow[],
  emit: (e: LoadEvent) => void,
  isLive: () => boolean = () => true,
  fetchFn: Fetch = (u) => fetch(u),
): Promise<void> {
  let response: Response;
  try {
    response = await fetchFn(`${baseUrl}index.json`);
  } catch (err) {
    // CLAUDE-0092 L5: the files ship with the build, so a failed request is an error.
    emit({ kind: "error", message: `index.json could not be requested (${String(err)})` });
    return;
  }
  if (!isLive()) return;
  if (response.status === 404) {
    emit({ kind: "absent", reason: "index.json is not present in this build" });
    return;
  }
  if (!response.ok) {
    emit({ kind: "error", message: `index.json: HTTP ${response.status}` });
    return;
  }
  const body = await response.text();
  if (!isLive()) return;
  if (/^\s*</.test(body)) {
    emit({ kind: "absent", reason: "index.json is not present in this build" });
    return;
  }
  let index: IndexV2;
  try {
    index = parseIndex(JSON.parse(body));
  } catch (err) {
    emit({ kind: "error", message: String((err as Error)?.message ?? err) });
    return;
  }
  const tiles = nearestFirst(index.tiles);
  emit({ kind: "index", index, total: tiles.reduce((n, t) => n + t.count, 0) });
  const match = indexMatcher(index53);
  const member = memberFinder(index53);
  const seen = new Set<string>();
  for (const tile of tiles) {
    try {
      const r = await fetchFn(`${baseUrl}${tile.file}`);
      if (!r.ok) throw new Error(`${tile.file}: HTTP ${r.status}`);
      const bytes = await r.arrayBuffer();
      if (!isLive()) return;
      const hash = await sha256Hex(bytes);
      if (hash !== null && hash !== tile.sha256)
        throw new Error(`${tile.file}: sha256 does not match index.json`);
      const shell = index.tiles.indexOf(tile);
      const rows = decodeTile(
        JSON.parse(new TextDecoder().decode(bytes)),
        tile,
        shell,
        index.columns,
        match,
        member,
      );
      const dup = rows.find((row) => seen.has(row.sourceId));
      if (dup) throw new Error(`${tile.file}: duplicate source_id ${dup.sourceId}`);
      for (const row of rows) seen.add(row.sourceId);
      if (!isLive()) return;
      emit({ kind: "tile", tile, rows, checked: hash !== null });
    } catch (err) {
      if (!isLive()) return;
      emit({ kind: "tile-error", tile, message: String((err as Error)?.message ?? err) });
    }
  }
  if (isLive()) emit({ kind: "done" });
}

// ---------- LOD (shared by the shader and CPU picking so they always agree) ----------

/**
 * Point size in CSS px for absolute magnitude `absG` seen from `depth` pc: grows with the log of
 * a pseudo apparent flux, 10^(−0.4 (M − 4.83)) (10 / depth)². A display mapping, not photometry.
 * Below LOD_MIN_PX the point is culled (not drawn, not pickable).
 */
export function lodSizePx(absG: number, depth: number): number {
  const l = -0.4 * (absG - 4.83) + 2 * (1 - Math.log10(Math.max(depth, 1e-3)));
  return Math.min(10, Math.max(0, 4 + 0.6 * l));
}
export const LOD_MIN_PX = 0.8;
