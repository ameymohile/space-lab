//! TASK-0059 Ellis wormhole (HYPOTHETICAL). Reference values and sources are
//! in docs/models/RELATIVITY.md, "Wormholes (hypothetical)".
use relativity::wormhole::*;
use relativity::{Classification, Error, C_M_S};
use std::f64::consts::PI;

/// K(1/2), complete elliptic integral of the first kind at modulus k = 1/2
/// (convention K(k) = ∫₀^{π/2} dθ/√(1 − k² sin²θ)), 1.68575035481259604287…
const K_HALF: f64 = 1.685_750_354_812_596;

fn ray(b0: f64, b: f64) -> Ray {
    let r = trace_ray(b0, b).unwrap();
    assert_eq!(r.classification(), Classification::Hypothetical);
    r.value
}

#[test]
fn crossing_iff_impact_parameter_below_throat() {
    for b0 in [1e-3, 1.0, 7.5e3, 1.5e11] {
        for x in [0.0, 1e-9, 0.3, 0.999_999, 1.0 - 1e-12] {
            for sign in [1.0, -1.0] {
                let b = sign * x * b0;
                assert!(crosses_throat(b0, b).unwrap().value, "b/b0 = {}", b / b0);
                assert_eq!(ray(b0, b).side, Side::OtherSide);
            }
        }
        for x in [1.0 + 1e-12, 1.000_001, 2.0, 1e6] {
            for sign in [1.0, -1.0] {
                let b = sign * x * b0;
                assert!(!crosses_throat(b0, b).unwrap().value, "b/b0 = {x}");
                assert_eq!(ray(b0, b).side, Side::ThisSide);
            }
        }
        assert!(
            !crosses_throat(b0, b0).unwrap().value,
            "|b| = b0 does not cross"
        );
    }
}

#[test]
fn turning_point() {
    // 3-4-5: b0 = 3, b = 5 turns at l = 4 exactly.
    assert_eq!(turning_point_m(3.0, 5.0).unwrap().value, 4.0);
    assert_eq!(turning_point_m(3.0, -5.0).unwrap().value, 4.0);
    assert_eq!(turning_point_m(3.0, 3.0).unwrap().value, 0.0);
    for b0 in [1.0, 2.5e4] {
        for x in [1.0 + 1e-10, 1.5, 10.0, 1e8] {
            let b = x * b0;
            let l = turning_point_m(b0, b).unwrap().value;
            // b0² + l² = b², via the areal radius.
            let r = areal_radius_m(b0, l).unwrap().value;
            assert!((r / b - 1.0).abs() < 1e-15, "r(l_t) = {r}, b = {b}");
        }
    }
    assert_eq!(turning_point_m(3.0, 2.0), Err(Error::InvalidInput));
}

#[test]
fn literal_values_at_k_one_half() {
    // b = 2 b0: α = 2K(1/2) − π. b = b0/2: sweep = 2·(1/2)·K(1/2) = K(1/2).
    let far = ray(1.0, 2.0);
    assert!((far.deflection_rad - (2.0 * K_HALF - PI)).abs() < 1e-14);
    assert!((far.sweep_rad - 2.0 * K_HALF).abs() < 1e-14);
    let through = ray(1.0, 0.5);
    assert!((through.sweep_rad - K_HALF).abs() < 1e-14);
    assert!((through.deflection_rad - (K_HALF - PI)).abs() < 1e-14);
    // Straight through the middle: no azimuth swept at all.
    let radial = ray(1.0, 0.0);
    assert_eq!(radial.sweep_rad, 0.0);
    assert_eq!(radial.deflection_rad, -PI);
}

