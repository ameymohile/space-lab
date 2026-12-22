//! TASK-0036 Schwarzschild. Reference values and sources are in
//! docs/models/RELATIVITY.md, "Validation".
use relativity::Classification::{Approximation, EstablishedTheory, NumericalApproximation};
use relativity::*;

// DE440 GM☉ (as astro-models and simulation-core), IAU 2015 nominal R☉.
const SUN_GM: f64 = 1.327_124_400_412_794_2e20;
const SUN_RADIUS_M: f64 = 6.957e8;
// Earth GM (Wikipedia "Standard gravitational parameter"), equatorial radius
// (NASA NSSDCA Earth fact sheet).
const EARTH_GM: f64 = 3.986_004_418e14;
const EARTH_EQUATORIAL_RADIUS_M: f64 = 6.378_137e6;
const ARCSEC_PER_RAD: f64 = 180.0 * 3600.0 / std::f64::consts::PI;

fn close(actual: f64, reference: f64, relative: f64) {
    assert!(
        (actual / reference - 1.0).abs() <= relative,
        "got {actual}, expected {reference} within {relative} relative"
    );
}

fn deflection(rs: f64, b: f64) -> Deflection {
    let ray = trace_light_ray(rs, b).unwrap();
    assert_eq!(ray.classification(), NumericalApproximation);
    match ray.value {
        Ray::Deflected(d) => d,
        Ray::Captured => panic!("captured at b = {b}"),
    }
}

/// Independent check: φ_p = ∫₀^{x_p} dx / √(1 − x² + εx³) with x = b/r,
/// substituted x = x_p(1 − t²) to remove the endpoint singularity, then
/// composite Simpson. Returns α = 2φ_p − π.
fn quadrature_deflection(eps: f64) -> f64 {
    let mut xp: f64 = 1.0;
    for _ in 0..100 {
        let f = 1.0 - xp * xp + eps * xp.powi(3);
        let df = -2.0 * xp + 3.0 * eps * xp * xp;
        xp -= f / df;
    }
    let g = |t: f64| {
        let x = xp * (1.0 - t * t);
        let rest = (xp + x) - eps * (xp * xp + xp * x + x * x);
        2.0 * xp.sqrt() / rest.sqrt()
    };
    let n = 20_000;
    let h = 1.0 / n as f64;
    let mut sum = g(0.0) + g(1.0);
    for i in 1..n {
        sum += g(i as f64 * h) * if i % 2 == 1 { 4.0 } else { 2.0 };
    }
    2.0 * (sum * h / 3.0) - std::f64::consts::PI
}

#[test]
fn characteristic_radii() {
    let rs = schwarzschild_radius_m(SUN_GM).unwrap();
    assert_eq!(rs.classification(), EstablishedTheory);
    // Wikipedia "Schwarzschild radius": Sun 2.95e3 m.
    close(rs.value, 2.95e3, 0.002);
    let rs = rs.value;
    close(photon_sphere_radius_m(rs).unwrap().value, 1.5 * rs, 1e-15);
    close(isco_radius_m(rs).unwrap().value, 3.0 * rs, 1e-15);
    close(
        critical_impact_parameter_m(rs).unwrap().value,
        2.598_076_211_353_316 * rs,
        1e-15,
    );
}

#[test]
fn sun_limb_deflection_is_1_75_arcsec() {
    let rs = schwarzschild_radius_m(SUN_GM).unwrap().value;
    let weak = weak_field_deflection_rad(rs, SUN_RADIUS_M).unwrap();
    assert_eq!(weak.classification(), Approximation);
    let d = deflection(rs, SUN_RADIUS_M);
    // Wikipedia "Tests of general relativity": 1.75″ at the solar limb.
    close(d.angle_rad * ARCSEC_PER_RAD, 1.75, 0.005);
    // Actual: 1.7512″. Agrees with 4GM/(bc²) to O(r_s/b) ≈ 4e-6.
    close(d.angle_rad, weak.value, 1e-5);
    assert!(d.error_estimate_rad < 1e-3 * d.angle_rad);
    close(d.closest_approach_m, SUN_RADIUS_M, 1e-5);
}

