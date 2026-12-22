//! Main-sequence evolution after Hurley, Pols & Tout (2000) and the end state
//! of a single star. Sources, verification and limits are in
//! docs/models/ASTRO_MODELS.md.
use crate::star::{
    effective_temperature_k, lifetime_parts, luminosity, radius, MYR_S, REFERENCE_Z,
};
use crate::Classification::{Approximation, EmpiricalFit};
use crate::{output, polynomial, positive, Classification, Error, Output, SOLAR_LUMINOSITY_W};
use crate::{SOLAR_MASS_KG, SOLAR_RADIUS_M};

/// Failure of an evolutionary relation. `LeftMainSequence` is not a domain
/// error: the star exists but has moved past the phase the model covers.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum EvolutionError {
    InvalidInput,
    NumericalFailure,
    /// The age exceeds the main-sequence lifetime t_MS, given in seconds.
    LeftMainSequence {
        main_sequence_lifetime_s: f64,
    },
}

impl From<Error> for EvolutionError {
    fn from(error: Error) -> Self {
        match error {
            Error::InvalidInput => Self::InvalidInput,
            Error::NumericalFailure => Self::NumericalFailure,
        }
    }
}

impl std::fmt::Display for EvolutionError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::InvalidInput => Error::InvalidInput.fmt(f),
            Self::NumericalFailure => Error::NumericalFailure.fmt(f),
            Self::LeftMainSequence {
                main_sequence_lifetime_s,
            } => write!(
                f,
                "star has left the main sequence (t_MS = {main_sequence_lifetime_s} s)"
            ),
        }
    }
}

impl std::error::Error for EvolutionError {}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct MainSequenceStar {
    pub mass_kg: f64,
    pub metallicity: f64,
    pub age_s: f64,
    /// τ = t / t_MS, from 0 at the ZAMS to 1 at the terminal main sequence.
    pub fractional_age: Output<f64>,
    pub luminosity_w: Output<f64>,
    pub radius_m: Output<f64>,
    pub effective_temperature_k: Output<f64>,
    pub main_sequence_lifetime_s: Output<f64>,
}

/// Luminosity and radius at age t on the main sequence, Hurley, Pols & Tout
/// (2000) section 5.1.1, eqs. 8–24, starting from the Tout et al. (1996) ZAMS
/// of `zero_age_star`. Same domain as `zero_age_star`; constant mass (no
/// winds or transfer). L and R are `EmpiricalFit` for 0.5–50 M☉, the mass
/// range of the fitted tracks, and `Approximation` outside it. Ages past t_MS
/// give `EvolutionError::LeftMainSequence`.
pub fn main_sequence_star(
    mass_kg: f64,
    metallicity: f64,
    age_s: f64,
) -> Result<MainSequenceStar, EvolutionError> {
    if !(0.1 * SOLAR_MASS_KG..=100.0 * SOLAR_MASS_KG).contains(&mass_kg)
        || !(0.0001..=0.03).contains(&metallicity)
        || !age_s.is_finite()
        || age_s < 0.0
    {
        return Err(EvolutionError::InvalidInput);
    }
    let m = mass_kg / SOLAR_MASS_KG;
    let (t_bgb, mu, x) = lifetime_parts(m, (metallicity / REFERENCE_Z).log10());
    let t_ms = t_bgb * mu.max(x);
    let lifetime = output(t_ms * MYR_S, Approximation)?;
    // Compare in seconds so that age = t_MS as returned is accepted, and keep
    // t ≤ t_MS against rounding in the unit conversion.
    if age_s > lifetime.value {
        return Err(EvolutionError::LeftMainSequence {
            main_sequence_lifetime_s: lifetime.value,
        });
    }
    let t = (age_s / MYR_S).min(t_ms);
    let track = Track::new(metallicity);
    let (l, r) = track.evaluate(m, t, t_ms, mu * t_bgb);
    let class = if (0.5..=50.0).contains(&m) {
        EmpiricalFit
    } else {
        Approximation
    };
    let luminosity_w = output(l * SOLAR_LUMINOSITY_W, class)?;
    let radius_m = output(r * SOLAR_RADIUS_M, class)?;
    Ok(MainSequenceStar {
        mass_kg,
        metallicity,
        age_s,
        fractional_age: Output {
            value: t / t_ms,
            classification: Approximation,
        },
        luminosity_w,
        radius_m,
        effective_temperature_k: effective_temperature_k(luminosity_w.value, radius_m.value)?,
        main_sequence_lifetime_s: lifetime,
    })
}

