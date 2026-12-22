//! Exterior Schwarzschild geometry of a non-rotating, uncharged spherical
//! mass. Lengths are in metres; `rs_m` is the Schwarzschild radius 2GM/c².
//! Relations and sources are in docs/models/RELATIVITY.md, "Schwarzschild".
use crate::Classification::{Approximation, EstablishedTheory, NumericalApproximation};
use crate::{positive, wrap, Error, Output, C_M_S};

fn positive_output(value: f64, class: crate::Classification) -> Result<Output<f64>, Error> {
    if !positive(value) {
        return Err(Error::NumericalFailure);
    }
    Ok(wrap(value, class))
}

fn check_rs(rs_m: f64) -> Result<(), Error> {
    if positive(rs_m) {
        Ok(())
    } else {
        Err(Error::InvalidInput)
    }
}

/// r_s = 2GM/c² from the gravitational parameter GM (m³/s²), which is known
/// far more precisely than G or M separately.
pub fn schwarzschild_radius_m(gm_m3_s2: f64) -> Result<Output<f64>, Error> {
    if !positive(gm_m3_s2) {
        return Err(Error::InvalidInput);
    }
    positive_output(2.0 * gm_m3_s2 / (C_M_S * C_M_S), EstablishedTheory)
}

/// Unstable circular photon orbit, r = 1.5 r_s = 3GM/c².
pub fn photon_sphere_radius_m(rs_m: f64) -> Result<Output<f64>, Error> {
    check_rs(rs_m)?;
    positive_output(1.5 * rs_m, EstablishedTheory)
}

/// Innermost stable circular orbit of a massive test particle, r = 3 r_s.
pub fn isco_radius_m(rs_m: f64) -> Result<Output<f64>, Error> {
    check_rs(rs_m)?;
    positive_output(3.0 * rs_m, EstablishedTheory)
}

/// Impact parameter of light that asymptotes to the photon sphere,
/// b_c = (3√3/2) r_s. Light from infinity with b < b_c is captured.
pub fn critical_impact_parameter_m(rs_m: f64) -> Result<Output<f64>, Error> {
    check_rs(rs_m)?;
    positive_output(1.5 * 3f64.sqrt() * rs_m, EstablishedTheory)
}

fn outside(rs_m: f64, r_m: f64) -> Result<(), Error> {
    check_rs(rs_m)?;
    if r_m.is_finite() && r_m > rs_m {
        Ok(())
    } else {
        Err(Error::InvalidInput)
    }
}

/// dτ/dt = √(1 − r_s/r) of a static observer at r > r_s, relative to the
/// coordinate time of a static observer at infinity.
pub fn static_time_rate(rs_m: f64, r_m: f64) -> Result<Output<f64>, Error> {
    outside(rs_m, r_m)?;
    positive_output((0.5 * (-rs_m / r_m).ln_1p()).exp(), EstablishedTheory)
}

/// Redshift z = ν_emitted/ν_received − 1 = 1/√(1 − r_s/r) − 1 of light sent
/// from a static emitter at r > r_s to a static receiver at infinity.
/// Evaluated as expm1(−½ ln(1 − r_s/r)) so it stays precise in a weak field,
/// where z ≈ GM/(rc²).
pub fn gravitational_redshift(rs_m: f64, r_m: f64) -> Result<Output<f64>, Error> {
    outside(rs_m, r_m)?;
    positive_output((-0.5 * (-rs_m / r_m).ln_1p()).exp_m1(), EstablishedTheory)
}

/// dτ/dt = √(1 − 1.5 r_s/r) of a test particle on a circular geodesic, for
/// r > 1.5 r_s (orbits inside 3 r_s exist but are unstable).
pub fn circular_orbit_time_rate(rs_m: f64, r_m: f64) -> Result<Output<f64>, Error> {
    check_rs(rs_m)?;
    if !(r_m.is_finite() && r_m > 1.5 * rs_m) {
        return Err(Error::InvalidInput);
    }
    positive_output((0.5 * (-1.5 * rs_m / r_m).ln_1p()).exp(), EstablishedTheory)
}

