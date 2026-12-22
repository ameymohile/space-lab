use relativity::kerr::{self, Direction::*};
use relativity::{Classification::EstablishedTheory, Error, C_M_S};
use std::f64::consts::{FRAC_PI_2, FRAC_PI_3, PI};

// One metre per mass unit, so published dimensionless radii apply directly.
const GM: f64 = C_M_S * C_M_S;
const FAST: f64 = 1.0 - f64::EPSILON / 2.0;

fn close(actual: f64, expected: f64, tolerance: f64) {
    assert!(
        (actual - expected).abs() <= tolerance,
        "{actual} vs {expected} ± {tolerance}"
    );
}

#[test]
fn schwarzschild_limit() {
    let gm = 1.327_124_400_18e20;
    let rs = relativity::schwarzschild_radius_m(gm).unwrap().value;
    let bc = relativity::critical_impact_parameter_m(rs).unwrap().value;
    for a in [0.0, 1e-14] {
        let horizon = kerr::outer_horizon_m(gm, a).unwrap();
        assert_eq!(horizon.classification(), EstablishedTheory);
        close(horizon.value, rs, 1e-14 * rs);
        close(kerr::inner_horizon_m(gm, a).unwrap().value, 0.0, 1e-27 * rs);
        for d in [Prograde, Retrograde] {
            close(
                kerr::photon_orbit_radius_m(gm, a, d).unwrap().value,
                relativity::photon_sphere_radius_m(rs).unwrap().value,
                1e-13 * rs,
            );
            close(
                kerr::isco_radius_m(gm, a, d).unwrap().value,
                relativity::isco_radius_m(rs).unwrap().value,
                1e-13 * rs,
            );
            close(
                kerr::radiative_efficiency(a, d).unwrap().value,
                1.0 - (8.0_f64 / 9.0).sqrt(),
                1e-14,
            );
        }
        let outline = kerr::shadow_outline_m(gm, a, 0.7, 101).unwrap();
        assert_eq!(outline.classification(), EstablishedTheory);
        assert_eq!(outline.value.len(), 101);
        for point in outline.value {
            close(point.alpha_m.hypot(point.beta_m), bc, 1e-13 * bc);
        }
    }
    assert_eq!(
        kerr::frame_dragging_rad_s(gm, 0.0, 2.0 * rs, 0.7)
            .unwrap()
            .value,
        0.0
    );
    close(
        kerr::inner_horizon_m(GM, 1e-10).unwrap().value,
        5e-21,
        1e-35,
    );
    // First-order splitting from BPT eq. 2.20, below sqrt(machine epsilon).
    close(
        kerr::isco_radius_m(GM, 1e-10, Prograde).unwrap().value,
        6.0 - 1e-10 * (32.0_f64 / 3.0).sqrt(),
        2e-15,
    );
}

#[test]
fn horizons_static_limit_and_zamo() {
    // BPT (1972) eqs. 2.3, 2.5–2.7. Spin 3/5 gives roots 9/5, 1/5.
    let gm = 10.0 * GM;
    close(kerr::outer_horizon_m(gm, 0.6).unwrap().value, 18.0, 1e-14);
    close(kerr::inner_horizon_m(gm, 0.6).unwrap().value, 2.0, 1e-14);
    for (theta, radius) in [
        (0.0, 18.0),
        (PI, 18.0),
        (FRAC_PI_2, 20.0),
        (FRAC_PI_3, 10.0 + 91.0_f64.sqrt()),
    ] {
        close(
            kerr::ergosphere_radius_m(gm, 0.6, theta).unwrap().value,
            radius,
            1e-14,
        );
    }
    // At r/M = 2, a = 1/2, 2ar = 2, A = (289 - sin²θ)/16.
    for (theta, denom) in [(0.0, 289.0), (FRAC_PI_2, 288.0), (FRAC_PI_3, 288.25)] {
        close(
            kerr::frame_dragging_rad_s(gm, 0.5, 20.0, theta)
                .unwrap()
                .value
                * 10.0
                / C_M_S,
            32.0 / denom,
            1e-15,
        );
    }
}

