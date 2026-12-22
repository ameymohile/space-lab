//! Special relativity in an inertial Cartesian frame. Velocities are given as
//! β = v/c (dimensionless); `C_M_S` converts. Relations and conventions are in
//! docs/models/RELATIVITY.md, "Special relativity".
use crate::Classification::EstablishedTheory;
use crate::{dot, finite, finite3, wrap, Error, Output, Vec3};

/// A contravariant 4-vector (or an event) with the time component scaled to
/// the units of the spatial ones: (ct, x, y, z) for an event in metres, or
/// (E/c, p) for a 4-momentum. Signature (−, +, +, +).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct FourVector {
    pub t: f64,
    pub x: Vec3,
}

impl FourVector {
    pub fn new(t: f64, x: Vec3) -> Self {
        Self { t, x }
    }

    fn is_finite(&self) -> bool {
        self.t.is_finite() && finite3(self.x)
    }
}

/// Squared β of a velocity vector, if it is finite and slower than light.
fn subluminal(beta: Vec3) -> Result<f64, Error> {
    if !finite3(beta) {
        return Err(Error::InvalidInput);
    }
    let b2 = dot(beta, beta);
    if b2 >= 1.0 {
        return Err(Error::InvalidInput);
    }
    Ok(b2)
}

fn speed_ok(beta: f64) -> bool {
    beta.is_finite() && beta.abs() < 1.0
}

/// γ from β² < 1, written as 1/√((1−β)(1+β)) for the scalar form to keep
/// precision as β → 1.
fn gamma_of(beta: f64) -> f64 {
    1.0 / ((1.0 - beta) * (1.0 + beta)).sqrt()
}

/// γ = 1/√(1 − β²) for |β| < 1.
pub fn lorentz_factor(beta: f64) -> Result<Output<f64>, Error> {
    if !speed_ok(beta) {
        return Err(Error::InvalidInput);
    }
    finite(gamma_of(beta), EstablishedTheory)
}

/// Components in frame S′ of a 4-vector (or event) given in frame S, where S′
/// moves with velocity β (any direction, |β| < 1) relative to S and the
/// origins coincide at t = 0 (pure boost, no rotation):
/// t′ = γ(t − β·x), x′ = x + (γ²/(γ+1))(β·x)β − γtβ.
/// The inverse transformation is `boost(-β, ·)`.
pub fn boost(beta: Vec3, v: FourVector) -> Result<Output<FourVector>, Error> {
    let b2 = subluminal(beta)?;
    if !v.is_finite() {
        return Err(Error::InvalidInput);
    }
    let g = 1.0 / (1.0 - b2).sqrt();
    let bx = dot(beta, v.x);
    let k = g * g / (g + 1.0) * bx - g * v.t;
    let out = FourVector {
        t: g * (v.t - bx),
        x: [
            v.x[0] + k * beta[0],
            v.x[1] + k * beta[1],
            v.x[2] + k * beta[2],
        ],
    };
    if !out.is_finite() {
        return Err(Error::NumericalFailure);
    }
    Ok(wrap(out, EstablishedTheory))
}

/// Minkowski square ⟨v, v⟩ = −t² + |x|² (m² for an event separation):
/// negative for timelike, zero for null, positive for spacelike.
pub fn interval(v: FourVector) -> Result<Output<f64>, Error> {
    if !v.is_finite() {
        return Err(Error::InvalidInput);
    }
    finite(dot(v.x, v.x) - v.t * v.t, EstablishedTheory)
}

/// Velocity in S of a body moving with β_body relative to S′, where S′ moves
/// with β_frame relative to S (axes parallel in the boost sense):
/// β = [β_f + β_b/γ_f + (γ_f/(γ_f+1))(β_f·β_b)β_f] / (1 + β_f·β_b).
/// Not commutative for non-parallel velocities (Thomas–Wigner rotation).
pub fn add_velocities(beta_frame: Vec3, beta_body: Vec3) -> Result<Output<Vec3>, Error> {
    let b2 = subluminal(beta_frame)?;
    subluminal(beta_body)?;
    let g = 1.0 / (1.0 - b2).sqrt();
    let vu = dot(beta_frame, beta_body);
    let denominator = 1.0 + vu;
    let k = 1.0 + g / (g + 1.0) * vu;
    let out = [0, 1, 2].map(|i| (beta_frame[i] * k + beta_body[i] / g) / denominator);
    if !finite3(out) {
        return Err(Error::NumericalFailure);
    }
    Ok(wrap(out, EstablishedTheory))
}

/// Coordinate time γτ that elapses in a frame where a clock moves at β while
/// the clock records proper time τ.
pub fn dilated_time_s(proper_time_s: f64, beta: f64) -> Result<Output<f64>, Error> {
    if !proper_time_s.is_finite() || !speed_ok(beta) {
        return Err(Error::InvalidInput);
    }
    finite(proper_time_s * gamma_of(beta), EstablishedTheory)
}

/// Length L₀/γ along the motion of a rod with rest length L₀ moving at β.
pub fn contracted_length_m(proper_length_m: f64, beta: f64) -> Result<Output<f64>, Error> {
    if !proper_length_m.is_finite() || !speed_ok(beta) {
        return Err(Error::InvalidInput);
    }
    finite(proper_length_m / gamma_of(beta), EstablishedTheory)
}

