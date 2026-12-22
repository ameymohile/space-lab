use crate::Classification::{Approximation, EmpiricalFit, EstablishedTheory};
use crate::{output, polynomial, positive, Error, Output, AU_M, G, SOLAR_LUMINOSITY_W};
use std::f64::consts::PI;

/// Blackbody temperature for an orbit outside the star. Redistribution is
/// projected area / emitting area, from 1/4 (uniform globe) to 1/2 (dayside).
pub fn equilibrium_temperature_k(
    star_temperature_k: f64,
    star_radius_m: f64,
    distance_m: f64,
    bond_albedo: f64,
    redistribution: f64,
) -> Result<Output<f64>, Error> {
    if !positive(star_temperature_k)
        || !positive(star_radius_m)
        || !distance_m.is_finite()
        || distance_m <= star_radius_m
        || !(0.0..=1.0).contains(&bond_albedo)
        || !(0.25..=0.5).contains(&redistribution)
    {
        return Err(Error::InvalidInput);
    }
    // A perfect reflector absorbs no power in this model.
    if bond_albedo == 1.0 {
        return Ok(Output {
            value: 0.0,
            classification: Approximation,
        });
    }
    let dilution = (star_radius_m / distance_m).sqrt();
    output(
        star_temperature_k * dilution * ((1.0 - bond_albedo) * redistribution).sqrt().sqrt(),
        Approximation,
    )
}

/// Bolometric incident flux relative to one nominal solar luminosity at 1 au.
pub fn insolation(luminosity_w: f64, distance_m: f64) -> Result<Output<f64>, Error> {
    if !positive(luminosity_w) || !positive(distance_m) {
        return Err(Error::InvalidInput);
    }
    output(
        luminosity_w / SOLAR_LUMINOSITY_W * (AU_M / distance_m).powi(2),
        EstablishedTheory,
    )
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct HabitableZone {
    pub inner_m: Output<f64>,
    pub outer_m: Output<f64>,
}

/// Conservative habitable zone from Kopparapu et al. (2014, ApJL 787, L29),
/// Table 1, Eqs. 4–5, one-Earth-mass column: runaway greenhouse (inner) to
/// maximum greenhouse (outer). Valid for 2600 K ≤ T_eff ≤ 7200 K. These
/// supersede the corresponding Kopparapu et al. (2013) coefficients.
pub fn habitable_zone(luminosity_w: f64, temperature_k: f64) -> Result<HabitableZone, Error> {
    if !positive(luminosity_w) || !(2600.0..=7200.0).contains(&temperature_k) {
        return Err(Error::InvalidInput);
    }
    let edge = |coefficients| {
        let flux = polynomial(temperature_k - 5780.0, coefficients);
        output(
            AU_M * (luminosity_w / SOLAR_LUMINOSITY_W / flux).sqrt(),
            EmpiricalFit,
        )
    };
    Ok(HabitableZone {
        inner_m: edge([1.107, 1.332e-4, 1.58e-8, -8.308e-12, -1.931e-15])?,
        outer_m: edge([0.356, 6.171e-5, 1.698e-9, -3.198e-12, -5.575e-16])?,
    })
}

/// Newtonian surface escape speed from an isolated sphere.
pub fn escape_speed_m_s(mass_kg: f64, radius_m: f64) -> Result<Output<f64>, Error> {
    check_body(mass_kg, radius_m)?;
    output((2.0 * G * mass_kg / radius_m).sqrt(), EstablishedTheory)
}

/// Mean density inside the volume-equivalent radius.
pub fn bulk_density_kg_m3(mass_kg: f64, radius_m: f64) -> Result<Output<f64>, Error> {
    check_body(mass_kg, radius_m)?;
    output(
        mass_kg / ((4.0 / 3.0) * PI * radius_m.powi(3)),
        EstablishedTheory,
    )
}

/// Gravitational acceleration, excluding rotation and external fields.
pub fn surface_gravity_m_s2(mass_kg: f64, radius_m: f64) -> Result<Output<f64>, Error> {
    check_body(mass_kg, radius_m)?;
    output(G * mass_kg / radius_m.powi(2), EstablishedTheory)
}

fn check_body(mass_kg: f64, radius_m: f64) -> Result<(), Error> {
    if !positive(mass_kg) || !positive(radius_m) {
        return Err(Error::InvalidInput);
    }
    Ok(())
}
