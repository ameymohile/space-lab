//! HYPOTHETICAL. The Ellis (Ellis–Bronnikov) traversable wormhole,
//! ds² = −c²dt² + dl² + (b₀² + l²) dΩ², the zero-tidal-force example of
//! Morris & Thorne (1988, Am. J. Phys. 56, 395). Holding it open requires
//! exotic matter (negative energy density) that has never been observed, and
//! there is no evidence that traversable wormholes exist. Every output is
//! classified `Classification::Hypothetical`: exact (or numerically solved)
//! within this metric, which describes no known object.
//!
//! Lengths are in metres. `b0_m` is the throat radius b₀ > 0; `l_m` is the
//! proper radial distance from the throat (negative on the other side); the
//! areal radius is r(l) = √(b₀² + l²). Relations, derivations and sources are
//! in docs/models/RELATIVITY.md, "Wormholes (hypothetical)".
use crate::Classification::Hypothetical;
use crate::{positive, wrap, Error, Output, C_M_S};
use std::f64::consts::PI;

fn check_b0(b0_m: f64) -> Result<(), Error> {
    if positive(b0_m) {
        Ok(())
    } else {
        Err(Error::InvalidInput)
    }
}

fn out(value: f64) -> Result<Output<f64>, Error> {
    if value.is_finite() {
        Ok(wrap(value, Hypothetical))
    } else {
        Err(Error::NumericalFailure)
    }
}

/// Circumference of the throat, 2πb₀: the smallest circle around it.
pub fn throat_circumference_m(b0_m: f64) -> Result<Output<f64>, Error> {
    check_b0(b0_m)?;
    out(2.0 * PI * b0_m)
}

/// Areal radius r(l) = √(b₀² + l²): a sphere at l has area 4πr².
pub fn areal_radius_m(b0_m: f64, l_m: f64) -> Result<Output<f64>, Error> {
    check_b0(b0_m)?;
    if !l_m.is_finite() {
        return Err(Error::InvalidInput);
    }
    out(b0_m.hypot(l_m))
}

/// Height z(l) = b₀ asinh(l/b₀) of the equatorial slice embedded in flat
/// 3-space (a catenoid, r = b₀ cosh(z/b₀)). A picture of the spatial
/// geometry only; the extra dimension has no physical meaning.
pub fn embedding_height_m(b0_m: f64, l_m: f64) -> Result<Output<f64>, Error> {
    check_b0(b0_m)?;
    if !l_m.is_finite() {
        return Err(Error::InvalidInput);
    }
    out(b0_m * (l_m / b0_m).asinh())
}

fn check_ray(b0_m: f64, b_m: f64) -> Result<f64, Error> {
    check_b0(b0_m)?;
    if !b_m.is_finite() {
        return Err(Error::InvalidInput);
    }
    Ok(b_m.abs())
}

/// Whether light with impact parameter b (either sign: the sign is the sense
/// of rotation) passes through the throat: |b| < b₀. At |b| = b₀ the ray
/// winds onto the unstable circular light orbit at the throat and does not
/// cross (false).
pub fn crosses_throat(b0_m: f64, b_m: f64) -> Result<Output<bool>, Error> {
    let b = check_ray(b0_m, b_m)?;
    Ok(wrap(b < b0_m, Hypothetical))
}

/// Turning point |l_t| = √(b² − b₀²) of light with |b| ≥ b₀, where
/// b₀² + l² = b² (0 at |b| = b₀, approached only asymptotically). Refused for
/// |b| < b₀: that ray crosses the throat and has no turning point.
pub fn turning_point_m(b0_m: f64, b_m: f64) -> Result<Output<f64>, Error> {
    let b = check_ray(b0_m, b_m)?;
    if b < b0_m {
        return Err(Error::InvalidInput);
    }
    out(((b - b0_m) * (b + b0_m)).sqrt())
}

/// Which asymptotic region a ray from this side ends in.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Side {
    /// Turned back at l_t; |b| > b₀.
    ThisSide,
    /// Passed through the throat to l → −∞; |b| < b₀.
    OtherSide,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Ray {
    pub side: Side,
    /// Total change of the azimuth φ from l = +∞ to the far end (l = +∞ or
    /// −∞). A straight line in flat space sweeps π.
    pub sweep_rad: f64,
    /// sweep − π. Positive (towards the throat) on this side; on the other
    /// side it runs from −π (b = 0: straight through) upwards.
    pub deflection_rad: f64,
    /// Estimated absolute error of both angles: trapezoid step-halving
    /// difference, plus the truncated-tail bound and a roundoff bound.
    pub error_estimate_rad: f64,
}

/// Trapezoid step of the finer run; the coarser run uses twice this.
const STEP: f64 = 1.0 / 8.0;