/// Hurley et al. (2000) Appendix A coefficients at one metallicity, named as
/// in the paper (a11–a81). Checked against arXiv:astro-ph/0001295 and SSE
/// zdata.h xl(1..72), xr(1..119); see ASTRO_MODELS.md.
struct Track {
    z: f64,
    hydrogen: f64,
    m_hook: f64,
    eta_max: f64,
    a: [f64; 82],
}

impl Track {
    #[rustfmt::skip]
    fn new(metallicity: f64) -> Self {
        let z = (metallicity / REFERENCE_Z).log10();
        let sigma = metallicity.log10();
        let p = |c: [f64; 5]| polynomial(z, c);
        let mut a = [0.0; 82];
        // L_TMS, eq. 8.
        a[14] = p([3.858911e3, 2.459681e3, -7.630093e1, -3.486057e2, -4.861703e1]);
        a[11] = p([1.031538, -2.434480e-1, 7.732821, 6.460705, 1.374484]) * a[14];
        a[12] = p([1.043715, -1.577474, -5.168234, -5.596506, -1.299394]) * a[14];
        a[13] = p([7.859573e2, -8.542048, -2.642511e1, -9.585707, 0.0]);
        a[15] = p([2.888720e2, 2.952979e2, 1.850341e2, 3.797254e1, 0.0]);
        a[16] = p([7.196580, 5.613746e-1, 3.805871e-1, 8.398728e-2, 0.0]);
        // R_TMS, eqs. 9 and 9a.
        a[17] = 10f64.powf((0.097 - 0.1072 * (sigma + 3.0))
            .max(0.097_f64.max(0.1461_f64.min(0.1461 + 0.1237 * (sigma + 2.0)))));
        a[20] = p([2.652091e1, 8.178458e1, 1.156058e2, 7.633811e1, 1.950698e1]);
        a[18] = p([2.187715e-1, -2.154437, -3.768678, -1.975518, -3.021475e-1]) * a[20];
        a[19] = p([1.466440, 1.839725, 6.442199, 4.023635, 6.957529e-1]) * a[20];
        a[21] = p([1.472103, -2.947609, -3.312828, -9.945065e-1, 0.0]);
        a[22] = p([3.071048, -5.679941, -9.745523, -3.594543, 0.0]);
        a[23] = p([2.617890, 1.019135, -3.292551e-2, -7.445123e-2, 0.0]);
        a[24] = p([1.075567e-2, 1.773287e-2, 9.610479e-3, 1.732469e-3, 0.0]);
        a[25] = p([1.476246, 1.899331, 1.195010, 3.035051e-1, 0.0]);
        a[26] = p([5.502535, -6.601663e-2, 9.968707e-2, 3.599801e-2, 0.0]);
        // ΔL, eq. 16.
        a[33] = (0.6355 - 0.4192 * z).max(1.25_f64.max(1.4_f64.min(1.5135 + 0.3769 * z)));
        a[34] = p([1.910302e-1, 1.158624e-1, 3.348990e-2, 2.599706e-3, 0.0]);
        a[35] = p([3.931056e-1, 7.277637e-2, -1.366593e-1, -4.508946e-2, 0.0]);
        a[36] = p([3.267776e-1, 1.204424e-1, 9.988332e-2, 2.455361e-2, 0.0]);
        a[37] = p([5.990212e-1, 5.570264e-2, 6.207626e-2, 1.777283e-2, 0.0]);
        // ΔR, eq. 17.
        a[38] = p([7.330122e-1, 5.192827e-1, 2.316416e-1, 8.346941e-3, 0.0]);
        a[39] = p([1.172768, -1.209262e-1, -1.193023e-1, -2.859837e-2, 0.0]);
        a[40] = p([3.982622e-1, -2.296279e-1, -2.262539e-1, -5.219837e-2, 0.0]);
        a[41] = p([3.571038, -2.223625e-2, -2.611794e-2, -6.359648e-3, 0.0]);
        a[42] = p([1.9848, 1.1386, 3.5640e-1, 0.0, 0.0]).clamp(1.1, 1.25);
        a[43] = p([6.300e-2, 4.810e-2, 9.840e-3, 0.0, 0.0]);
        a[44] = p([1.200, 2.450, 0.0, 0.0, 0.0]).clamp(0.45, 1.3);
        // α_L, eqs. 19 and 19a.
        a[45] = p([2.321400e-1, 1.828075e-3, -2.232007e-2, -3.378734e-3, 0.0]);
        a[46] = p([1.163659e-2, 3.427682e-3, 1.421393e-3, -3.710666e-3, 0.0]);
        a[47] = p([1.048020e-2, -1.231921e-2, -1.686860e-2, -4.234354e-3, 0.0]);
        a[48] = p([1.555590, -3.223927e-1, -5.197429e-1, -1.066441e-1, 0.0]);
        a[49] = p([9.7700e-2, -2.3100e-1, -7.5300e-2, 0.0, 0.0]).max(0.145);
        a[50] = p([2.4000e-1, 1.8000e-1, 5.9500e-1, 0.0, 0.0]).min(0.306 + 0.053 * z);
        a[51] = p([3.3000e-1, 1.3200e-1, 2.1800e-1, 0.0, 0.0]).min(0.3625 + 0.062 * z);
        a[52] = p([1.1064, 4.1500e-1, 1.8000e-1, 0.0, 0.0]).max(0.9);
        a[53] = p([1.1900, 3.7700e-1, 1.7600e-1, 0.0, 0.0]).max(1.0);
        if metallicity > 0.01 {
            a[52] = a[52].min(1.0);
            a[53] = a[53].min(1.1);
        }
        // β_L, eq. 20.
        a[54] = p([3.855707e-1, -6.104166e-1, 5.676742, 1.060894e1, 5.284014]);
        a[55] = p([3.579064e-1, -6.442936e-1, 5.494644, 1.054952e1, 5.280991]);
        a[56] = p([9.587587e-1, 8.777464e-1, 2.017321e-1, 0.0, 0.0]);
        a[57] = (0.6355 - 0.4192 * z).max(1.25_f64.max(1.4_f64.min(1.5135 + 0.3769 * z)));
        // α_R, eqs. 21 and 21a.
        a[58] = p([4.907546e-1, -1.683928e-1, -3.108742e-1, -7.202918e-2, 0.0]);
        a[59] = p([4.537070, -4.465455, -1.612690, -1.623246, 0.0]);
        a[60] = p([1.796220, 2.814020e-1, 1.423325, 3.421036e-1, 0.0]);
        a[61] = p([2.256216, 3.773400e-1, 1.537867, 4.396373e-1, 0.0]);
        a[62] = p([8.4300e-2, -4.7500e-2, -3.5200e-2, 0.0, 0.0]).max(0.065);
        a[63] = p([7.3600e-2, 7.4900e-2, 4.4260e-2, 0.0, 0.0]);
        if metallicity < 0.004 {
            a[63] = a[63].min(0.055);
        }
        a[64] = p([1.3600e-1, 3.5200e-2, 0.0, 0.0, 0.0]).clamp(0.091, 0.121);
        a[65] = p([1.564231e-3, 1.653042e-3, -4.439786e-3, -4.951011e-3, -1.216530e-3]);
        a[66] = p([1.4770, 2.9600e-1, 0.0, 0.0, 0.0]).max(1.6_f64.min(-0.308 - 1.046 * z));
        a[66] = 0.8_f64.max((0.8 - 2.0 * z).min(a[66]));
        a[67] = p([5.210157, -4.143695, -2.120870, 0.0, 0.0]);
        a[68] = p([1.1160, 1.6600e-1, 0.0, 0.0, 0.0]).clamp(0.9, 1.0);
        if a[68] > a[66] {
            a[64] = a[58] * a[66].powf(a[60]) / (a[59] + a[66].powf(a[61]));
            a[68] = a[66];
        }
        // β_R, eqs. 22 and 22a. a72 has no ζ² term in the table.
        a[69] = p([1.071489, -1.164852e-1, -8.623831e-2, -1.582349e-2, 0.0]);
        a[70] = p([7.108492e-1, 7.935927e-1, 3.926983e-1, 3.622146e-2, 0.0]);
        a[71] = p([3.478514, -2.585474e-2, -1.512955e-2, -2.833691e-3, 0.0]);
        a[72] = p([9.132108e-1, -1.653695e-1, 0.0, 3.636784e-2, 0.0]);
        if metallicity > 0.01 {
            a[72] = a[72].max(0.95);
        }
        a[73] = p([3.969331e-3, 4.539076e-3, 1.720906e-3, 1.897857e-4, 0.0]);
        a[74] = p([1.600, 7.640e-1, 3.322e-1, 0.0, 0.0]).clamp(1.4, 1.6);
        // γ, eq. 23.
        a[75] = p([8.109e-1, -6.282e-1, 0.0, 0.0, 0.0]).clamp(1.0, 1.27).max(0.6355 - 0.4192 * z);
        a[76] = p([1.192334e-2, 1.083057e-2, 1.230969, 1.551656, 0.0])
            .max(p([-1.015564e-1, -2.161264e-1, -5.182516e-2, 0.0, 0.0]));
        a[77] = p([-3.868776e-1, -5.457078e-1, -1.463472e-1, 0.0, 0.0])
            .max(p([-1.668868e-1, 5.818123e-1, -1.105027e1, -1.668070e1, 0.0]).min(0.0));
        a[78] = p([7.615495e-1, 1.068243e-1, -2.011333e-1, -9.371415e-2, 0.0])
            .min(7.454 + 9.046 * z).max(0.0);
        a[79] = p([9.409838, 1.522928, 0.0, 0.0, 0.0]).min(2.0_f64.max(-13.3 - 18.6 * z));
        a[80] = p([-2.7110e-1, -5.7560e-1, -8.3800e-2, 0.0, 0.0]).max(0.0585542);
        a[81] = p([2.4930, 1.1475, 0.0, 0.0, 0.0]).clamp(0.4, 1.5);
        Self {
            z,
            // Pols et al. (1998) grid: X = 0.76 − 3Z.
            hydrogen: 0.76 - 3.0 * metallicity,
            // Eq. 1.
            m_hook: 1.0185 + 0.16015 * z + 0.0892 * z * z,
            // Eq. 18: η = 10, or 10–20 in mass for Z ≤ 0.0009.
            eta_max: if metallicity > 0.0009 { 10.0 } else { 20.0 },
            a,
        }
    }

