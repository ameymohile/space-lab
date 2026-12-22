//! Vacuum Kerr in Boyer–Lindquist coordinates. Spin is a* = Jc/(GM²) in
//! [0, 1). See docs/models/RELATIVITY.md for conventions and derivations.
use crate::Classification::EstablishedTheory;
use crate::{finite, positive, wrap, Error, Output, C_M_S};
use std::f64::consts::{PI, TAU};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Direction {
    Prograde,
    Retrograde,
}

impl Direction {
    fn sign(self) -> f64 {
        match self {
            Self::Prograde => 1.0,
            Self::Retrograde => -1.0,
        }
    }
}

fn check_spin(spin: f64) -> Result<(), Error> {
    if (0.0..1.0).contains(&spin) {
        Ok(())
    } else {
        Err(Error::InvalidInput)
    }
}

pub(crate) fn mass_length(gm: f64, spin: f64) -> Result<f64, Error> {
    check_spin(spin)?;
    if !positive(gm) {
        return Err(Error::InvalidInput);
    }
    let m = gm / (C_M_S * C_M_S);
    if m == 0.0 {
        return Err(Error::NumericalFailure);
    }
    Ok(m)
}

fn check_angle(rad: f64) -> Result<(), Error> {
    if (0.0..=PI).contains(&rad) {
        Ok(())
    } else {
        Err(Error::InvalidInput)
    }
}

fn one_minus_square(x: f64) -> f64 {
    (1.0 - x) * (1.0 + x)
}

/// Outer event horizon in metres.
pub fn outer_horizon_m(gm: f64, spin: f64) -> Result<Output<f64>, Error> {
    let m = mass_length(gm, spin)?;
    finite(m * (1.0 + one_minus_square(spin).sqrt()), EstablishedTheory)
}

/// Inner (Cauchy) horizon in metres. Zero denotes the spin-zero limit only.
pub fn inner_horizon_m(gm: f64, spin: f64) -> Result<Output<f64>, Error> {
    let m = mass_length(gm, spin)?;
    // Rationalize 1 - sqrt(1 - a²) to retain the small-spin limit.
    let radius = m * spin * spin / (1.0 + one_minus_square(spin).sqrt());
    if spin != 0.0 && radius == 0.0 {
        return Err(Error::NumericalFailure);
    }
    finite(radius, EstablishedTheory)
}

/// Outer static limit in metres at colatitude θ (π/2 gives 2GM/c²).
pub fn ergosphere_radius_m(gm: f64, spin: f64, theta_rad: f64) -> Result<Output<f64>, Error> {
    check_angle(theta_rad)?;
    let m = mass_length(gm, spin)?;
    let offset = (one_minus_square(spin) + (spin * theta_rad.sin()).powi(2)).sqrt();
    finite(m * (1.0 + offset), EstablishedTheory)
}

/// Equatorial circular photon orbit, Bardeen, Press & Teukolsky (1972) eq. 2.18.
pub fn photon_orbit_radius_m(
    gm: f64,
    spin: f64,
    direction: Direction,
) -> Result<Output<f64>, Error> {
    let m = mass_length(gm, spin)?;
    let angle = (2.0 / 3.0) * (-direction.sign() * spin).acos();
    let radius = if spin == 0.0 {
        3.0
    } else {
        2.0 * (1.0 + angle.cos())
    };
    finite(m * radius, EstablishedTheory)
}

// BPT eq. 2.21 in mass units. Cubing Z1 - 1 gives the identity
// (3 - Z1) Z1² = a²(3 Z1 - 1), avoiding cancellation at small spin.
fn isco(spin: f64, direction: Direction) -> f64 {
    let z1 = 1.0 + one_minus_square(spin).cbrt() * ((1.0 + spin).cbrt() + (1.0 - spin).cbrt());
    let z2 = (3.0 * spin * spin + z1 * z1).sqrt();
    let split = spin / z1 * ((3.0 * z1 - 1.0) * (3.0 + z1 + 2.0 * z2)).sqrt();
    3.0 + z2 - direction.sign() * split
}

/// Equatorial innermost stable circular orbit of a massive test particle.
pub fn isco_radius_m(gm: f64, spin: f64, direction: Direction) -> Result<Output<f64>, Error> {
    finite(
        mass_length(gm, spin)? * isco(spin, direction),
        EstablishedTheory,
    )
}

/// Ideal binding-energy efficiency 1 − E_ISCO, from marginal stability (BPT 2.20).
pub fn radiative_efficiency(spin: f64, direction: Direction) -> Result<Output<f64>, Error> {
    check_spin(spin)?;
    finite(
        1.0 - (1.0 - 2.0 / (3.0 * isco(spin, direction))).sqrt(),
        EstablishedTheory,
    )
}