/// Leading-order deflection 2r_s/b = 4GM/(bc²) of light passing a mass with
/// impact parameter b. Valid for b ≫ r_s; refused for b ≤ b_c.
pub fn weak_field_deflection_rad(rs_m: f64, impact_parameter_m: f64) -> Result<Output<f64>, Error> {
    check_rs(rs_m)?;
    let bc = critical_impact_parameter_m(rs_m)?.value;
    if !(impact_parameter_m.is_finite() && impact_parameter_m > bc) {
        return Err(Error::InvalidInput);
    }
    positive_output(2.0 * rs_m / impact_parameter_m, Approximation)
}

/// A light ray from infinity, traced through the Schwarzschild geometry.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Ray {
    /// The ray escapes; total bending relative to a straight line.
    Deflected(Deflection),
    /// The ray crosses the horizon r = r_s.
    Captured,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Deflection {
    /// α = 2φ_p − π, where φ_p is the orbital angle from infinity to
    /// periapsis. Can exceed 2π (the ray loops) close to b_c.
    pub angle_rad: f64,
    /// Estimated absolute error of `angle_rad`: Richardson estimate from two
    /// step sizes plus a bound on accumulated roundoff.
    pub error_estimate_rad: f64,
    /// Periapsis radius r_p (m).
    pub closest_approach_m: f64,
}

/// Step in orbital angle (rad) for the finer of the two runs is half this.
const STEP_RAD: f64 = 1.0 / 256.0;
/// Rays that have not reached periapsis or the horizon after this much
/// orbital angle are too close to b_c to classify.
const MAX_ANGLE_RAD: f64 = 64.0;

/// Traces light arriving from infinity with impact parameter b by integrating
/// the photon orbit equation d²u/dφ² = −u + (3/2) r_s u², u = 1/r, from u = 0,
/// du/dφ = 1/b with classical RK4, to periapsis (du/dφ = 0, located by Newton
/// iteration on the last step) or to the horizon (u = 1/r_s). The orbit is
/// symmetric about periapsis. Runs at two step sizes; if they disagree on
/// capture, or a ray is still unresolved after 64 rad (b within ~1e-12 of
/// b_c), returns `Error::NumericalFailure`. For b ≳ 1e8 r_s roundoff
/// dominates the reported error; use `weak_field_deflection_rad` there.
pub fn trace_light_ray(rs_m: f64, impact_parameter_m: f64) -> Result<Output<Ray>, Error> {
    check_rs(rs_m)?;
    if !positive(impact_parameter_m) {
        return Err(Error::InvalidInput);
    }
    // Dimensionless x = b u, ε = r_s / b: x'' = −x + 1.5 ε x², x(0) = 0, x'(0) = 1.
    let eps = rs_m / impact_parameter_m;
    if !(eps.is_finite() && eps >= 0.0) {
        return Err(Error::InvalidInput);
    }
    let coarse = integrate(eps, STEP_RAD)?;
    let fine = integrate(eps, 0.5 * STEP_RAD)?;
    let ray = match (coarse, fine) {
        (Outcome::Captured, Outcome::Captured) => Ray::Captured,
        (Outcome::Periapsis { phi: p1, .. }, Outcome::Periapsis { phi: p2, x, steps }) => {
            let angle = 2.0 * p2 - std::f64::consts::PI;
            let richardson = 2.0 * (p2 - p1).abs() / 15.0;
            let roundoff = steps as f64 * f64::EPSILON * 2.0 * p2.max(1.0);
            let closest = impact_parameter_m / x;
            if !(angle.is_finite() && closest.is_finite() && closest > rs_m) {
                return Err(Error::NumericalFailure);
            }
            Ray::Deflected(Deflection {
                angle_rad: angle,
                error_estimate_rad: richardson + roundoff,
                closest_approach_m: closest,
            })
        }
        _ => return Err(Error::NumericalFailure),
    };
    Ok(wrap(ray, NumericalApproximation))
}

#[derive(Clone, Copy, Debug)]
enum Outcome {
    Periapsis { phi: f64, x: f64, steps: usize },
    Captured,
}

fn accel(eps: f64, x: f64) -> f64 {
    (1.5 * eps * x - 1.0) * x
}

fn rk4(eps: f64, (x, y): (f64, f64), h: f64) -> (f64, f64) {
    let (k1x, k1y) = (y, accel(eps, x));
    let (k2x, k2y) = (y + 0.5 * h * k1y, accel(eps, x + 0.5 * h * k1x));
    let (k3x, k3y) = (y + 0.5 * h * k2y, accel(eps, x + 0.5 * h * k2x));
    let (k4x, k4y) = (y + h * k3y, accel(eps, x + h * k3x));
    (
        x + h / 6.0 * (k1x + 2.0 * k2x + 2.0 * k3x + k4x),
        y + h / 6.0 * (k1y + 2.0 * k2y + 2.0 * k3y + k4y),
    )
}

