//! Leading-order tidal relations. Sources and limits are in
//! docs/models/ASTRO_MODELS.md.
use crate::Classification::Approximation;
use crate::{output, positive, Error, Output, G};

/// Difference in the pull of a point mass M across a body of radius R whose
/// centre is at distance d, along the line of centres: 2GMR/d³. First order in
/// R/d; the exact near-side difference exceeds it by a fraction of about
/// 3R/(2d). Requires R < d.
pub fn tidal_acceleration_m_s2(
    perturber_mass_kg: f64,
    body_radius_m: f64,
    distance_m: f64,
) -> Result<Output<f64>, Error> {
    if !positive(perturber_mass_kg)
        || !positive(body_radius_m)
        || !distance_m.is_finite()
        || distance_m <= body_radius_m
    {
        return Err(Error::InvalidInput);
    }
    output(
        2.0 * G * perturber_mass_kg * body_radius_m / distance_m.powi(3),
        Approximation,
    )
}

/// Roche's approximate limit for a strengthless fluid satellite that deforms
/// in the primary's tide: d = 2.44 R_M (ρ_M / ρ_m)^(1/3).
pub fn roche_limit_fluid_m(
    primary_radius_m: f64,
    primary_density_kg_m3: f64,
    satellite_density_kg_m3: f64,
) -> Result<Output<f64>, Error> {
    roche(
        2.44,
        primary_radius_m,
        primary_density_kg_m3,
        satellite_density_kg_m3,
    )
}

/// Limit for a rigid spherical satellite held together only by its own
/// gravity: d = R_M (2 ρ_M / ρ_m)^(1/3), i.e. the coefficient 2^(1/3) ≈ 1.26.
pub fn roche_limit_rigid_m(
    primary_radius_m: f64,
    primary_density_kg_m3: f64,
    satellite_density_kg_m3: f64,
) -> Result<Output<f64>, Error> {
    roche(
        2f64.cbrt(),
        primary_radius_m,
        primary_density_kg_m3,
        satellite_density_kg_m3,
    )
}

fn roche(
    coefficient: f64,
    radius_m: f64,
    primary_density: f64,
    satellite_density: f64,
) -> Result<Output<f64>, Error> {
    if !positive(radius_m) || !positive(primary_density) || !positive(satellite_density) {
        return Err(Error::InvalidInput);
    }
    output(
        coefficient * radius_m * (primary_density / satellite_density).cbrt(),
        Approximation,
    )
}

/// Hill radius d (m / 3M)^(1/3) of a body of mass m at distance d from a host
/// of mass M, for m < M (the approximation assumes m ≪ M and a circular orbit).
/// The same rule the adapter uses to choose a host.
pub fn hill_radius_m(
    host_mass_kg: f64,
    body_mass_kg: f64,
    distance_m: f64,
) -> Result<Output<f64>, Error> {
    if !positive(host_mass_kg)
        || !positive(body_mass_kg)
        || !positive(distance_m)
        || body_mass_kg >= host_mass_kg
    {
        return Err(Error::InvalidInput);
    }
    output(
        distance_m * (body_mass_kg / (3.0 * host_mass_kg)).cbrt(),
        Approximation,
    )
}
