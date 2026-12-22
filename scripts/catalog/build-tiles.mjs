#!/usr/bin/env node
// Manual data preparation only (TASK-0083, docs/contracts/catalog-v2.md). Never run by the app or the gate.
// Turns the raw archive response written by fetch-gaia.mjs into the catalog-v2 distance-shell tiles
// and index.json under apps/web/public/data/stars-v2/. Values are copied, never derived or rounded.
// Usage: node scripts/catalog/build-tiles.mjs <rawDir>
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

export const COLUMNS = [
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
];
const ARCHIVE_COLUMNS = [
  "source_id",
  "ra",
  "dec",
  "parallax",
  "parallax_error",
  "pmra",
  "pmdec",
  "phot_g_mean_mag",
  "bp_rp",
  "radial_velocity",
];
const NULLABLE = new Set(["bp_rp", "radial_velocity"]);
/** Distance shells in pc. A row belongs to the shell with minPc < 1000/parallax <= maxPc. */
export const SHELLS = [
  [0, 5],
  [5, 10],
  [10, 15],
  [15, 20],
  [20, 25],
];
export const LICENCE =
  "CC BY-NC 3.0 IGO (https://creativecommons.org/licenses/by-nc/3.0/igo/). ESA states: 'Gaia data are distributed under the CC BY-NC 3.0 IGO license.' (https://www.cosmos.esa.int/web/gaia-users/license, read 2026-12-22). Credit: ESA, Gaia DPAC. Commercial use needs prior ESA authorisation (https://www.cosmos.esa.int/web/esdc/terms-and-conditions).";
export const CITATION =
  "Gaia Collaboration, Prusti et al. 2016, A&A 595, A1 (The Gaia mission); Gaia Collaboration, Vallenari et al. 2023, A&A 674, A1 (Gaia DR3: Summary of the contents and survey properties). This work has made use of data from the European Space Agency (ESA) mission Gaia (https://www.cosmos.esa.int/gaia), processed by the Gaia Data Processing and Analysis Consortium (DPAC, https://www.cosmos.esa.int/web/gaia/dpac/consortium). Funding for the DPAC has been provided by national institutions, in particular the institutions participating in the Gaia Multilateral Agreement.";

export const tileName = ([min, max]) => `shell-${min}-${max}.json`;
export const sha256 = (text) => createHash("sha256").update(text).digest("hex");

/** JSON.stringify with 2-space indent is also Biome's format, so the gate's lint accepts it as is;
 * the sha256 in index.json covers these exact bytes. */
export function serialiseTile(minPc, maxPc, rows) {
  return `${JSON.stringify({ schema: 2, minPc, maxPc, rows }, null, 2)}\n`;
}

function parseCsv(text) {
  const lines = text.trimEnd().split("\n");
  const header = lines.shift().split(",");
  if (header.join(",") !== ARCHIVE_COLUMNS.join(",")) throw new Error(`header ${header}`);
  return lines.map((line) => {
    if (line.includes('"')) throw new Error(`quoted CSV not expected: ${line}`);
    const cells = line.split(",");
    if (cells.length !== header.length) throw new Error(`bad line ${line}`);
    return Object.fromEntries(header.map((key, i) => [key, cells[i]]));
  });
}

function toNumber(record, key) {
  const text = record[key];
  if (text === "") {
    if (NULLABLE.has(key)) return null;
    throw new Error(`${record.source_id}: ${key} is null`);
  }
  const value = Number(text);
  if (!Number.isFinite(value)) throw new Error(`${record.source_id}: ${key} = ${text}`);
  return value;
}

function main() {
  const rawDir = process.argv[2];
  if (!rawDir) throw new Error("usage: node scripts/catalog/build-tiles.mjs <rawDir>");
  const csv = readFileSync(join(rawDir, "gaia-dr3-25pc.csv"), "utf8");
  const meta = JSON.parse(readFileSync(join(rawDir, "gaia-dr3-25pc.meta.json"), "utf8"));
  if (sha256(csv) !== meta.responseSha256) throw new Error("raw response does not match its meta");
  const nearby = JSON.parse(
    readFileSync(new URL("../../apps/web/public/data/nearby-stars.json", import.meta.url), "utf8"),
  );
  const names = new Map();
  for (const row of nearby.rows) {
    const id = row.verification?.gaiaDr3SourceId;
    if (typeof id === "string") names.set(id, row.name);
  }

  const seen = new Set();
  const shells = SHELLS.map(() => []);
  for (const record of parseCsv(csv)) {
    if (!/^\d+$/.test(record.source_id)) throw new Error(`source_id ${record.source_id}`);
    if (seen.has(record.source_id)) throw new Error(`duplicate ${record.source_id}`);
    seen.add(record.source_id);
    const row = [
      record.source_id,
      ...ARCHIVE_COLUMNS.slice(1).map((key) => toNumber(record, key)),
      names.get(record.source_id) ?? null,
    ];
    const distancePc = 1000 / row[3];
    const shell = SHELLS.findIndex(([min, max]) => distancePc > min && distancePc <= max);
    if (shell < 0) throw new Error(`${record.source_id} at ${distancePc} pc is outside 0-25 pc`);
    shells[shell].push(row);
  }
  for (const id of names.keys()) if (!seen.has(id)) throw new Error(`index source ${id} missing`);

  const outDir = new URL("../../apps/web/public/data/stars-v2/", import.meta.url);
  mkdirSync(outDir, { recursive: true });
  let gzipBytes = 0;
  const tiles = SHELLS.map(([minPc, maxPc], i) => {
    const rows = shells[i].sort((a, b) => b[3] - a[3] || (a[0] < b[0] ? -1 : 1));
    const text = serialiseTile(minPc, maxPc, rows);
    const file = tileName([minPc, maxPc]);
    writeFileSync(new URL(file, outDir), text);
    gzipBytes += gzipSync(text, { level: 9 }).length;
    console.log(`${file}: ${rows.length} rows, ${Buffer.byteLength(text)} B`);
    return { file, minPc, maxPc, count: rows.length, sha256: sha256(text) };
  });
  const index = {
    schema: 2,
    retrieved: meta.retrievedAt.slice(0, 10),
    adql: meta.adql,
    licence: LICENCE,
    citation: CITATION,
    tiles,
    columns: COLUMNS,
  };
  writeFileSync(new URL("index.json", outDir), `${JSON.stringify(index, null, 2)}\n`);
  console.log(`total ${seen.size} rows, ${names.size} named, tiles ${gzipBytes} B gzip (level 9)`);
}

if (import.meta.url === `file://${process.argv[1]}`) main();