    /// (L, R) in solar units at age t (Myr) for mass m (M☉).
    fn evaluate(&self, m: f64, t: f64, t_ms: f64, t_hook: f64) -> (f64, f64) {
        let l_zams = luminosity(m, self.z);
        let r_zams = radius(m, self.z);
        let tau = t / t_ms;
        // Eqs. 14–15, ε = 0.01.
        let tau1 = (t / t_hook).min(1.0);
        let tau2 = ((t - 0.99 * t_hook) / (0.01 * t_hook)).clamp(0.0, 1.0);
        let eta = if m <= 1.0 {
            10.0
        } else if m >= 1.1 {
            20.0
        } else {
            10.0 + 100.0 * (m - 1.0)
        }
        .min(self.eta_max);
        let (alpha, beta) = (self.alpha_l(m), self.beta_l(m));
        let log_l = alpha * tau
            + beta * tau.powf(eta)
            + ((self.l_tms(m) / l_zams).log10() - alpha - beta) * tau * tau
            - self.delta_l(m) * (tau1.powi(2) - tau2.powi(2));
        let (alpha, beta, gamma) = (self.alpha_r(m), self.beta_r(m), self.gamma(m));
        let log_r = alpha * tau
            + beta * tau.powi(10)
            + gamma * tau.powi(40)
            + ((self.r_tms(m, r_zams) / r_zams).log10() - alpha - beta - gamma) * tau.powi(3)
            - self.delta_r(m) * (tau1.powi(3) - tau2.powi(3));
        // Eq. 24, applied below M_hook − 0.3 as in SSE; it binds only near 0.1 M☉.
        let mut r = r_zams * 10f64.powf(log_r);
        if m < self.m_hook - 0.3 {
            r = r.max(0.0258 * (1.0 + self.hydrogen).powf(5.0 / 3.0) * m.powf(-1.0 / 3.0));
        }
        (l_zams * 10f64.powf(log_l), r)
    }