#[test]
fn equatorial_orbits_and_binding_energy() {
    // BPT eq. 2.18 and independent roots of eq. 2.20 (Newton from 6),
    // then the circular energy in eq. 2.12. Rates at r/M = 4 from 2.16.
    for (d, photon, isco, efficiency, rate) in [
        (
            Prograde,
            2.3472963553338606,
            4.233002529530825,
            0.0821179933392242,
            1.0 / 8.5,
        ),
        (
            Retrograde,
            3.5320888862379562,
            7.554584714512358,
            0.04514222695272374,
            -1.0 / 7.5,
        ),
    ] {
        let r = kerr::photon_orbit_radius_m(GM, 0.5, d).unwrap().value;
        close(r, photon, 1e-14);
        close(kerr::isco_radius_m(GM, 0.5, d).unwrap().value, isco, 1e-14);
        close(
            kerr::radiative_efficiency(0.5, d).unwrap().value,
            efficiency,
            1e-14,
        );
        close(
            kerr::orbital_angular_velocity_rad_s(10.0 * GM, 0.5, 40.0, d)
                .unwrap()
                .value
                * 10.0
                / C_M_S,
            rate,
            1e-15,
        );
        assert!(kerr::orbital_angular_velocity_rad_s(GM, 0.5, r, d).is_ok());
        assert_eq!(
            kerr::orbital_angular_velocity_rad_s(GM, 0.5, r - 1e-8, d),
            Err(Error::InvalidInput)
        );
    }
}

#[test]
fn near_extremal_limits() {
    // BPT eqs. 2.18, 2.21–2.22, with the largest f64 below unity.
    let pro = kerr::isco_radius_m(GM, FAST, Prograde).unwrap().value;
    close(pro, 1.0, 8e-6);
    close(pro - 1.0, (4.0 * (1.0 - FAST)).cbrt(), 1e-10);
    close(
        kerr::isco_radius_m(GM, FAST, Retrograde).unwrap().value,
        9.0,
        1e-14,
    );
    close(
        kerr::photon_orbit_radius_m(GM, FAST, Prograde)
            .unwrap()
            .value,
        1.0,
        2e-8,
    );
    close(
        kerr::photon_orbit_radius_m(GM, FAST, Retrograde)
            .unwrap()
            .value,
        4.0,
        1e-14,
    );
    // Perlick & Tsupko (2022), Table II and eq. 63.
    let edge = kerr::shadow_outline_m(GM, FAST, FRAC_PI_2, 512)
        .unwrap()
        .value;
    close(edge[0].alpha_m, 7.0, 1e-13);
    close(edge[256].alpha_m, -2.0, 3e-8);
    for point in edge {
        let x = point.alpha_m;
        if x > -2.0 {
            close(
                point.beta_m.powi(2),
                2.0 * x + 11.0 + 8.0 * (2.0 + x).sqrt() - x * x,
                1e-8,
            );
        } else {
            close(x, -2.0, 3e-8);
            assert!(point.beta_m.abs() < 3.0_f64.sqrt());
        }
    }
    // Polar orbit λ = 0 gives r = 1 + √2 in the extremal limit (eq. 60).
    for i in [0.0, 1e-14, PI] {
        for point in kerr::shadow_outline_m(GM, FAST, i, 33).unwrap().value {
            close(
                point.alpha_m.hypot(point.beta_m),
                2.0 + 8.0_f64.sqrt(),
                1e-13,
            );
        }
    }
}