/// Signed dφ/dt in rad/s, including the limiting null orbit at r_ph.
pub fn orbital_angular_velocity_rad_s(
    gm: f64,
    spin: f64,
    r_m: f64,
    direction: Direction,
) -> Result<Output<f64>, Error> {
    if !positive(r_m) || r_m < photon_orbit_radius_m(gm, spin, direction)?.value {
        return Err(Error::InvalidInput);
    }
    let q = mass_length(gm, spin)? / r_m;
    let sign = direction.sign();
    let omega = sign * (C_M_S / r_m) * q.sqrt() / (1.0 + sign * spin * q * q.sqrt());
    if omega == 0.0 {
        return Err(Error::NumericalFailure);
    }
    finite(omega, EstablishedTheory)
}

/// Zero-angular-momentum observer's dφ/dt in rad/s outside the outer horizon.
pub fn frame_dragging_rad_s(
    gm: f64,
    spin: f64,
    r_m: f64,
    theta_rad: f64,
) -> Result<Output<f64>, Error> {
    check_angle(theta_rad)?;
    if !positive(r_m) || r_m <= outer_horizon_m(gm, spin)?.value {
        return Err(Error::InvalidInput);
    }
    if spin == 0.0 {
        return Ok(wrap(0.0, EstablishedTheory));
    }
    // BPT eqs. 2.3 and 2.5, dividing A by r⁴ before evaluation.
    let q = mass_length(gm, spin)? / r_m;
    let a = spin * q;
    let area = (1.0 + a * a).powi(2) - (a * theta_rad.sin()).powi(2) * (1.0 - 2.0 * q + a * a);
    let omega = (2.0 * C_M_S / r_m) * a * q / area;
    if omega == 0.0 {
        return Err(Error::NumericalFailure);
    }
    finite(omega, EstablishedTheory)
}

/// Bardeen impact parameters on a distant observer's screen (metres).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct ShadowPoint {
    pub alpha_m: f64,
    pub beta_m: f64,
}

/// Bound a single polyline to 256 KiB of f64 pairs.
pub const MAX_SHADOW_POINTS: usize = 16_384;

// Invert the Bardeen parameterization for screen angle φ around (-p, 0).
// u = r/M - 1, d = 1 - a*², p = a* sin i. No division by spin or sin i.
// The exterior root lies above the horizon and at or below r/M = 4.
fn screen_radius(d: f64, p: f64, cos_phi: f64) -> f64 {
    let mut lo = d.sqrt();
    let mut hi = 3.0;
    // The smallest representable horizon offset is 2^-26. 80 halvings
    // resolve one f64 ulp even there. Stop sooner at adjacent floats.
    for _ in 0..80 {
        let u = (lo + hi) * 0.5;
        if u == lo || u == hi {
            break;
        }
        let radius = 2.0 * (1.0 + u) * (1.0 - d / (u * u)).sqrt();
        if u * u - 2.0 - d - 2.0 * d / u + p * p < p * cos_phi * radius {
            lo = u;
        } else {
            hi = u;
        }
    }
    2.0 * (1.0 + hi) * (1.0 - d / (hi * hi)).sqrt()
}

/// One vertex, also used for stateless scalar access through Wasm.
pub fn shadow_point_m(
    gm: f64,
    spin: f64,
    inclination_rad: f64,
    n: usize,
    index: usize,
) -> Result<Output<ShadowPoint>, Error> {
    if !(3..=MAX_SHADOW_POINTS).contains(&n) || index >= n {
        return Err(Error::InvalidInput);
    }
    check_angle(inclination_rad)?;
    let m = mass_length(gm, spin)?;
    let p = spin * inclination_rad.sin();
    let (sin_phi, cos_phi) = (TAU * index as f64 / n as f64).sin_cos();
    let radius = screen_radius(one_minus_square(spin), p, cos_phi);
    let alpha_m = m * (radius * cos_phi - p);
    let beta_m = m * radius * sin_phi;
    if !alpha_m.is_finite() || !beta_m.is_finite() {
        return Err(Error::NumericalFailure);
    }
    Ok(wrap(ShadowPoint { alpha_m, beta_m }, EstablishedTheory))
}

/// N counterclockwise vertices from the rightmost point. Join last to first.
pub fn shadow_outline_m(
    gm: f64,
    spin: f64,
    inclination_rad: f64,
    n: usize,
) -> Result<Output<Vec<ShadowPoint>>, Error> {
    if !(3..=MAX_SHADOW_POINTS).contains(&n) {
        return Err(Error::InvalidInput);
    }
    let points = (0..n)
        .map(|i| shadow_point_m(gm, spin, inclination_rad, n, i).map(|point| point.value))
        .collect::<Result<Vec<_>, _>>()?;
    Ok(wrap(points, EstablishedTheory))
}
