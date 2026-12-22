//! Stateless scalar Kerr exports. As in rel.rs, only #[no_mangle] requires
//! the lint exception. All symbols have the kerr_ prefix.
#![allow(unsafe_code)]

use relativity::kerr::{self, Direction};
use relativity::{Error, Output};

fn value(result: Result<Output<f64>, Error>) -> f64 {
    result.map_or(f64::NAN, |o| o.value)
}

fn direction(sign: f64) -> Result<Direction, Error> {
    match sign {
        1.0 => Ok(Direction::Prograde),
        -1.0 => Ok(Direction::Retrograde),
        _ => Err(Error::InvalidInput),
    }
}

#[no_mangle]
pub extern "C" fn kerr_outer_horizon(gm: f64, spin: f64) -> f64 {
    value(kerr::outer_horizon_m(gm, spin))
}

#[no_mangle]
pub extern "C" fn kerr_inner_horizon(gm: f64, spin: f64) -> f64 {
    value(kerr::inner_horizon_m(gm, spin))
}

#[no_mangle]
pub extern "C" fn kerr_ergosphere(gm: f64, spin: f64, theta_rad: f64) -> f64 {
    value(kerr::ergosphere_radius_m(gm, spin, theta_rad))
}

#[no_mangle]
pub extern "C" fn kerr_photon_orbit(gm: f64, spin: f64, sign: f64) -> f64 {
    value(direction(sign).and_then(|d| kerr::photon_orbit_radius_m(gm, spin, d)))
}

#[no_mangle]
pub extern "C" fn kerr_isco(gm: f64, spin: f64, sign: f64) -> f64 {
    value(direction(sign).and_then(|d| kerr::isco_radius_m(gm, spin, d)))
}

#[no_mangle]
pub extern "C" fn kerr_efficiency(spin: f64, sign: f64) -> f64 {
    value(direction(sign).and_then(|d| kerr::radiative_efficiency(spin, d)))
}

#[no_mangle]
pub extern "C" fn kerr_orbital_omega(gm: f64, spin: f64, r_m: f64, sign: f64) -> f64 {
    value(direction(sign).and_then(|d| kerr::orbital_angular_velocity_rad_s(gm, spin, r_m, d)))
}

#[no_mangle]
pub extern "C" fn kerr_frame_dragging(gm: f64, spin: f64, r_m: f64, theta_rad: f64) -> f64 {
    value(kerr::frame_dragging_rad_s(gm, spin, r_m, theta_rad))
}

#[no_mangle]
pub extern "C" fn kerr_shadow(
    gm: f64,
    spin: f64,
    inclination_rad: f64,
    n: f64,
    index: f64,
    axis: f64,
) -> f64 {
    // Reject fractional or saturated indices before narrowing to wasm32.
    if n != n as usize as f64 || index != index as usize as f64 {
        return f64::NAN;
    }
    kerr::shadow_point_m(gm, spin, inclination_rad, n as usize, index as usize).map_or(
        f64::NAN,
        |point| match axis {
            0.0 => point.value.alpha_m,
            1.0 => point.value.beta_m,
            _ => f64::NAN,
        },
    )
}
