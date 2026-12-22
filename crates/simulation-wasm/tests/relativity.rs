//! wasm-v1.8 relativity exports (TASK-0041), called through the `extern "C"`
//! functions exactly as lab.wasm exposes them. Reference values come from
//! crates/relativity (see docs/models/RELATIVITY.md, "Validation" and
//! "Adapter (wasm-v1.8)"); these tests check the forwarding and the ABI
//! encodings (NaN, +∞, 0), not the physics again.
use simulation_wasm::*;

const SUN_GM: f64 = 1.327_124_400_412_794_2e20;
const EARTH_GM: f64 = 3.986_004_418e14;

fn close(actual: f64, reference: f64, relative: f64) {
    assert!(
        (actual / reference - 1.0).abs() <= relative,
        "got {actual}, expected {reference} within {relative} relative"
    );
}

#[test]
fn exports_work_before_lab_reset_and_do_not_create_a_lab() {
    assert_eq!(lab_body_count(), 0);
    close(rel_lorentz(0.6), 1.25, 1e-15);
    close(rel_schwarzschild_radius(SUN_GM), 2953.25, 1e-5);
    assert_eq!(lab_body_count(), 0);
    assert!(lab_elapsed_s().is_nan());
}

#[test]
fn special_relativity_exports() {
    close(rel_lorentz(0.8), 5.0 / 3.0, 1e-15);
    close(rel_lorentz(-12.0 / 13.0), 13.0 / 5.0, 1e-15);
    // Approach, recession and transverse Doppler.
    close(rel_doppler(0.6, 1.0), 2.0, 1e-15);
    close(rel_doppler(0.6, -1.0), 0.5, 1e-15);
    close(rel_doppler(0.6, 0.0), 0.8, 1e-15);
    // Aberration: 90° in the rest frame maps to cos θ′ = β.
    close(rel_aberration_cos(0.6, 0.0), 0.6, 1e-15);
    assert_eq!(rel_aberration_cos(0.6, 1.0), 1.0);
    assert_eq!(rel_aberration_cos(0.6, -1.0), -1.0);
    // Same values as the crate.
    for (b, c) in [(0.1, 0.3), (0.999, -0.7), (-0.5, 0.25)] {
        assert_eq!(
            rel_doppler(b, c),
            relativity::doppler_factor(b, c).unwrap().value
        );
        assert_eq!(
            rel_aberration_cos(b, c),
            relativity::aberration_cos(b, c).unwrap().value
        );
    }
    for bad in [1.0, -1.0, 1.5, f64::NAN, f64::INFINITY] {
        assert!(rel_lorentz(bad).is_nan(), "lorentz({bad})");
        assert!(rel_doppler(bad, 0.0).is_nan(), "doppler({bad})");
        assert!(rel_aberration_cos(bad, 0.0).is_nan(), "aberration({bad})");
    }
    assert!(rel_doppler(0.5, 1.01).is_nan());
    assert!(rel_aberration_cos(0.5, f64::NAN).is_nan());
}

#[test]
fn landmarks() {
    let rs = 2.0;
    assert_eq!(rel_photon_sphere(rs), 3.0);
    assert_eq!(rel_isco(rs), 6.0);
    close(rel_critical_b(rs), 3.0 * 3f64.sqrt(), 1e-15);
    for bad in [0.0, -1.0, f64::NAN, f64::INFINITY] {
        assert!(rel_photon_sphere(bad).is_nan());
        assert!(rel_isco(bad).is_nan());
        assert!(rel_critical_b(bad).is_nan());
        assert!(rel_schwarzschild_radius(bad).is_nan());
    }
}