    fn l_tms(&self, m: f64) -> f64 {
        let a = &self.a;
        (a[11] * m.powi(3) + a[12] * m.powi(4) + a[13] * m.powf(a[16] + 1.8))
            / (a[14] + a[15] * m.powi(5) + m.powf(a[16]))
    }

    fn r_tms(&self, m: f64, r_zams: f64) -> f64 {
        let a = &self.a;
        let low = |m: f64| (a[18] + a[19] * m.powf(a[21])) / (a[20] + m.powf(a[22]));
        let high = |m: f64| {
            (-8.672073e-2 * m.powi(3) + a[23] * m.powf(a[26]) + a[24] * m.powf(a[26] + 1.5))
                / (a[25] + m.powi(5))
        };
        let m_star = a[17] + 0.1;
        if m <= a[17] {
            let r = low(m);
            // Extrapolation guard below 0.5 M☉ from the text after eq. 9a.
            if m < 0.5 {
                r.max(1.5 * r_zams)
            } else {
                r
            }
        } else if m >= m_star {
            high(m)
        } else {
            lerp(m, a[17], low(a[17]), m_star, high(m_star))
        }
    }

    fn delta_l(&self, m: f64) -> f64 {
        let a = &self.a;
        let high = |m: f64| (a[34] / m.powf(a[35])).min(a[36] / m.powf(a[37]));
        if m <= self.m_hook {
            0.0
        } else if m < a[33] {
            high(a[33]) * ((m - self.m_hook) / (a[33] - self.m_hook)).powf(0.4)
        } else {
            high(m)
        }
    }