fn integrate(eps: f64, h: f64) -> Result<Outcome, Error> {
    let horizon = 1.0 / eps; // +∞ when ε = 0: never captured.
    let mut state = (0.0, 1.0);
    let mut phi = 0.0;
    let mut steps = 0usize;
    while phi < MAX_ANGLE_RAD {
        let next = rk4(eps, state, h);
        steps += 1;
        if next.0 >= horizon {
            return Ok(Outcome::Captured);
        }
        if next.1 <= 0.0 {
            // Periapsis inside this step: solve y(s) = 0 by Newton from the
            // linear-interpolation guess, using y' = accel(x).
            let mut s = h * state.1 / (state.1 - next.1);
            let mut at = rk4(eps, state, s);
            for _ in 0..20 {
                let slope = accel(eps, at.0);
                if slope >= 0.0 {
                    return Err(Error::NumericalFailure);
                }
                let ds = at.1 / slope;
                s = (s - ds).clamp(0.0, h);
                at = rk4(eps, state, s);
                if ds.abs() <= 1e-16 * h {
                    break;
                }
            }
            return Ok(Outcome::Periapsis {
                phi: phi + s,
                x: at.0,
                steps,
            });
        }
        state = next;
        phi = steps as f64 * h;
    }
    Err(Error::NumericalFailure)
}

/// Periapsis r_p of light from infinity with impact parameter b ≥ b_c: the
/// largest root of r³ − b²r + b²r_s = 0 (the turning-point condition
/// b² = r³/(r − r_s)), in trigonometric form
/// r_p = (2b/√3) cos(⅓ arccos(−b_c/b)). Gives b as b → ∞ and the photon
/// sphere 1.5 r_s at b = b_c. Refused for b < b_c (captured; no turning
/// point).
pub fn closest_approach_m(rs_m: f64, impact_parameter_m: f64) -> Result<Output<f64>, Error> {
    let bc = critical_impact_parameter_m(rs_m)?.value;
    let b = impact_parameter_m;
    if !(b.is_finite() && b >= bc) {
        return Err(Error::InvalidInput);
    }
    let theta = (-bc / b).clamp(-1.0, 1.0).acos();
    let r = 2.0 * b / 3f64.sqrt() * (theta / 3.0).cos();
    // Roundoff can put r a few ulps below 1.5 r_s at b = b_c.
    positive_output(r.max(1.5 * rs_m), EstablishedTheory)
}

/// Difference in radial acceleration across a radial separation L (proper
/// length, L ≪ r), Δa = 2GM·L/r³. This is the radial–time Riemann component
/// of the Schwarzschild metric in the orthonormal frame of a static or
/// radially moving (e.g. freely infalling) observer, which radial boosts
/// leave unchanged (MTW §31.2), so it is exact in those frames for any
/// r > 0, to first order in L/r (geodesic deviation).
pub fn radial_tidal_acceleration(
    gm_m3_s2: f64,
    r_m: f64,
    length_m: f64,
) -> Result<Output<f64>, Error> {
    if !(positive(gm_m3_s2) && positive(r_m) && positive(length_m)) {
        return Err(Error::InvalidInput);
    }
    positive_output(
        2.0 * gm_m3_s2 * length_m / (r_m * r_m * r_m),
        EstablishedTheory,
    )
}

/// Radius at which the radial tidal acceleration difference across L reaches
/// `max_accel` (m/s²): r = (2GM·L / a_max)^(1/3), the inverse of
/// `radial_tidal_acceleration`. Same frame and validity.
pub fn spaghettification_radius_m(
    gm_m3_s2: f64,
    length_m: f64,
    max_accel_m_s2: f64,
) -> Result<Output<f64>, Error> {
    if !(positive(gm_m3_s2) && positive(length_m) && positive(max_accel_m_s2)) {
        return Err(Error::InvalidInput);
    }
    positive_output(
        (2.0 * gm_m3_s2 * length_m / max_accel_m_s2).cbrt(),
        EstablishedTheory,
    )
}
