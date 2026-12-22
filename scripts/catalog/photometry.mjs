// Photometric consistency check between an index V magnitude and a Gaia DR3 source (TASK-0094,
// catalog-v2 amendment 5, review CLAUDE-0092 M1). Used by build-tiles.mjs (the build fails on an
// inconsistent named row) and by tests/e2e/stars-v2-data.mjs. Plain data and arithmetic only.
//
// Relation: G − V = c0 + c1 x + c2 x² + c3 x³ with x = BP − RP, from Gaia EDR3 documentation
// release 1.1, section 5.5.1 "Relationships with other photometric systems" (Carrasco &
// Bellazzini), Table 5.7, Johnson–Cousins block; validity −0.5 < BP − RP < 5.0 (Table 5.8). The fit
// used Stetson (2000) standards with G < 13 only. Read 2026-12-22 at RELATION.url.
// DR3 photometry is the EDR3 photometry, so the relation applies unchanged.

export const RELATION = {
  url: "https://gea.esac.esa.int/archive/documentation/GEDR3/Data_processing/chap_cu5pho/cu5pho_sec_photSystem/cu5pho_ssec_photRelations.html",
  coefficients: [-0.02704, 0.01424, -0.2156, 0.01426],
  sigmaMag: 0.03017,
  bpRpMin: -0.5,
  bpRpMax: 5.0,
  /** The fitting sample had G < 13; fainter sources are outside the relation's calibration. */
  gMax: 13,
};

/**
 * Largest accepted |V(index) − V(predicted)|, in mag. Empirical, set from the 42 TASK-0046 matches
 * (docs/DATA_SOURCES.md, "Photometric check"): 39 of them are inside the relation's domain; the 36 that are
 * not companion mix-ups lie within 0.36 mag (LHS 292, −0.353; red M dwarfs sit below the relation and their V is variable), and
 * the three companion mix-ups give 0.78, 0.81 and 10.0 mag. The relation's own scatter is 0.03 mag.
 */
export const TOLERANCE_MAG = 0.5;

/** Gaia G − V predicted from BP − RP. */
export function gMinusV(bpRp) {
  const [c0, c1, c2, c3] = RELATION.coefficients;
  return c0 + c1 * bpRp + c2 * bpRp ** 2 + c3 * bpRp ** 3;
}

/** V magnitude predicted from Gaia G and BP − RP: V = G − (G − V). */
export const predictedV = (g, bpRp) => g - gMinusV(bpRp);

/**
 * Compares an index V magnitude with a Gaia source's photometry.
 * Returns { status: "consistent" | "inconsistent" | "not-tested", residual, reason }, where
 * residual = V(index) − V(predicted) in mag (null when not tested).
 */
export function photometricCheck({ vMag, g, bpRp }) {
  const skip = (reason) => ({ status: "not-tested", residual: null, reason });
  if (typeof vMag !== "number" || !Number.isFinite(vMag)) return skip("no index V magnitude");
  if (typeof g !== "number" || !Number.isFinite(g)) return skip("no Gaia G magnitude");
  if (typeof bpRp !== "number" || !Number.isFinite(bpRp)) return skip("no Gaia BP − RP");
  if (bpRp <= RELATION.bpRpMin || bpRp >= RELATION.bpRpMax)
    return skip(
      `BP − RP ${bpRp} is outside the relation's ${RELATION.bpRpMin} to ${RELATION.bpRpMax}`,
    );
  if (g >= RELATION.gMax)
    return skip(`G ${g} is outside the relation's G < ${RELATION.gMax} sample`);
  const residual = vMag - predictedV(g, bpRp);
  const ok = Math.abs(residual) <= TOLERANCE_MAG;
  return {
    status: ok ? "consistent" : "inconsistent",
    residual,
    reason: `V ${vMag} vs ${predictedV(g, bpRp).toFixed(3)} predicted from G ${g}, BP − RP ${bpRp} (residual ${residual.toFixed(3)} mag, tolerance ${TOLERANCE_MAG})`,
  };
}