    fn delta_r(&self, m: f64) -> f64 {
        let a = &self.a;
        let high =
            |m: f64| (a[38] + a[39] * m.powf(3.5)) / (a[40] * m.powi(3) + m.powf(a[41])) - 1.0;
        if m <= self.m_hook {
            0.0
        } else if m <= a[42] {
            a[43] * ((m - self.m_hook) / (a[42] - self.m_hook)).sqrt()
        } else if m < 2.0 {
            a[43] + (high(2.0) - a[43]) * ((m - a[42]) / (2.0 - a[42])).powf(a[44])
        } else {
            high(m)
        }
    }

    fn alpha_l(&self, m: f64) -> f64 {
        let a = &self.a;
        let high = |m: f64| (a[45] + a[46] * m.powf(a[48])) / (m.powf(0.4) + a[47] * m.powf(1.9));
        if m >= 2.0 {
            high(m)
        } else if m < 0.5 {
            a[49]
        } else if m < 0.7 {
            lerp(m, 0.5, a[49], 0.7, 0.3)
        } else if m < a[52] {
            lerp(m, 0.7, 0.3, a[52], a[50])
        } else if m < a[53] {
            lerp(m, a[52], a[50], a[53], a[51])
        } else {
            lerp(m, a[53], a[51], 2.0, high(2.0))
        }
    }

    fn beta_l(&self, m: f64) -> f64 {
        let a = &self.a;
        let beta = |m: f64| (a[54] - a[55] * m.powf(a[56])).max(0.0);
        let b = beta(m);
        if m > a[57] && b > 0.0 {
            let edge = a[54] - a[55] * a[57].powf(a[56]);
            (edge - 10.0 * (m - a[57]) * edge).max(0.0)
        } else {
            b
        }
    }

    fn alpha_r(&self, m: f64) -> f64 {
        let a = &self.a;
        let mid = |m: f64| a[58] * m.powf(a[60]) / (a[59] + m.powf(a[61]));
        if m < 0.5 {
            a[62]
        } else if m < 0.65 {
            lerp(m, 0.5, a[62], 0.65, a[63])
        } else if m < a[68] {
            lerp(m, 0.65, a[63], a[68], a[64])
        } else if m < a[66] {
            lerp(m, a[68], a[64], a[66], mid(a[66]))
        } else if m <= a[67] {
            mid(m)
        } else {
            mid(a[67]) + a[65] * (m - a[67])
        }
    }

    fn beta_r(&self, m: f64) -> f64 {
        let a = &self.a;
        let mid = |m: f64| a[69] * m.powf(3.5) / (a[70] + m.powf(a[71]));
        let prime = if m <= 1.0 {
            1.06
        } else if m < a[74] {
            lerp(m, 1.0, 1.06, a[74], a[72])
        } else if m < 2.0 {
            lerp(m, a[74], a[72], 2.0, mid(2.0))
        } else if m <= 16.0 {
            mid(m)
        } else {
            mid(16.0) + a[73] * (m - 16.0)
        };
        prime - 1.0
    }

