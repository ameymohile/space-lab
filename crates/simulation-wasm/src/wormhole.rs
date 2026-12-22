//! Stateless `wh_*` exports for the HYPOTHETICAL Ellis wormhole (TASK-0059).
//! Like `rel.rs` they read no Lab state and work before `lab_reset`. Each
//! forwards to `relativity::wormhole`; any `Err` becomes NaN. ABI encodings:
//! booleans are 1.0 / 0.0; `side_out` is 0.0 (this side) or 1.0 (the other
//! side) and must match the ray's actual fate, otherwise NaN; a crossing ray
//! has no turning point, which `wh_turning_point` reports as +∞.
//!
//! `#[no_mangle]` is reported by the `unsafe_code` lint (see the crate docs).
//! These symbols use the unique `wh_` prefix, take and return only `f64`,
//! and contain no `unsafe` blocks.
#![allow(unsafe_code)]

use relativity::wormhole::{self as w, Ray, Side};
use relativity::{Error, Output};

fn value(result: Result<Output<f64>, Error>) -> f64 {
    result.map_or(f64::NAN, |o| o.value)
}

/// The traced ray if it ends on `side_out`; `None` for invalid input, an
/// invalid `side_out`, or a ray that ends on the other side.
fn ray(b0_m: f64, b_m: f64, side_out: f64) -> Option<Ray> {
    let want = if side_out == 0.0 {
        Side::ThisSide
    } else if side_out == 1.0 {
        Side::OtherSide
    } else {
        return None;
    };
    let r = w::trace_ray(b0_m, b_m).ok()?.value;
    (r.side == want).then_some(r)
}

#[no_mangle]
pub extern "C" fn wh_crosses(b0_m: f64, b_m: f64) -> f64 {
    w::crosses_throat(b0_m, b_m).map_or(f64::NAN, |o| if o.value { 1.0 } else { 0.0 })
}

#[no_mangle]
pub extern "C" fn wh_turning_point(b0_m: f64, b_m: f64) -> f64 {
    match w::crosses_throat(b0_m, b_m) {
        Ok(o) if o.value => f64::INFINITY,
        Ok(_) => value(w::turning_point_m(b0_m, b_m)),
        Err(_) => f64::NAN,
    }
}

#[no_mangle]
pub extern "C" fn wh_deflection(b0_m: f64, b_m: f64, side_out: f64) -> f64 {
    ray(b0_m, b_m, side_out).map_or(f64::NAN, |r| r.deflection_rad)
}

#[no_mangle]
pub extern "C" fn wh_deflection_error(b0_m: f64, b_m: f64, side_out: f64) -> f64 {
    ray(b0_m, b_m, side_out).map_or(f64::NAN, |r| r.error_estimate_rad)
}

#[no_mangle]
pub extern "C" fn wh_throat_circumference(b0_m: f64) -> f64 {
    value(w::throat_circumference_m(b0_m))
}

#[no_mangle]
pub extern "C" fn wh_radius(b0_m: f64, l_m: f64) -> f64 {
    value(w::areal_radius_m(b0_m, l_m))
}

#[no_mangle]
pub extern "C" fn wh_embedding_z(b0_m: f64, l_m: f64) -> f64 {
    value(w::embedding_height_m(b0_m, l_m))
}

#[no_mangle]
pub extern "C" fn wh_trip_time(half_length_m: f64, speed_m_s: f64) -> f64 {
    value(w::trip_time_static_s(half_length_m, speed_m_s))
}

#[no_mangle]
pub extern "C" fn wh_trip_proper_time(half_length_m: f64, speed_m_s: f64) -> f64 {
    value(w::trip_time_traveller_s(half_length_m, speed_m_s))
}

#[no_mangle]
pub extern "C" fn wh_radial_tidal(b0_m: f64, l_m: f64, speed_m_s: f64, length_m: f64) -> f64 {
    value(w::radial_tidal_acceleration(b0_m, l_m, speed_m_s, length_m))
}

#[no_mangle]
pub extern "C" fn wh_lateral_tidal(b0_m: f64, l_m: f64, speed_m_s: f64, length_m: f64) -> f64 {
    value(w::lateral_tidal_acceleration(
        b0_m, l_m, speed_m_s, length_m,
    ))
}
