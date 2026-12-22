// APPROXIMATE PERCEIVED COLOUR of a star from its effective temperature. Display only.
//
// Method (numerical approximation, not a measurement of any star):
// 1. Treat the photosphere as a blackbody at T_eff: Planck spectral radiance B(lambda, T).
// 2. Integrate B against the CIE 1931 2-degree colour-matching functions from 380 to 780 nm
//    (5 nm midpoint sum) to get XYZ. The functions are the multi-lobe piecewise Gaussian fit
//    of Wyman, Sloan and Shirley, "Simple Analytic Approximations to the CIE XYZ Color
//    Matching Functions", JCGT 2(2), 2013, Table 1 / Listing 1 (coefficients checked
//    against the paper, jcgt.org/published/0002/02/01).
// 3. Convert XYZ to linear sRGB with the IEC 61966-2-1 (D65) matrix, clip negative
//    (out-of-gamut) channels, scale so the brightest channel is 1 (chromaticity only, no
//    brightness), and apply the sRGB transfer curve.
// Limits: real stellar spectra are not blackbodies (absorption lines, limb darkening), the
// D65 white point is an assumption about adaptation, and the result is clipped to sRGB.

const H = 6.62607015e-34; // J s (SI exact)
const C = 299_792_458; // m/s (SI exact)
const K = 1.380649e-23; // J/K (SI exact)

// Wyman, Sloan and Shirley (2013), Listing 1: x, y, z fits of the CIE 1931 2-degree observer.
function lobe(wave: number, mu: number, below: number, above: number) {
  const t = (wave - mu) * (wave < mu ? below : above);
  return Math.exp(-0.5 * t * t);
}
const xBar = (w: number) =>
  0.362 * lobe(w, 442.0, 0.0624, 0.0374) +
  1.056 * lobe(w, 599.8, 0.0264, 0.0323) -
  0.065 * lobe(w, 501.1, 0.049, 0.0382);
const yBar = (w: number) =>
  0.821 * lobe(w, 568.8, 0.0213, 0.0247) + 0.286 * lobe(w, 530.9, 0.0613, 0.0322);
const zBar = (w: number) =>
  1.217 * lobe(w, 437.0, 0.0845, 0.0278) + 0.681 * lobe(w, 459.0, 0.0385, 0.0725);

function planck(waveNm: number, tK: number) {
  const l = waveNm * 1e-9;
  return (2 * H * C * C) / (l ** 5 * Math.expm1((H * C) / (l * K * tK)));
}

const encode = (v: number) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);

/** Lowest and highest T_eff accepted; outside this the colour is clamped to the end value. */
export const TEFF_RANGE_K = [1000, 40000] as const;

/**
 * sRGB-encoded colour in [0, 1]^3 with the brightest channel at 1, for a blackbody at `tK`.
 * Returns undefined for a missing or non-finite temperature.
 */
export function blackbodyRgb(tK: number | null | undefined): [number, number, number] | undefined {
  if (typeof tK !== "number" || !Number.isFinite(tK) || tK <= 0) return undefined;
  const t = Math.min(TEFF_RANGE_K[1], Math.max(TEFF_RANGE_K[0], tK));
  let x = 0;
  let y = 0;
  let z = 0;
  for (let w = 382.5; w < 780; w += 5) {
    const b = planck(w, t);
    x += b * xBar(w);
    y += b * yBar(w);
    z += b * zBar(w);
  }
  // IEC 61966-2-1 XYZ (D65) -> linear sRGB.
  const r = Math.max(0, 3.2406 * x - 1.5372 * y - 0.4986 * z);
  const g = Math.max(0, -0.9689 * x + 1.8758 * y + 0.0415 * z);
  const bl = Math.max(0, 0.0557 * x - 0.204 * y + 1.057 * z);
  const peak = Math.max(r, g, bl);
  if (!(peak > 0)) return undefined;
  return [encode(r / peak), encode(g / peak), encode(bl / peak)];
}