    fn gamma(&self, m: f64) -> f64 {
        let a = &self.a;
        if m > a[75] + 0.1 {
            return 0.0;
        }
        let low = |m: f64| a[76] + a[77] * (m - a[78]).abs().powf(a[79]);
        let b = low(1.0).max(0.0);
        let g = if m <= 1.0 {
            low(m)
        } else if m <= a[75] {
            b + (a[80] - b) * ((m - 1.0) / (a[75] - 1.0)).powf(a[81])
        } else {
            let c = if a[75] > 1.0 { a[80] } else { b };
            c - 10.0 * (m - a[75]) * c
        };
        g.max(0.0)
    }
}

fn lerp(x: f64, x0: f64, y0: f64, x1: f64, y1: f64) -> f64 {
    y0 + (y1 - y0) * (x - x0) / (x1 - x0)
}

/// Initial-mass interval in kg.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct MassRange {
    pub low_kg: f64,
    pub high_kg: f64,
}

/// Possible remnants of a single star. Two names mean the literature does
/// not settle which one forms at that initial mass.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Remnant {
    WhiteDwarf,
    WhiteDwarfOrNeutronStar,
    NeutronStar,
    NeutronStarOrBlackHole,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct EndState {
    pub remnant: Remnant,
    /// Where the white-dwarf / neutron-star transition lies in the literature.
    pub white_dwarf_to_neutron_star: MassRange,
    /// Where black holes start to form in the literature. Above it outcomes
    /// still interleave and depend on winds, so there is no upper boundary.
    pub neutron_star_to_black_hole: MassRange,
}

/// White-dwarf / neutron-star transition, 7–10 M☉: Smartt (2009) 8 ± 1 M☉
/// from supernova progenitors; Heger et al. (2003) ~9 M☉ (ONe cores 9–10 M☉);
/// Doherty et al. (2015) M_n = 9.8 M☉ at Z = 0.02.
pub const WHITE_DWARF_TO_NEUTRON_STAR_SOLAR: [f64; 2] = [7.0, 10.0];
/// Onset of black-hole formation, 15–25 M☉: Sukhbold et al. (2016) all
/// models below 15 M☉ explode, outcomes vary from 15 M☉; Heger et al.
/// (2003) fallback black holes from ~25 M☉.
pub const NEUTRON_STAR_TO_BLACK_HOLE_SOLAR: [f64; 2] = [15.0, 25.0];

/// Remnant of a single, non-rotating star of roughly solar metallicity from
/// its initial mass, 0.1–100 M☉. Approximate: the boundaries depend on
/// metallicity, rotation, binarity, mass loss and the explosion mechanism,
/// so the result is a literature range, never a sharp threshold.
pub fn end_state(initial_mass_kg: f64) -> Result<Output<EndState>, Error> {
    if !positive(initial_mass_kg)
        || !(0.1 * SOLAR_MASS_KG..=100.0 * SOLAR_MASS_KG).contains(&initial_mass_kg)
    {
        return Err(Error::InvalidInput);
    }
    let m = initial_mass_kg / SOLAR_MASS_KG;
    let [wd_low, wd_high] = WHITE_DWARF_TO_NEUTRON_STAR_SOLAR;
    let [bh_low, bh_high] = NEUTRON_STAR_TO_BLACK_HOLE_SOLAR;
    let remnant = if m < wd_low {
        Remnant::WhiteDwarf
    } else if m <= wd_high {
        Remnant::WhiteDwarfOrNeutronStar
    } else if m < bh_low {
        Remnant::NeutronStar
    } else {
        Remnant::NeutronStarOrBlackHole
    };
    let range = |low: f64, high: f64| MassRange {
        low_kg: low * SOLAR_MASS_KG,
        high_kg: high * SOLAR_MASS_KG,
    };
    Ok(Output {
        value: EndState {
            remnant,
            white_dwarf_to_neutron_star: range(wd_low, wd_high),
            neutron_star_to_black_hole: range(bh_low, bh_high),
        },
        classification: Classification::Approximation,
    })
}