/// ∫₀^S g with the trapezoid rule at step h (g is even in s, so the rule is
/// spectrally accurate). Returns (value, number of terms).
fn trapezoid(g: &dyn Fn(f64) -> f64, s_max: f64, h: f64) -> (f64, usize) {
    let n = (s_max / h).ceil() as usize;
    let h = s_max / n as f64;
    let mut sum = 0.5 * (g(0.0) + g(s_max));
    for i in 1..n {
        sum += g(i as f64 * h);
    }
    (sum * h, n)
}

/// Traces light arriving from l = +∞ with impact parameter b by numerical
/// integration of the equatorial null geodesic, dφ/dl = b/(r√(r² − b²)).
/// Substituting l = l_t cosh s (|b| > b₀) or l = √(b₀² − b²) sinh s
/// (|b| < b₀) removes the endpoint singularity and gives, with k′ the
/// complementary modulus (k′² = 1 − b₀²/b² or 1 − b²/b₀²):
/// - this side: α = 2∫₀^∞ k² sinh²s / (cosh s · D · (cosh s + D)) ds, with
///   k = b₀/|b| and D = √(1 + k′² sinh²s), which is sweep − π without
///   cancellation (π = 2∫₀^∞ ds / cosh s);
/// - other side: sweep = 2k∫₀^∞ ds / D, with k = |b|/b₀.
///
/// Both integrands are analytic within |Im s| < π/2 and decay as e^(−s);
/// the trapezoid rule runs to S = ln(4/k′) + 40 at steps 1/4 and 1/8.
/// |b| = b₀ (the ray never leaves the throat) is `InvalidInput`.
pub fn trace_ray(b0_m: f64, b_m: f64) -> Result<Output<Ray>, Error> {
    let b = check_ray(b0_m, b_m)?;
    if b == b0_m {
        return Err(Error::InvalidInput);
    }
    let this_side = b > b0_m;
    let (k, kp) = if this_side {
        (b0_m / b, ((b - b0_m) * (b + b0_m)).sqrt() / b)
    } else {
        (b / b0_m, ((b0_m - b) * (b0_m + b)).sqrt() / b0_m)
    };
    if !(kp > 0.0 && kp.is_finite()) {
        return Err(Error::NumericalFailure);
    }
    let s_max = (4.0 / kp).ln() + 40.0;
    let d = move |s: f64| (1.0 + (kp * s.sinh()).powi(2)).sqrt();
    let (g, tail): (Box<dyn Fn(f64) -> f64>, f64) = if this_side {
        // g ≤ k²/(k′ cosh s) ≤ 2k²e^(−s)/k′, so 2∫_S^∞ g ≤ 4k²e^(−S)/k′.
        let g = move |s: f64| {
            let (sh, ch) = (s.sinh(), s.cosh());
            let dd = d(s);
            2.0 * k * k * sh * sh / (ch * dd * (ch + dd))
        };
        (Box::new(g), 4.0 * k * k / kp * (-s_max).exp())
    } else {
        // g ≤ k/(k′ sinh s) ≤ 2.0001 k e^(−s)/k′ for s ≥ S ≥ 40.
        let g = move |s: f64| 2.0 * k / d(s);
        (Box::new(g), 4.0002 * k / kp * (-s_max).exp())
    };
    let (coarse, _) = trapezoid(g.as_ref(), s_max, 2.0 * STEP);
    let (fine, n) = trapezoid(g.as_ref(), s_max, STEP);
    let roundoff = n as f64 * f64::EPSILON * fine.abs().max(f64::MIN_POSITIVE);
    let error = (fine - coarse).abs() + tail + roundoff;
    let (sweep, deflection) = if this_side {
        (PI + fine, fine)
    } else {
        (fine, fine - PI)
    };
    if !(sweep.is_finite() && deflection.is_finite() && error.is_finite()) {
        return Err(Error::NumericalFailure);
    }
    Ok(wrap(
        Ray {
            side: if this_side {
                Side::ThisSide
            } else {
                Side::OtherSide
            },
            sweep_rad: sweep,
            deflection_rad: deflection,
            error_estimate_rad: error,
        },
        Hypothetical,
    ))
}

/// Arithmetic–geometric mean of 1 and x, 0 < x ≤ 1.
fn agm1(x: f64) -> f64 {
    let (mut a, mut g) = (1.0_f64, x);
    for _ in 0..64 {
        if (a - g).abs() <= 2.0 * f64::EPSILON * a {
            break;
        }
        (a, g) = (0.5 * (a + g), (a * g).sqrt());
    }
    0.5 * (a + g)
}

