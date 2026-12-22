//! Stateless scalar Kerr exports. As in rel.rs, only #[no_mangle] requires
//! the lint exception. All symbols have the kerr_ prefix.
#![allow(unsafe_code)]

use relativity::kerr::{self, Direction};
use relativity::{kerr_ray, Error, Output};
use std::cell::Cell;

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

/// Inputs of the most recent `kerr_ray` call, bit for bit, and its result.
type RayKey = [u64; 7];
type RayValue = Option<kerr_ray::KerrRay>;

thread_local! {
    // One-entry memo: a caller reading fields 0–5 of one pixel traces once.
    // The function stays pure; the memo only skips recomputation.
    static LAST_RAY: Cell<Option<(RayKey, RayValue)>> = const { Cell::new(None) };
}

fn traced(gm: f64, spin: f64, inc: f64, alpha: f64, beta: f64, d_in: f64, d_out: f64) -> RayValue {
    let key = [gm, spin, inc, alpha, beta, d_in, d_out].map(f64::to_bits);
    if let Some((k, v)) = LAST_RAY.get() {
        if k == key {
            return v;
        }
    }
    // disk_out_m = 0 means no disk; the inner edge must still be finite.
    let disk = if d_out == 0.0 && d_in.is_finite() {
        Ok(None)
    } else if d_out == 0.0 {
        Err(Error::InvalidInput)
    } else {
        Ok(Some(kerr_ray::Disk {
            inner_m: d_in,
            outer_m: d_out,
        }))
    };
    let value = disk
        .and_then(|disk| kerr_ray::trace_ray(gm, spin, inc, alpha, beta, disk))
        .ok()
        .map(|o| o.value);
    LAST_RAY.set(Some((key, value)));
    value
}

/// wasm-v1.15 (docs/contracts/kerr-image-v1.md). Field 0 outcome (0 escaped,
/// 1 captured, 2 disk), 1–2 sky θ∞, φ∞ (escaped only), 3 disk radius in m,
/// 4 disk redshift g (disk only), 5 equatorial crossings before termination.
#[allow(clippy::too_many_arguments)]
#[no_mangle]
pub extern "C" fn kerr_ray(
    gm: f64,
    spin: f64,
    inclination_rad: f64,
    alpha_m: f64,
    beta_m: f64,
    disk_in_m: f64,
    disk_out_m: f64,
    field: f64,
) -> f64 {
    if !matches!(field, 0.0 | 1.0 | 2.0 | 3.0 | 4.0 | 5.0) {
        return f64::NAN;
    }
    let Some(ray) = traced(
        gm,
        spin,
        inclination_rad,
        alpha_m,
        beta_m,
        disk_in_m,
        disk_out_m,
    ) else {
        return f64::NAN;
    };
    use kerr_ray::Fate::*;
    match (field as u8, ray.fate) {
        (0, Escaped { .. }) => 0.0,
        (0, Captured) => 1.0,
        (0, Disk { .. }) => 2.0,
        (1, Escaped { theta_rad, .. }) => theta_rad,
        (2, Escaped { phi_rad, .. }) => phi_rad,
        (3, Disk { r_m, .. }) => r_m,
        (4, Disk { g, .. }) => g,
        (5, _) => f64::from(ray.crossings),
        _ => f64::NAN,
    }
}
