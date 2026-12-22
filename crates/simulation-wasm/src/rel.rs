//! wasm-v1.8 relativity exports (docs/contracts/wasm-v1.md, ADR-0003). They
//! are stateless: no Lab is read or written, so they work before `lab_reset`.
//! Each forwards to `crates/relativity`; any `Err` becomes NaN. The only
//! mappings here are ABI encodings fixed by the contract: a captured ray is
//! +∞ deflection, 0 error and +∞ closest approach.
//!
//! `#[no_mangle]` is reported by the `unsafe_code` lint (see the crate docs).
//! These symbols use the unique `rel_` prefix, take and return only `f64`,
//! and contain no `unsafe` blocks.
#![allow(unsafe_code)]

use relativity::{self as r, Error, Output, Ray};

fn value(result: Result<Output<f64>, Error>) -> f64 {
    result.map_or(f64::NAN, |o| o.value)
}

/// The traced ray, or `None` for invalid input or an unclassifiable ray.
fn ray(rs_m: f64, b_m: f64) -> Option<Ray> {
    r::trace_light_ray(rs_m, b_m).ok().map(|o| o.value)
}

#[no_mangle]
pub extern "C" fn rel_lorentz(beta: f64) -> f64 {
    value(r::lorentz_factor(beta))
}

#[no_mangle]
pub extern "C" fn rel_doppler(beta: f64, cos_theta: f64) -> f64 {
    value(r::doppler_factor(beta, cos_theta))
}

#[no_mangle]
pub extern "C" fn rel_aberration_cos(beta: f64, cos_theta: f64) -> f64 {
    value(r::aberration_cos(beta, cos_theta))
}

#[no_mangle]
pub extern "C" fn rel_deflection(rs_m: f64, b_m: f64) -> f64 {
    match ray(rs_m, b_m) {
        Some(Ray::Deflected(d)) => d.angle_rad,
        Some(Ray::Captured) => f64::INFINITY,
        None => f64::NAN,
    }
}

#[no_mangle]
pub extern "C" fn rel_deflection_error(rs_m: f64, b_m: f64) -> f64 {
    match ray(rs_m, b_m) {
        Some(Ray::Deflected(d)) => d.error_estimate_rad,
        Some(Ray::Captured) => 0.0,
        None => f64::NAN,
    }
}

#[no_mangle]
pub extern "C" fn rel_closest_approach(rs_m: f64, b_m: f64) -> f64 {
    let Ok(bc) = r::critical_impact_parameter_m(rs_m) else {
        return f64::NAN;
    };
    if b_m.is_finite() && b_m > 0.0 && b_m < bc.value {
        return f64::INFINITY;
    }
    value(r::closest_approach_m(rs_m, b_m))
}

#[no_mangle]
pub extern "C" fn rel_static_rate(rs_m: f64, r_m: f64) -> f64 {
    value(r::static_time_rate(rs_m, r_m))
}

#[no_mangle]
pub extern "C" fn rel_orbit_rate(rs_m: f64, r_m: f64) -> f64 {
    value(r::circular_orbit_time_rate(rs_m, r_m))
}

#[no_mangle]
pub extern "C" fn rel_redshift(rs_m: f64, r_m: f64) -> f64 {
    value(r::gravitational_redshift(rs_m, r_m))
}

#[no_mangle]
pub extern "C" fn rel_radial_tidal(gm: f64, r_m: f64, length_m: f64) -> f64 {
    value(r::radial_tidal_acceleration(gm, r_m, length_m))
}

#[no_mangle]
pub extern "C" fn rel_spaghettification_radius(gm: f64, length_m: f64, max_accel: f64) -> f64 {
    value(r::spaghettification_radius_m(gm, length_m, max_accel))
}

#[no_mangle]
pub extern "C" fn rel_isco(rs_m: f64) -> f64 {
    value(r::isco_radius_m(rs_m))
}

#[no_mangle]
pub extern "C" fn rel_photon_sphere(rs_m: f64) -> f64 {
    value(r::photon_sphere_radius_m(rs_m))
}

#[no_mangle]
pub extern "C" fn rel_critical_b(rs_m: f64) -> f64 {
    value(r::critical_impact_parameter_m(rs_m))
}

#[no_mangle]
pub extern "C" fn rel_schwarzschild_radius(gm: f64) -> f64 {
    value(r::schwarzschild_radius_m(gm))
}