#[test]
fn deflection_error_and_closest_approach() {
    let rs = 1.0;
    let bc = rel_critical_b(rs);
    // Weak field: α → 2 r_s / b.
    let b = 1e5;
    close(rel_deflection(rs, b), 2.0 / b, 2.0 / b);
    assert!(rel_deflection_error(rs, b) > 0.0);
    assert!(rel_deflection_error(rs, b) < 1e-10);
    close(rel_closest_approach(rs, b), b, 1e-5);
    // b = 2.7 r_s turns at r = 1.8 r_s.
    close(rel_closest_approach(rs, 2.7), 1.8, 1e-14);
    // Matches the tracer's own periapsis.
    match relativity::trace_light_ray(rs, 2.7).unwrap().value {
        relativity::Ray::Deflected(d) => {
            assert_eq!(rel_deflection(rs, 2.7), d.angle_rad);
            assert_eq!(rel_deflection_error(rs, 2.7), d.error_estimate_rad);
            close(rel_closest_approach(rs, 2.7), d.closest_approach_m, 1e-10);
        }
        relativity::Ray::Captured => panic!("2.7 r_s is outside b_c"),
    }
    // Near b_c the deflection is large but finite (13.42 rad at 1e-6).
    let near = rel_deflection(rs, bc * (1.0 + 1e-6));
    assert!((13.0..14.0).contains(&near), "{near}");
    // Captured: +∞, 0 error, +∞ closest approach.
    assert_eq!(rel_deflection(rs, 0.99 * bc), f64::INFINITY);
    assert_eq!(rel_deflection_error(rs, 0.99 * bc), 0.0);
    assert_eq!(rel_closest_approach(rs, 0.99 * bc), f64::INFINITY);
    assert_eq!(rel_closest_approach(rs, 1e-9), f64::INFINITY);
    // At exactly b_c the ray asymptotes to the photon sphere.
    close(rel_closest_approach(rs, bc), 1.5, 1e-12);
    for (a, b) in [
        (0.0, 3.0),
        (-1.0, 3.0),
        (1.0, 0.0),
        (1.0, -3.0),
        (1.0, f64::NAN),
        (f64::NAN, 3.0),
    ] {
        assert!(rel_deflection(a, b).is_nan(), "deflection({a}, {b})");
        assert!(rel_deflection_error(a, b).is_nan());
        assert!(rel_closest_approach(a, b).is_nan(), "closest({a}, {b})");
    }
    assert!(rel_closest_approach(1.0, f64::INFINITY).is_nan());
}

#[test]
fn clock_rates_and_redshift() {
    let rs = 1.0;
    close(rel_static_rate(rs, 4.0), 0.75f64.sqrt(), 1e-15);
    close(rel_orbit_rate(rs, 3.0), 0.5f64.sqrt(), 1e-15);
    close(rel_redshift(rs, 4.0), 1.0 / 0.75f64.sqrt() - 1.0, 1e-14);
    // Orbit rate is NaN at or inside the photon sphere; static NaN inside r_s.
    assert!(rel_orbit_rate(rs, 1.5).is_nan());
    assert!(rel_orbit_rate(rs, 1.2).is_nan());
    assert!(rel_static_rate(rs, 1.2) > 0.0);
    assert!(rel_static_rate(rs, 1.0).is_nan());
    assert!(rel_redshift(rs, 0.5).is_nan());
    assert!(rel_static_rate(-1.0, 4.0).is_nan());
}

#[test]
fn tidal_acceleration_and_spaghettification_radius() {
    let r = 6.378_137e6;
    let a = rel_radial_tidal(EARTH_GM, r, 2.0);
    close(a, 4.0 * EARTH_GM / r.powi(3), 1e-15);
    close(rel_spaghettification_radius(EARTH_GM, 2.0, a), r, 1e-14);
    // 10 M☉ black hole, 2 m body, 1000 m/s² limit: r = (2GM·L/a)^(1/3).
    let gm = 10.0 * SUN_GM;
    let rr = rel_spaghettification_radius(gm, 2.0, 1000.0);
    close(rr, (4.0 * gm / 1000.0).cbrt(), 1e-15);
    close(rel_radial_tidal(gm, rr, 2.0), 1000.0, 1e-14);
    assert!(rel_radial_tidal(EARTH_GM, 0.0, 2.0).is_nan());
    assert!(rel_radial_tidal(EARTH_GM, r, -2.0).is_nan());
    assert!(rel_spaghettification_radius(0.0, 2.0, 1.0).is_nan());
    assert!(rel_spaghettification_radius(EARTH_GM, 2.0, f64::NAN).is_nan());
}
