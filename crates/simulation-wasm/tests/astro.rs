//! wasm-v1.11 stateless stellar exports (TASK-0048), called through the
//! `extern "C"` functions exactly as lab.wasm exposes them. Reference values
//! are those recorded by TASK-0034 (docs/contracts/wasm-v1.md, "Real values")
//! and the astro-models functions themselves; these tests check the
//! forwarding and the ABI encodings, not the physics again.
use astro_models::{main_sequence_star, SOLAR_LUMINOSITY_W, SOLAR_MASS_KG, SOLAR_RADIUS_M};
use simulation_wasm::*;

const GYR_S: f64 = 1e9 * 365.25 * 86_400.0;
const Z: f64 = 0.02;

fn close(actual: f64, reference: f64, relative: f64) {
    assert!(
        (actual / reference - 1.0).abs() <= relative,
        "got {actual}, expected {reference} within {relative} relative"
    );
}

#[test]
fn exports_work_before_lab_reset_and_do_not_create_a_lab() {
    assert_eq!(lab_body_count(), 0);
    assert!(astro_ms(SOLAR_MASS_KG, Z, 0.0, 0).is_finite());
    assert_eq!(astro_end_state(SOLAR_MASS_KG), 1);
    assert_eq!(astro_end_range(0), 7.0);
    assert_eq!(lab_body_count(), 0);
    assert!(lab_elapsed_s().is_nan());
}

#[test]
fn sun_like_star_at_4_57_gyr_matches_task_0034() {
    let age = 4.57 * GYR_S;
    close(
        astro_ms(SOLAR_MASS_KG, Z, age, 0) / SOLAR_LUMINOSITY_W,
        0.955962,
        1e-6,
    );
    close(
        astro_ms(SOLAR_MASS_KG, Z, age, 1) / SOLAR_RADIUS_M,
        0.984707,
        1e-6,
    );
    close(astro_ms(SOLAR_MASS_KG, Z, age, 2), 5751.5, 1e-5);
    close(astro_ms(SOLAR_MASS_KG, Z, age, 4) / GYR_S, 11.0031, 1e-5);
    let s = main_sequence_star(SOLAR_MASS_KG, Z, age).unwrap();
    // Bit-identical to the crate.
    assert_eq!(astro_ms(SOLAR_MASS_KG, Z, age, 0), s.luminosity_w.value);
    assert_eq!(astro_ms(SOLAR_MASS_KG, Z, age, 1), s.radius_m.value);
    assert_eq!(
        astro_ms(SOLAR_MASS_KG, Z, age, 2),
        s.effective_temperature_k.value
    );
    assert_eq!(astro_ms(SOLAR_MASS_KG, Z, age, 3), s.fractional_age.value);
    assert_eq!(
        astro_ms(SOLAR_MASS_KG, Z, age, 4),
        s.main_sequence_lifetime_s.value
    );
    close(astro_ms(SOLAR_MASS_KG, Z, age, 3), 0.415, 2e-3);
}

#[test]
fn classification_field() {
    // L and R are EmpiricalFit for 0.5–50 M☉, Approximation outside. 50 M☉
    // itself round-trips through kg to 50.00000000000001 and is outside.
    for (m, code) in [(0.2, 1.0), (0.5, 0.0), (1.0, 0.0), (49.9, 0.0), (60.0, 1.0)] {
        assert_eq!(astro_ms(m * SOLAR_MASS_KG, Z, 0.0, 5), code, "{m} M☉");
    }
}

#[test]
fn past_the_main_sequence_only_t_ms_is_returned() {
    let t_ms = astro_ms(2.0 * SOLAR_MASS_KG, Z, 0.0, 4);
    close(t_ms / GYR_S, 1.1642, 1e-4);
    // t_MS itself is accepted (τ = 1).
    assert_eq!(astro_ms(2.0 * SOLAR_MASS_KG, Z, t_ms, 3), 1.0);
    let late = 4.57 * GYR_S;
    for field in [0, 1, 2, 3, 5] {
        assert!(astro_ms(2.0 * SOLAR_MASS_KG, Z, late, field).is_nan());
    }
    assert_eq!(astro_ms(2.0 * SOLAR_MASS_KG, Z, late, 4), t_ms);
}

#[test]
fn invalid_input_is_nan() {
    let m = SOLAR_MASS_KG;
    for (mass, z, age, field) in [
        (0.099 * m, Z, 0.0, 0),
        (100.1 * m, Z, 0.0, 4),
        (f64::NAN, Z, 0.0, 4),
        (m, 0.04, 0.0, 4),
        (m, Z, -1.0, 4),
        (m, Z, f64::INFINITY, 4),
        (m, Z, f64::NAN, 0),
        (m, Z, 0.0, 6),
    ] {
        assert!(
            astro_ms(mass, z, age, field).is_nan(),
            "{mass} {z} {age} {field}"
        );
    }
}

#[test]
fn end_state_codes_and_domain() {
    let code = |msun: f64| astro_end_state(msun * SOLAR_MASS_KG);
    assert_eq!(code(1.0), 1);
    assert_eq!(code(8.0), 2);
    assert_eq!(code(12.0), 3);
    assert_eq!(code(30.0), 4);
    assert_eq!(code(0.1), 1);
    assert_eq!(code(100.0), 4);
    assert_eq!(code(0.09), 0);
    assert_eq!(code(101.0), 0);
    assert_eq!(astro_end_state(f64::NAN), 0);
    assert_eq!(astro_end_state(-1.0), 0);
}

#[test]
fn range_edges_and_their_codes() {
    let edges: Vec<f64> = (0..4u32).map(|e| astro_end_range(e)).collect();
    assert_eq!(edges, [7.0, 10.0, 15.0, 25.0]);
    assert!(astro_end_range(4).is_nan());
    let code = |msun: f64| astro_end_state(msun * SOLAR_MASS_KG);
    // 7 and 10 belong to the WD/NS range; 15 starts NS-or-BH.
    assert_eq!(code(6.999), 1);
    assert_eq!(code(edges[0]), 2);
    assert_eq!(code(edges[1]), 2);
    assert_eq!(code(10.001), 3);
    assert_eq!(code(14.999), 3);
    assert_eq!(code(edges[2]), 4);
    assert_eq!(code(edges[3]), 4);
}