/// Doppler factor D = ν_received / ν_emitted = 1 / (γ(1 − β cos θ)) for a
/// source moving at speed β, with θ the angle between the source velocity
/// and the direction from source to receiver, measured in the receiver's
/// frame. θ = 0 (approach) gives √((1+β)/(1−β)), θ = π/2 gives 1/γ.
pub fn doppler_factor(beta: f64, cos_theta: f64) -> Result<Output<f64>, Error> {
    if !speed_ok(beta) || !cos_theta.is_finite() || cos_theta.abs() > 1.0 {
        return Err(Error::InvalidInput);
    }
    let d = 1.0 / (gamma_of(beta) * (1.0 - beta * cos_theta));
    if !(d.is_finite() && d > 0.0) {
        return Err(Error::NumericalFailure);
    }
    Ok(wrap(d, EstablishedTheory))
}

/// Aberration for an observer moving at speed β through a frame S in which a
/// source is at rest. θ is the angle between the observer's velocity and the
/// direction towards the source in S; returns cos θ′ in the observer frame:
/// cos θ′ = (cos θ + β)/(1 + β cos θ). Sources crowd forward as β → 1.
pub fn aberration_cos(beta: f64, cos_theta: f64) -> Result<Output<f64>, Error> {
    if !speed_ok(beta) || !cos_theta.is_finite() || cos_theta.abs() > 1.0 {
        return Err(Error::InvalidInput);
    }
    let c = ((cos_theta + beta) / (1.0 + beta * cos_theta)).clamp(-1.0, 1.0);
    finite(c, EstablishedTheory)
}

/// Which intensity a beaming ratio applies to.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Intensity {
    /// Specific intensity I_ν (W m⁻² Hz⁻¹ sr⁻¹) compared at the Doppler-shifted
    /// frequency: I′_ν′(Dν) = D³ I_ν(ν), because I_ν/ν³ is invariant.
    Specific,
    /// Frequency-integrated intensity I = ∫I_ν dν (W m⁻² sr⁻¹): I′ = D⁴ I.
    Bolometric,
}

/// D³ or D⁴, per `Intensity`. Ratios are per unit solid angle (surface
/// brightness); D is any positive Doppler factor.
pub fn beaming_ratio(doppler: f64, kind: Intensity) -> Result<Output<f64>, Error> {
    if !(doppler.is_finite() && doppler > 0.0) {
        return Err(Error::InvalidInput);
    }
    let r = match kind {
        Intensity::Specific => doppler.powi(3),
        Intensity::Bolometric => doppler.powi(4),
    };
    if !(r.is_finite() && r > 0.0) {
        return Err(Error::NumericalFailure);
    }
    Ok(wrap(r, EstablishedTheory))
}

/// What an observer moving with β sees of light from one rest-frame direction.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct SkyPoint {
    /// Unit direction towards the source in the observer's frame.
    pub direction: Vec3,
    /// ν_observed / ν_rest = γ(1 + β·n) = D.
    pub frequency_ratio: f64,
    pub observed_frequency_hz: f64,
    /// D³ (see `Intensity::Specific`).
    pub specific_intensity_ratio: f64,
    /// D⁴ (see `Intensity::Bolometric`).
    pub bolometric_intensity_ratio: f64,
}

/// Sky map for a renderer: an observer moving with velocity β through a frame
/// in which the sources are at rest sees light that arrives from rest-frame
/// direction n (towards the source; any nonzero vector, normalized here) at
/// frequency ν. Returns the observer-frame direction
/// n′ = [n + (γ²/(γ+1))(β·n)β + γβ] / (γ(1 + β·n)), frequency ratio D and the
/// intensity ratios D³, D⁴. Obtained by boosting the photon 4-momentum.
pub fn sky_map(
    observer_beta: Vec3,
    rest_direction: Vec3,
    rest_frequency_hz: f64,
) -> Result<Output<SkyPoint>, Error> {
    let b2 = subluminal(observer_beta)?;
    if !finite3(rest_direction) || !(rest_frequency_hz.is_finite() && rest_frequency_hz > 0.0) {
        return Err(Error::InvalidInput);
    }
    let norm = dot(rest_direction, rest_direction).sqrt();
    if !(norm.is_finite() && norm > 0.0) {
        return Err(Error::InvalidInput);
    }
    let n = rest_direction.map(|c| c / norm);
    let g = 1.0 / (1.0 - b2).sqrt();
    let bn = dot(observer_beta, n);
    let d = g * (1.0 + bn);
    let k = g * g / (g + 1.0) * bn + g;
    let raw = [0, 1, 2].map(|i| n[i] + k * observer_beta[i]);
    let raw_norm = dot(raw, raw).sqrt();
    let direction = raw.map(|c| c / raw_norm);
    let point = SkyPoint {
        direction,
        frequency_ratio: d,
        observed_frequency_hz: d * rest_frequency_hz,
        specific_intensity_ratio: d.powi(3),
        bolometric_intensity_ratio: d.powi(4),
    };
    let ok = finite3(direction)
        && raw_norm > 0.0
        && [
            d,
            point.observed_frequency_hz,
            point.specific_intensity_ratio,
            point.bolometric_intensity_ratio,
        ]
        .iter()
        .all(|x| x.is_finite() && *x > 0.0);
    if !ok {
        return Err(Error::NumericalFailure);
    }
    Ok(wrap(point, EstablishedTheory))
}
