#!/usr/bin/env node
// Manual data preparation only (TASK-0083, docs/contracts/catalog-v2.md). Never run by the app or the gate.
// Runs one ADQL query against the public ESA Gaia archive TAP sync endpoint, anonymously
// (no credentials, no cookies, generic User-Agent, no personal data), and writes the raw CSV
// response plus a small provenance file. scripts/catalog/build-tiles.mjs turns them into tiles.
// Usage: node scripts/catalog/fetch-gaia.mjs <outDir>
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const TAP_SYNC = "https://gea.esac.esa.int/tap-server/tap/sync";
export const USER_AGENT = "space-lab-catalog-fetch/1.0";

/** Gaia DR3 source_ids checked against the rows of the 53-row index (nearby-stars.json). */
export function indexSourceIds(nearby) {
  // TASK-0094: the companion sources of the erratum rows stay in the list, so a re-run sends the
  // same ADQL as the 2026-12-22 run (all of them pass the parallax cut anyway).
  const ids = nearby.rows
    .map((row) => row.verification?.gaiaDr3SourceId ?? row.verification?.parallaxSourceId)
    .filter((id) => typeof id === "string");
  for (const id of ids) if (!/^\d+$/.test(id)) throw new Error(`bad source_id ${id}`);
  return [...new Set(ids)].sort();
}

/** The exact ADQL sent to the archive. */
export function buildAdql(ids) {
  return [
    "SELECT source_id, ra, dec, parallax, parallax_error, pmra, pmdec,",
    "phot_g_mean_mag, bp_rp, radial_velocity",
    "FROM gaiadr3.gaia_source",
    "WHERE ((parallax >= 40 AND parallax_over_error >= 10)",
    `OR source_id IN (${ids.join(", ")}))`,
    // catalog-v2 rows require phot_g_mean_mag; 11 sources of the selection have none (TASK-0083 notes).
    "AND phot_g_mean_mag IS NOT NULL",
    "ORDER BY source_id",
  ].join(" ");
}

async function main() {
  const outDir = process.argv[2];
  if (!outDir) throw new Error("usage: node scripts/catalog/fetch-gaia.mjs <outDir>");
  const nearbyUrl = new URL("../../apps/web/public/data/nearby-stars.json", import.meta.url);
  const adql = buildAdql(indexSourceIds(JSON.parse(readFileSync(nearbyUrl, "utf8"))));
  const body = new URLSearchParams({
    REQUEST: "doQuery",
    LANG: "ADQL",
    FORMAT: "csv",
    QUERY: adql,
  });
  const retrievedAt = new Date().toISOString();
  const response = await fetch(TAP_SYNC, {
    method: "POST",
    headers: { "User-Agent": USER_AGENT, "Content-Type": "application/x-www-form-urlencoded" },
    body,
    redirect: "follow",
    credentials: "omit",
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`HTTP ${response.status}: ${text.slice(0, 500)}`);
  if (!text.startsWith("source_id,")) throw new Error(`unexpected response: ${text.slice(0, 500)}`);
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, "gaia-dr3-25pc.csv"), text);
  const meta = {
    endpoint: TAP_SYNC,
    userAgent: USER_AGENT,
    retrievedAt,
    httpStatus: response.status,
    adql,
    responseSha256: createHash("sha256").update(text).digest("hex"),
    responseBytes: Buffer.byteLength(text),
    dataLines: text.trimEnd().split("\n").length - 1,
  };
  writeFileSync(join(outDir, "gaia-dr3-25pc.meta.json"), `${JSON.stringify(meta, null, 2)}\n`);
  console.log(JSON.stringify(meta, null, 2));
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