/// Closed form of the deflection, via K(k) = π / (2 AGM(1, k′)):
/// - this side, α = 2K(b₀/|b|) − π (Nakajima & Asada 2012, Phys. Rev. D 85,
///   107501, eq. 9 with k = a/b);
/// - other side, α = 2(|b|/b₀) K(|b|/b₀) − π (derived in RELATIVITY.md by the
///   same substitution; not taken from a paper).
///
/// On this side it loses relative precision as α → 0 (absolute error
/// ~1e-15 rad); `trace_ray` does not. |b| = b₀ is `InvalidInput`.
pub fn closed_form_deflection_rad(b0_m: f64, b_m: f64) -> Result<Output<f64>, Error> {
    let b = check_ray(b0_m, b_m)?;
    if b == b0_m {
        return Err(Error::InvalidInput);
    }
    let value = if b > b0_m {
        let kp = ((b - b0_m) * (b + b0_m)).sqrt() / b;
        PI / agm1(kp) - PI
    } else {
        let kp = ((b0_m - b) * (b0_m + b)).sqrt() / b0_m;
        (b / b0_m) * PI / agm1(kp) - PI
    };
    out(value)
}

/// Leading weak-field deflection α ≈ (π/4)(b₀/b)² for |b| ≫ b₀ (Nakajima &
/// Asada 2012, eq. 14, whose next term is (9π/64)(b₀/b)⁴). Refused for
/// |b| ≤ b₀.
pub fn weak_field_deflection_rad(b0_m: f64, b_m: f64) -> Result<Output<f64>, Error> {
    let b = check_ray(b0_m, b_m)?;
    if b <= b0_m {
        return Err(Error::InvalidInput);
    }
    let x = b0_m / b;
    out(0.25 * PI * x * x)
}

fn check_trip(half_length_m: f64, speed_m_s: f64) -> Result<(), Error> {
    if positive(half_length_m) && positive(speed_m_s) && speed_m_s < C_M_S {
        Ok(())
    } else {
        Err(Error::InvalidInput)
    }
}

/// Duration of a radial trip from l = −L to l = +L (proper distance 2L) at
/// speed v measured by static observers: 2L/v. g_tt = −c² everywhere, so this
/// is also the time on every static observer's clock (no gravitational time
/// dilation). A radial geodesic keeps v constant: no engine is needed.
pub fn trip_time_static_s(half_length_m: f64, speed_m_s: f64) -> Result<Output<f64>, Error> {
    check_trip(half_length_m, speed_m_s)?;
    out(2.0 * half_length_m / speed_m_s)
}

/// The traveller's own (proper) time for the same trip: 2L/(γv).
pub fn trip_time_traveller_s(half_length_m: f64, speed_m_s: f64) -> Result<Output<f64>, Error> {
    check_trip(half_length_m, speed_m_s)?;
    let beta = speed_m_s / C_M_S;
    out(2.0 * half_length_m * ((1.0 - beta) * (1.0 + beta)).sqrt() / speed_m_s)
}

fn check_tidal(b0_m: f64, l_m: f64, speed_m_s: f64, length_m: f64) -> Result<(), Error> {
    check_b0(b0_m)?;
    let speed_ok = (0.0..C_M_S).contains(&speed_m_s);
    if l_m.is_finite() && speed_ok && positive(length_m) {
        Ok(())
    } else {
        Err(Error::InvalidInput)
    }
}

/// Radial (head-to-foot) tidal acceleration difference across length L for a
/// static or radially moving traveller: exactly 0 in this metric, because
/// g_tt is constant (no redshift function, Φ = 0) and radial boosts leave the
/// radial–time curvature component zero. Validates its input like the rest.
pub fn radial_tidal_acceleration(
    b0_m: f64,
    l_m: f64,
    speed_m_s: f64,
    length_m: f64,
) -> Result<Output<f64>, Error> {
    check_tidal(b0_m, l_m, speed_m_s, length_m)?;
    out(0.0)
}

/// Lateral (side-to-side) tidal stretching across length L for a traveller
/// moving radially at speed v: Δa = γ²v² b₀² L / r⁴, from the curvature
/// −b₀²/r⁴ of the (l, θ) section of space, seen by a moving observer
/// (derivation in RELATIVITY.md). Zero for a static traveller; largest at the
/// throat, γ²v²L/b₀².
pub fn lateral_tidal_acceleration(
    b0_m: f64,
    l_m: f64,
    speed_m_s: f64,
    length_m: f64,
) -> Result<Output<f64>, Error> {
    check_tidal(b0_m, l_m, speed_m_s, length_m)?;
    let beta = speed_m_s / C_M_S;
    let gamma2_v2 = speed_m_s * speed_m_s / ((1.0 - beta) * (1.0 + beta));
    let r = b0_m.hypot(l_m);
    out(gamma2_v2 * (b0_m / r).powi(2) / (r * r) * length_m)
}