#[test]
fn shadow_matches_bardeen_at_inclination() {
    // Invert λ(r) independently on the entire photon interval and compare
    // β² using η(r) directly (Perlick & Tsupko 2022, eqs. 57–58).
    for a in [0.5, 0.9, 0.998] {
        for i in [0.1, FRAC_PI_3, FRAC_PI_2, 2.7] {
            let points = kerr::shadow_outline_m(GM, a, i, 128).unwrap().value;
            for (j, point) in points.iter().enumerate() {
                let mirror = points[(128 - j) % 128];
                close(point.alpha_m, mirror.alpha_m, 2e-14);
                close(point.beta_m, -mirror.beta_m, 2e-14);
                if j > 0 && j <= 64 {
                    assert!(point.alpha_m < points[j - 1].alpha_m && point.beta_m > 0.0);
                }
                let lambda = -point.alpha_m * i.sin();
                let mut lo = kerr::photon_orbit_radius_m(GM, a, Prograde).unwrap().value;
                let mut hi = kerr::photon_orbit_radius_m(GM, a, Retrograde)
                    .unwrap()
                    .value;
                for _ in 0..55 {
                    let r = (lo + hi) / 2.0;
                    let l = (-r * r * (r - 3.0) - a * a * (r + 1.0)) / (a * (r - 1.0));
                    if l > lambda {
                        lo = r;
                    } else {
                        hi = r;
                    }
                }
                let r = hi;
                let eta =
                    r.powi(3) * (4.0 * a * a - r * (r - 3.0).powi(2)) / (a * (r - 1.0)).powi(2);
                close(
                    point.beta_m.powi(2),
                    eta + (a * i.cos()).powi(2) - (lambda / i.tan()).powi(2),
                    1e-11,
                );
            }
        }
    }
}

#[test]
fn refuses_invalid_or_unrepresentable_inputs() {
    use Error::{InvalidInput, NumericalFailure};
    for a in [-1e-9, 1.0, 1.1, f64::INFINITY, f64::NAN] {
        assert_eq!(kerr::outer_horizon_m(GM, a), Err(InvalidInput));
        assert_eq!(kerr::inner_horizon_m(GM, a), Err(InvalidInput));
        assert_eq!(kerr::ergosphere_radius_m(GM, a, 0.0), Err(InvalidInput));
        assert_eq!(kerr::isco_radius_m(GM, a, Prograde), Err(InvalidInput));
        assert_eq!(
            kerr::photon_orbit_radius_m(GM, a, Retrograde),
            Err(InvalidInput)
        );
        assert_eq!(kerr::radiative_efficiency(a, Prograde), Err(InvalidInput));
        assert_eq!(kerr::shadow_outline_m(GM, a, 0.0, 4), Err(InvalidInput));
    }
    for bad in [-1.0, f64::INFINITY, f64::NAN, PI + 0.01] {
        assert_eq!(kerr::ergosphere_radius_m(GM, 0.5, bad), Err(InvalidInput));
        assert_eq!(
            kerr::frame_dragging_rad_s(GM, 0.5, 3.0, bad),
            Err(InvalidInput)
        );
        assert_eq!(kerr::shadow_outline_m(GM, 0.5, bad, 3), Err(InvalidInput));
    }
    for bad in [0.0, -1.0, f64::INFINITY, f64::NAN] {
        assert_eq!(kerr::outer_horizon_m(bad, 0.5), Err(InvalidInput));
        assert_eq!(
            kerr::frame_dragging_rad_s(GM, 0.5, bad, 0.0),
            Err(InvalidInput)
        );
        assert_eq!(
            kerr::orbital_angular_velocity_rad_s(GM, 0.5, bad, Prograde),
            Err(InvalidInput)
        );
    }
    assert_eq!(
        kerr::frame_dragging_rad_s(GM, 0.0, 2.0, 0.0),
        Err(InvalidInput)
    );
    assert_eq!(kerr::shadow_point_m(GM, 0.5, 0.0, 3, 3), Err(InvalidInput));
    for n in [0, 2, kerr::MAX_SHADOW_POINTS + 1, usize::MAX] {
        assert_eq!(kerr::shadow_outline_m(GM, 0.5, 0.0, n), Err(InvalidInput));
    }
    assert_eq!(
        kerr::outer_horizon_m(f64::MIN_POSITIVE, 0.5),
        Err(NumericalFailure)
    );
    assert_eq!(kerr::inner_horizon_m(GM, 1e-200), Err(NumericalFailure));
}