#[test]
fn integral_matches_closed_form_within_its_estimate() {
    let mut worst_estimate: f64 = 0.0;
    let xs = [
        1e-6,
        0.1,
        0.5,
        0.9,
        0.999,
        1.0 - 1e-6,
        1.0 - 1e-10,
        1.0 + 1e-10,
        1.0 + 1e-6,
        1.001,
        1.5,
        3.0,
        10.0,
        1e3,
        1e6,
    ];
    for b0 in [1.0, 4.2e7] {
        for x in xs {
            let r = ray(b0, x * b0);
            let exact = closed_form_deflection_rad(b0, x * b0).unwrap().value;
            // The closed form's own error on this side is ~1e-15 rad absolute.
            let allowed = r.error_estimate_rad + 4e-15 * exact.abs().max(1.0);
            assert!(
                (r.deflection_rad - exact).abs() <= allowed,
                "b/b0 = {x}: integral {} vs closed form {exact}, estimate {}",
                r.deflection_rad,
                r.error_estimate_rad
            );
            assert!(
                r.error_estimate_rad < 1e-11,
                "estimate {}",
                r.error_estimate_rad
            );
            worst_estimate = worst_estimate.max(r.error_estimate_rad);
        }
    }
    println!("worst error estimate {worst_estimate:e} rad");
}

#[test]
fn deflection_decreases_to_zero_with_weak_field_limit() {
    let mut last = f64::INFINITY;
    for i in 0..60 {
        let x = 1.0 + 1e-8 * 10f64.powf(i as f64 * 0.25); // b/b0 from 1 + 1e-8 to ~3e6
        let a = ray(1.0, x).deflection_rad;
        assert!(a > 0.0 && a < last, "α({x}) = {a} not decreasing");
        last = a;
    }
    // α = (π/4)q⁻² + (9π/64)q⁻⁴ + O(q⁻⁶) (Nakajima & Asada 2012, eq. 14).
    for q in [10.0, 30.0, 100.0, 1e3, 1e4] {
        let a = ray(1.0, q).deflection_rad;
        let lead = weak_field_deflection_rad(1.0, q).unwrap().value;
        assert!((lead / (PI / (4.0 * q * q)) - 1.0).abs() < 1e-15);
        let excess = a / lead - 1.0;
        let x2 = 1.0 / (q * q);
        // The next term predicts excess = (9/16) q⁻² (1 + O(q⁻²)).
        assert!(
            (excess / (9.0 / 16.0 * x2) - 1.0).abs() < 2.0 * x2 + 1e-6,
            "q = {q}: excess {excess}"
        );
        let two = lead + 9.0 * PI / (64.0 * q.powi(4));
        // Third term 25π/256 q⁻⁶ ≈ 0.31 q⁻⁶, plus 1e-13 relative for roundoff.
        assert!(
            (a - two).abs() < 1.0 / q.powi(6) + 1e-13 * a,
            "q = {q}: {a} vs {two}"
        );
    }
}

#[test]
fn edge_of_the_throat_winds_logarithmically() {
    // Both branches diverge like −ln|1 − b/b0| as |b| → b0 (K(k) ≈ ln(4/k′)).
    for side in [1.0, -1.0] {
        let a1 = ray(1.0, 1.0 + side * 1e-6).sweep_rad;
        let a2 = ray(1.0, 1.0 + side * 1e-10).sweep_rad;
        // Δsweep = 2 × ½ ln(1e4) as k′² falls by 1e4 (k → 1 so the factor k is 1).
        assert!(
            (a2 - a1 - 1e4f64.ln()).abs() < 1e-5,
            "side {side}: {a1} -> {a2}"
        );
    }
}