#[test]
fn integration_matches_an_independent_quadrature_within_its_error_estimate() {
    let rs = 1.0;
    let bc = critical_impact_parameter_m(rs).unwrap().value;
    for b in [
        1e6,
        1e3,
        100.0,
        10.0,
        4.0,
        3.0,
        2.7,
        bc * 1.001,
        bc * (1.0 + 1e-6),
    ] {
        let d = deflection(rs, b);
        let q = quadrature_deflection(rs / b);
        let err = (d.angle_rad - q).abs();
        assert!(
            err <= 2.0 * d.error_estimate_rad + 1e-12,
            "b = {b}: ode {} quad {q} err {err} est {}",
            d.angle_rad,
            d.error_estimate_rad
        );
        // The estimate is not wildly pessimistic either.
        assert!(
            d.error_estimate_rad < 1e-6 * d.angle_rad.max(1e-6),
            "b = {b}"
        );
    }
}

#[test]
fn deflection_tends_to_the_weak_field_limit_for_large_b() {
    let rs = 1.0;
    for b in [1e3, 1e4, 1e5] {
        let d = deflection(rs, b);
        let weak = weak_field_deflection_rad(rs, b).unwrap().value;
        // Next order is O((r_s/b)²) ≈ 2.9 (r_s/b)²; the ratio error falls as r_s/b.
        assert!((d.angle_rad / weak - 1.0).abs() < 2.0 * rs / b, "b = {b}");
    }
}

#[test]
fn deflection_diverges_logarithmically_at_the_critical_impact_parameter() {
    let rs = 1.0;
    let bc = critical_impact_parameter_m(rs).unwrap().value;
    let mut previous = 0.0;
    let mut angles = Vec::new();
    for k in 2..=10 {
        let b = bc * (1.0 + 10f64.powi(-k));
        let d = deflection(rs, b);
        assert!(d.angle_rad > previous);
        previous = d.angle_rad;
        angles.push(d.angle_rad);
        close(d.closest_approach_m, 1.5 * rs, 0.2);
    }
    // α ≈ −ln(b/b_c − 1) + const near b_c: each decade adds ln 10.
    let slope = (angles[8] - angles[4]) / (4.0 * std::f64::consts::LN_10);
    close(slope, 1.0, 1e-3);
    assert!(previous > 4.0 * std::f64::consts::PI); // loops twice
}

#[test]
fn rays_inside_the_critical_impact_parameter_are_captured() {
    let rs = 2.0;
    let bc = critical_impact_parameter_m(rs).unwrap().value;
    for f in [1e-3, 0.5, 0.9, 0.999, 1.0 - 1e-6] {
        assert_eq!(
            trace_light_ray(rs, f * bc).unwrap().value,
            Ray::Captured,
            "b = {f} b_c"
        );
    }
    assert!(matches!(
        trace_light_ray(rs, (1.0 + 1e-6) * bc).unwrap().value,
        Ray::Deflected(_)
    ));
}

#[test]
fn earth_surface_gravitational_redshift() {
    let rs = schwarzschild_radius_m(EARTH_GM).unwrap().value;
    let z = gravitational_redshift(rs, EARTH_EQUATORIAL_RADIUS_M).unwrap();
    assert_eq!(z.classification(), EstablishedTheory);
    // GM/(Rc²) = 6.9535e-10; the exact form adds 1.5 (GM/Rc²)² + O(z³).
    let weak = EARTH_GM / (EARTH_EQUATORIAL_RADIUS_M * C_M_S * C_M_S);
    close(z.value, weak * (1.0 + 1.5 * weak), 1e-14);
    close(z.value, 6.95e-10, 0.001);
    // Wikipedia "Gravitational time dilation": a surface clock loses about
    // 0.0219 s per year relative to a distant one.
    let rate = static_time_rate(rs, EARTH_EQUATORIAL_RADIUS_M)
        .unwrap()
        .value;
    close((1.0 - rate) * 365.25 * 86_400.0, 0.0219, 0.01);
}

#[test]
fn time_rates() {
    let rs = 1.0;
    // ISCO: √(1 − 1/2); photon-sphere limit of circular orbits refused.
    close(
        circular_orbit_time_rate(rs, 3.0).unwrap().value,
        0.5f64.sqrt(),
        1e-15,
    );
    close(
        static_time_rate(rs, 4.0).unwrap().value,
        0.75f64.sqrt(),
        1e-15,
    );
    close(
        gravitational_redshift(rs, 4.0).unwrap().value,
        1.0 / 0.75f64.sqrt() - 1.0,
        1e-14,
    );
    // A circular orbiter runs slower than a static clock at the same r.
    for r in [2.0, 3.0, 10.0, 1e4] {
        assert!(
            circular_orbit_time_rate(rs, r).unwrap().value < static_time_rate(rs, r).unwrap().value
        );
    }
}

