use crate::Classification::{Approximation, EmpiricalFit, EstablishedTheory};
use crate::{
    output, polynomial, positive, Error, Output, SOLAR_LUMINOSITY_W, SOLAR_MASS_KG, SOLAR_RADIUS_M,
};
use std::f64::consts::PI;

const SIGMA: f64 = 5.670_374_419e-8; // W m⁻² K⁻⁴
pub(crate) const MYR_S: f64 = 1e6 * 365.25 * 86400.0;
pub(crate) const REFERENCE_Z: f64 = 0.02;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Preset {
    RedDwarf,
    SunLike,
    FType,
    BlueB,
}

impl Preset {
    /// Generated zero-age star at the reference metallicity of the fits.
    pub fn star(self) -> Result<Star, Error> {
        let mass = match self {
            Self::RedDwarf => 0.2,
            Self::SunLike => 1.0,
            Self::FType => 1.4,
            Self::BlueB => 8.0,
        };
        zero_age_star(mass * SOLAR_MASS_KG, REFERENCE_Z)
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Star {
    pub mass_kg: f64,
    pub metallicity: f64,
    pub luminosity_w: Output<f64>,
    pub radius_m: Output<f64>,
    pub effective_temperature_k: Output<f64>,
    pub spectral_class: Output<SpectralClass>,
    pub main_sequence_lifetime_s: Output<f64>,
}

/// Zero-age main-sequence star from Tout et al. (1996), with the main-sequence
/// lifetime of Hurley, Pols & Tout (2000). Mass in [0.1, 100] solar masses,
/// expressed in kg, and metal mass fraction Z in [0.0001, 0.03], the domain
/// of the Tout fits. The lifetime assumes constant mass (no winds or
/// transfer); its fit was calibrated on 0.5–50 M☉ tracks and extrapolates
/// outside that range, so it is labelled an approximation.
pub fn zero_age_star(mass_kg: f64, metallicity: f64) -> Result<Star, Error> {
    if !(0.1 * SOLAR_MASS_KG..=100.0 * SOLAR_MASS_KG).contains(&mass_kg)
        || !(0.0001..=0.03).contains(&metallicity)
    {
        return Err(Error::InvalidInput);
    }
    let m = mass_kg / SOLAR_MASS_KG;
    let z = (metallicity / REFERENCE_Z).log10();
    let luminosity_w = output(luminosity(m, z) * SOLAR_LUMINOSITY_W, EmpiricalFit)?;
    let radius_m = output(radius(m, z) * SOLAR_RADIUS_M, EmpiricalFit)?;
    let temperature = effective_temperature_k(luminosity_w.value, radius_m.value)?;
    Ok(Star {
        mass_kg,
        metallicity,
        luminosity_w,
        radius_m,
        effective_temperature_k: temperature,
        spectral_class: spectral_class(temperature.value)?,
        main_sequence_lifetime_s: output(lifetime_myr(m, z) * MYR_S, Approximation)?,
    })
}

/// Stefan–Boltzmann effective temperature for positive luminosity and radius.
pub fn effective_temperature_k(luminosity_w: f64, radius_m: f64) -> Result<Output<f64>, Error> {
    if !positive(luminosity_w) || !positive(radius_m) {
        return Err(Error::InvalidInput);
    }
    let flux = luminosity_w / (4.0 * PI * radius_m.powi(2));
    output((flux / SIGMA).sqrt().sqrt(), EstablishedTheory)
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SpectralClass {
    O,
    B,
    A,
    F,
    G,
    K,
    M,
}

/// Coarse O–M temperature bins for main-sequence stars (OpenStax
/// Astronomy 2e, Table 17.2). Cooler than 2400 K (L, T, Y) is refused.
pub fn spectral_class(temperature_k: f64) -> Result<Output<SpectralClass>, Error> {
    if !temperature_k.is_finite() || temperature_k < 2400.0 {
        return Err(Error::InvalidInput);
    }
    let value = match temperature_k {
        30000.0.. => SpectralClass::O,
        10000.0.. => SpectralClass::B,
        7500.0.. => SpectralClass::A,
        6000.0.. => SpectralClass::F,
        5200.0.. => SpectralClass::G,
        3700.0.. => SpectralClass::K,
        _ => SpectralClass::M,
    };
    Ok(Output {
        value,
        classification: Approximation,
    })
}

// Tout et al. (1996), Table 1, equations 1 and 3. m and L in solar units.
// Checked digit for digit against the ADS scan of the paper and SSE zdata.h.
#[rustfmt::skip]
const L_COEFFICIENTS: [[f64; 5]; 7] = [
    [0.39704170,  -0.32913574,  0.34776688,  0.37470851, 0.09011915],
    [8.52762600, -24.41225973, 56.43597107, 37.06152575, 5.45624060],
    [0.00025546,  -0.00123461, -0.00023246,  0.00045519, 0.00016176],
    [5.43288900,  -8.62157806, 13.44202049, 14.51584135, 3.39793084],
    [5.56357900, -10.32345224, 19.44322980, 18.97361347, 4.16903097],
    [0.78866060,  -2.90870942,  6.54713531,  4.05606657, 0.53287322],
    [0.00586685,  -0.01704237,  0.03872348,  0.02570041, 0.00383376],
];

pub(crate) fn luminosity(m: f64, z: f64) -> f64 {
    let [alpha, beta, gamma, delta, epsilon, zeta, eta] =
        L_COEFFICIENTS.map(|row| polynomial(z, row));
    (alpha * m.powf(5.5) + beta * m.powi(11))
        / (gamma
            + m.powi(3)
            + delta * m.powi(5)
            + epsilon * m.powi(7)
            + zeta * m.powi(8)
            + eta * m.powf(9.5))
}

// Tout et al. (1996), Table 2, equations 2 and 4. R in solar units. ν is
// fixed at its Z = 0.02 value, as in the paper. Checked like Table 1.
#[rustfmt::skip]
const R_COEFFICIENTS: [[f64; 5]; 9] = [
    [ 1.71535900,  0.62246212,  -0.92557761,  -1.16996966, -0.30631491],
    [ 6.59778800, -0.42450044, -12.13339427, -10.73509484, -2.51487077],
    [10.08855000, -7.11727086, -31.67119479, -24.24848322, -5.33608972],
    [ 1.01249500,  0.32699690,  -0.00923418,  -0.03876858, -0.00412750],
    [ 0.07490166,  0.02410413,   0.07233664,   0.03040467,  0.00197741],
    [ 0.01077422,  0.0,          0.0,          0.0,         0.0],
    [ 3.08223400,  0.94472050,  -2.15200882,  -2.49219496, -0.63848738],
    [17.84778000, -7.45345690, -48.96066856, -40.05386135, -9.09331816],
    [ 0.00022582, -0.00186899,   0.00388783,   0.00142402, -0.00007671],
];

pub(crate) fn radius(m: f64, z: f64) -> f64 {
    let [theta, iota, kappa, lambda, mu, nu, xi, omicron, pi] =
        R_COEFFICIENTS.map(|row| polynomial(z, row));
    (theta * m.powf(2.5)
        + iota * m.powf(6.5)
        + kappa * m.powi(11)
        + lambda * m.powi(19)
        + mu * m.powf(19.5))
        / (nu + xi * m.powi(2) + omicron * m.powf(8.5) + m.powf(18.5) + pi * m.powf(19.5))
}

// Hurley, Pols & Tout (2000), equations 4–7 and Appendix A, a1–a10, in Myr.
// Checked against arXiv:astro-ph/0001295 and SSE zdata.h. Equation 6 is used
// as printed; the later SSE code replaces it with a Z-linear form.
fn lifetime_myr(m: f64, z: f64) -> f64 {
    let (t_bgb, mu, x) = lifetime_parts(m, z);
    t_bgb * mu.max(x)
}

/// t_BGB (Myr), µ and x of Hurley et al. (2000) eqs. 4, 6 and 7, so that
/// t_hook = µ t_BGB and t_MS = max(µ, x) t_BGB. z = log10(Z / 0.02).
pub(crate) fn lifetime_parts(m: f64, z: f64) -> (f64, f64, f64) {
    let a1 = polynomial(z, [1593.890, 2053.038, 1231.226, 232.7785, 0.0]);
    let a2 = polynomial(z, [2706.708, 1483.131, 577.2723, 74.11230, 0.0]);
    let a3 = polynomial(z, [146.6143, -104.8442, -67.95374, -13.91127, 0.0]);
    let a4 = polynomial(z, [0.04141960, 0.04564888, 0.02958542, 0.005571483, 0.0]);
    let a5 = 0.3426349;
    let a6 = polynomial(z, [19.49814, 1.758178, -6.008212, -4.470533, 0.0]);
    let a7 = 4.903830;
    let a8 = polynomial(z, [0.05212154, 0.03166411, -0.002750074, -0.002271549, 0.0]);
    let a9 = polynomial(z, [1.312179, -0.3294936, 0.09231860, 0.02610989, 0.0]);
    let a10 = 0.8073972;
    let t_bgb =
        (a1 + a2 * m.powi(4) + a3 * m.powf(5.5) + m.powi(7)) / (a4 * m.powi(2) + a5 * m.powi(7));
    let x = (0.95 - 0.03 * (z + std::f64::consts::LOG10_2)).clamp(0.95, 0.99);
    let mu = (1.0 - 0.01 * (a6 / m.powf(a7)).max(a8 + a9 / m.powf(a10))).max(0.5);
    (t_bgb, mu, x)
}