#[test]
fn invalid_input_is_refused() {
    let nan = f64::NAN;
    let inf = f64::INFINITY;
    for b0 in [0.0, -1.0, nan, inf] {
        assert_eq!(trace_ray(b0, 0.5).err(), Some(Error::InvalidInput));
        assert_eq!(crosses_throat(b0, 0.5).err(), Some(Error::InvalidInput));
        assert_eq!(throat_circumference_m(b0).err(), Some(Error::InvalidInput));
        assert_eq!(
            closed_form_deflection_rad(b0, 2.0).err(),
            Some(Error::InvalidInput)
        );
    }
    for b in [nan, inf, -inf] {
        assert_eq!(trace_ray(1.0, b).err(), Some(Error::InvalidInput));
        assert_eq!(crosses_throat(1.0, b).err(), Some(Error::InvalidInput));
        assert_eq!(turning_point_m(1.0, b).err(), Some(Error::InvalidInput));
    }
    // |b| = b0 never leaves the throat: no deflection exists.
    assert_eq!(trace_ray(1.0, 1.0).err(), Some(Error::InvalidInput));
    assert_eq!(trace_ray(1.0, -1.0).err(), Some(Error::InvalidInput));
    assert_eq!(
        weak_field_deflection_rad(1.0, 0.5).err(),
        Some(Error::InvalidInput)
    );
    assert_eq!(areal_radius_m(1.0, nan).err(), Some(Error::InvalidInput));
    assert_eq!(
        embedding_height_m(1.0, inf).err(),
        Some(Error::InvalidInput)
    );
    assert_eq!(
        trip_time_static_s(1.0, C_M_S).err(),
        Some(Error::InvalidInput)
    );
    assert_eq!(
        trip_time_static_s(0.0, 1.0).err(),
        Some(Error::InvalidInput)
    );
    assert_eq!(
        trip_time_traveller_s(1.0, -1.0).err(),
        Some(Error::InvalidInput)
    );
    assert_eq!(
        radial_tidal_acceleration(1.0, 0.0, C_M_S, 2.0).err(),
        Some(Error::InvalidInput)
    );
    assert_eq!(
        lateral_tidal_acceleration(1.0, 0.0, 1.0, 0.0).err(),
        Some(Error::InvalidInput)
    );
}

#[test]
fn geometry_and_trip() {
    assert_eq!(throat_circumference_m(1.0).unwrap().value, 2.0 * PI);
    assert_eq!(areal_radius_m(3.0, -4.0).unwrap().value, 5.0);
    assert_eq!(embedding_height_m(2.0, 0.0).unwrap().value, 0.0);
    // Catenoid: r = b0 cosh(z/b0), and z is odd in l.
    for l in [-50.0, -1.0, 0.3, 7.0, 1e3] {
        let z = embedding_height_m(2.0, l).unwrap().value;
        let r = areal_radius_m(2.0, l).unwrap().value;
        assert!((2.0 * (z / 2.0).cosh() / r - 1.0).abs() < 1e-14);
        assert_eq!(embedding_height_m(2.0, -l).unwrap().value, -z);
    }
    // 2L = 2 km at 0.6c: 2000/(0.6c) on static clocks, ×1/γ = 0.8 for the traveller.
    let v = 0.6 * C_M_S;
    let t = trip_time_static_s(1e3, v).unwrap();
    assert_eq!(t.classification(), Classification::Hypothetical);
    assert!((t.value / (2e3 / v) - 1.0).abs() < 1e-15);
    let tau = trip_time_traveller_s(1e3, v).unwrap().value;
    assert!((tau / t.value - 0.8).abs() < 1e-15);
}

#[test]
fn tides() {
    // Radial: zero for every speed and position.
    for (l, v) in [(0.0, 0.0), (0.0, 0.99 * C_M_S), (-30.0, 1e5)] {
        assert_eq!(
            radial_tidal_acceleration(10.0, l, v, 2.0).unwrap().value,
            0.0
        );
    }
    // Lateral: zero at rest; γ²v²L/b0² at the throat; falls as r⁻⁴.
    assert_eq!(
        lateral_tidal_acceleration(10.0, 0.0, 0.0, 2.0)
            .unwrap()
            .value,
        0.0
    );
    let v = 0.6 * C_M_S; // γ² v² = v² / 0.64
    let throat = lateral_tidal_acceleration(1e9, 0.0, v, 2.0).unwrap().value;
    assert!((throat / (v * v / 0.64 * 2.0 / 1e18) - 1.0).abs() < 1e-14);
    let away = lateral_tidal_acceleration(1e9, 1e9, v, 2.0).unwrap().value; // r² = 2 b0²
    assert!((away / throat - 0.25).abs() < 1e-14);
    // A 2 m traveller at 1 km/s through a 1 m throat: 2e6 m/s² (about 2e5 g).
    let small = lateral_tidal_acceleration(1.0, 0.0, 1e3, 2.0)
        .unwrap()
        .value;
    assert!((small / 2e6 - 1.0).abs() < 1e-10, "{small}");
}