#[test]
fn invalid_input_is_refused_without_panicking() {
    use Error::InvalidInput;
    for bad in [0.0, -1.0, f64::NAN, f64::INFINITY] {
        assert_eq!(schwarzschild_radius_m(bad), Err(InvalidInput));
        assert_eq!(photon_sphere_radius_m(bad), Err(InvalidInput));
        assert_eq!(isco_radius_m(bad), Err(InvalidInput));
        assert_eq!(critical_impact_parameter_m(bad), Err(InvalidInput));
        assert_eq!(trace_light_ray(bad, 10.0), Err(InvalidInput));
        assert_eq!(trace_light_ray(1.0, bad), Err(InvalidInput));
    }
    assert_eq!(gravitational_redshift(1.0, 1.0), Err(InvalidInput));
    assert_eq!(gravitational_redshift(1.0, 0.5), Err(InvalidInput));
    assert_eq!(static_time_rate(1.0, f64::NAN), Err(InvalidInput));
    assert_eq!(circular_orbit_time_rate(1.0, 1.5), Err(InvalidInput));
    assert_eq!(weak_field_deflection_rad(1.0, 2.0), Err(InvalidInput));
}

#[test]
fn periapsis_satisfies_the_turning_point_condition() {
    // At du/dφ = 0 the first-order orbit equation gives b² = r_p³/(r_p − r_s).
    // r_s = 1, r_p = 1.8 → b² = 5.832/0.8 = 7.29, b = 2.7 exactly.
    close(deflection(1.0, 2.7).closest_approach_m, 1.8, 1e-12);
    for b in [3.0, 10.0, 1e3] {
        let r = deflection(1.0, b).closest_approach_m;
        close(r.powi(3) / (r - 1.0), b * b, 1e-12);
    }
}

#[test]
fn closed_form_closest_approach_matches_the_turning_point_and_the_tracer() {
    let rs = 1.0;
    let bc = critical_impact_parameter_m(rs).unwrap().value;
    // b = 2.7 r_s gives r_p = 1.8 r_s exactly (see periapsis test above).
    let r = closest_approach_m(rs, 2.7).unwrap();
    assert_eq!(r.classification(), EstablishedTheory);
    close(r.value, 1.8, 1e-14);
    close(closest_approach_m(rs, bc).unwrap().value, 1.5, 1e-12);
    for k in [1e-6, 1e-3, 0.1, 1.0, 10.0, 1e3, 1e6] {
        let b = bc * (1.0 + k);
        let rp = closest_approach_m(rs, b).unwrap().value;
        // Turning-point condition b² = r³/(r − r_s).
        close(rp.powi(3) / (rp - rs), b * b, 1e-10);
        close(rp, deflection(rs, b).closest_approach_m, 1e-9);
    }
    assert_eq!(closest_approach_m(rs, 0.999 * bc), Err(Error::InvalidInput));
    assert_eq!(
        closest_approach_m(rs, f64::INFINITY),
        Err(Error::InvalidInput)
    );
    assert_eq!(closest_approach_m(-1.0, 3.0), Err(Error::InvalidInput));
}

#[test]
fn radial_tidal_acceleration_and_its_inverse() {
    // Earth surface, 2 m body: 2GM·L/R³ ≈ 3.08e-6 m/s² (arithmetic).
    let a = radial_tidal_acceleration(EARTH_GM, EARTH_EQUATORIAL_RADIUS_M, 2.0).unwrap();
    assert_eq!(a.classification(), EstablishedTheory);
    close(
        a.value,
        2.0 * EARTH_GM * 2.0 / EARTH_EQUATORIAL_RADIUS_M.powi(3),
        1e-15,
    );
    let r = spaghettification_radius_m(EARTH_GM, 2.0, a.value).unwrap();
    close(r.value, EARTH_EQUATORIAL_RADIUS_M, 1e-14);
    assert_eq!(
        radial_tidal_acceleration(EARTH_GM, 0.0, 2.0),
        Err(Error::InvalidInput)
    );
    assert_eq!(
        spaghettification_radius_m(EARTH_GM, 2.0, -1.0),
        Err(Error::InvalidInput)
    );
    assert_eq!(
        spaghettification_radius_m(f64::NAN, 2.0, 1.0),
        Err(Error::InvalidInput)
    );
}
