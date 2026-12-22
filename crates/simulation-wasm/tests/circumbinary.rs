//! wasm-v1.16 (TASK-0110): `lab_derived` reports a circumbinary body's host
//! as the two-star pair, with osculating elements about the pair's
//! barycentre and combined mass. Fields 10 and 11 name the two stars.

use simulation_core::G;
use simulation_wasm::lab::{Lab, Preset, AU_M};
use simulation_wasm::*;
use std::f64::consts::TAU;

const SUN_LIKE: u32 = 1;
const EARTH_T: u32 = 2;
const SUPER_EARTH: u32 = 10;
/// wasm-v1.16 field 0 sentinel: the host is a pair of stars (fields 10, 11).
const PAIR: f64 = -1.0;

fn rel(a: f64, b: f64) -> f64 {
    ((a - b) / b).abs()
}

fn state(lab: &Lab, i: usize) -> ([f64; 3], [f64; 3]) {
    (
        std::array::from_fn(|k| lab.body_field(i, 2 + k as u32)),
        std::array::from_fn(|k| lab.body_field(i, 5 + k as u32)),
    )
}

/// Two ZAMS Sun-like stars on a 1 au mutual circular orbit.
fn binary() -> Lab {
    let mut lab = Lab::from_preset(Preset::Empty).unwrap();
    lab.add_star(SUN_LIKE, 0.0, 0.0, 0.0, 0.0).unwrap();
    lab.add_companion(SUN_LIKE, 0, AU_M).unwrap();
    lab
}

/// Adds a body on star 0, then moves it to `r` from the stars' barycentre,
/// 90° ahead of the star 0 → star 1 line, at `speed_factor` × the circular
/// speed about the combined mass, in the binary's sense (TASK-0103's
/// `placeCircumbinary`, done here in the test). Returns its index.
fn place_circumbinary(lab: &mut Lab, template: u32, r: f64, speed_factor: f64) -> usize {
    lab.add_body(template, 0, 0.3 * AU_M, f64::NAN).unwrap();
    let p = lab.body_count() - 1;
    let ((x0, v0), (x1, v1)) = (state(lab, 0), state(lab, 1));
    let (m0, m1, m) = (
        lab.body_field(0, 0),
        lab.body_field(1, 0),
        lab.body_field(p, 0),
    );
    let bary: [f64; 3] = std::array::from_fn(|k| (m0 * x0[k] + m1 * x1[k]) / (m0 + m1));
    let bvel: [f64; 3] = std::array::from_fn(|k| (m0 * v0[k] + m1 * v1[k]) / (m0 + m1));
    let d = [x1[0] - x0[0], x1[1] - x0[1]];
    let n = d[0].hypot(d[1]);
    // Binary sense: sign of (x1 − x0) × (v1 − v0), z component.
    let sense = ((x1[0] - x0[0]) * (v1[1] - v0[1]) - (x1[1] - x0[1]) * (v1[0] - v0[0])).signum();
    let u = [-sense * d[1] / n, sense * d[0] / n];
    let pos = [bary[0] + r * u[0], bary[1] + r * u[1], bary[2]];
    let speed = speed_factor * (G * (m0 + m1 + m) / r).sqrt();
    let t = [-sense * u[1], sense * u[0]];
    let vel = [bvel[0] + speed * t[0], bvel[1] + speed * t[1], bvel[2]];
    lab.set_state(p, pos, vel).unwrap();
    p
}

#[test]
fn a_circumbinary_planet_orbits_the_pair() {
    let mut lab = binary();
    let p = place_circumbinary(&mut lab, SUPER_EARTH, 4.0 * AU_M, 1.0);
    let mass = lab.body_field(0, 0) + lab.body_field(1, 0) + lab.body_field(p, 0);
    assert_eq!(lab.derived(p, 0), PAIR, "host is the pair");
    assert_eq!((lab.derived(p, 10), lab.derived(p, 11)), (0.0, 1.0));
    // An exact circle about the barycentre with the combined mass: the
    // placement and the elements use the same μ, so only rounding remains.
    assert!(
        rel(lab.derived(p, 1), 4.0 * AU_M) < 1e-9,
        "a {}",
        lab.derived(p, 1)
    );
    assert!(lab.derived(p, 2) < 1e-9);
    let period = TAU * ((4.0 * AU_M).powi(3) / (G * mass)).sqrt();
    assert!(rel(lab.derived(p, 3), period) < 1e-9);
    // √(4³/2) yr ≈ 2,066 d for two 1 M☉ stars, not the 6 au / 5,389 d
    // TASK-0103 saw from the single-star rule.
    assert!((lab.derived(p, 3) / 86_400.0 - 2066.0).abs() < 10.0);
    // Stars keep single-star semantics.
    assert!(lab.derived(0, 0).is_nan());
    assert_eq!(lab.derived(1, 0), 0.0);
    for f in [10, 11] {
        assert!(lab.derived(0, f).is_nan() && lab.derived(1, f).is_nan());
    }

    // Still the pair after 200 days of exact N-body; a moves only by the
    // binary's quadrupole, order (a_bin/r)² m₁m₂/M² ≈ 1.6 %.
    lab.step(24 * 200).unwrap();
    assert_eq!(lab.derived(p, 0), PAIR);
    assert!(
        rel(lab.derived(p, 1), 4.0 * AU_M) < 0.03,
        "a {}",
        lab.derived(p, 1)
    );
}

#[test]
fn an_s_type_planet_keeps_its_single_star() {
    let mut lab = binary();
    lab.add_body(EARTH_T, 0, 0.2 * AU_M, f64::NAN).unwrap();
    lab.add_body(EARTH_T, 1, 0.2 * AU_M, f64::NAN).unwrap();
    for (planet, host) in [(2, 0.0), (3, 1.0)] {
        assert_eq!(lab.derived(planet, 0), host);
        assert!(rel(lab.derived(planet, 1), 0.2 * AU_M) < 1e-9);
        assert!(lab.derived(planet, 10).is_nan() && lab.derived(planet, 11).is_nan());
    }
}

#[test]
fn an_unbound_body_has_no_pair_and_no_orbit() {
    let mut lab = binary();
    // 1.5 × circular is above escape speed (√2 ×).
    let p = place_circumbinary(&mut lab, SUPER_EARTH, 4.0 * AU_M, 1.5);
    assert_ne!(lab.derived(p, 0), PAIR);
    assert_eq!(lab.derived(p, 0), 0.0, "falls back to the v1.5 Hill host");
    for f in [1, 2, 3, 10, 11] {
        assert!(lab.derived(p, f).is_nan(), "field {f}");
    }
}

#[test]
fn a_single_star_system_never_reports_a_pair() {
    let mut lab = Lab::from_preset(Preset::Empty).unwrap();
    lab.add_star(SUN_LIKE, 0.0, 0.0, 0.0, 0.0).unwrap();
    lab.add_body(EARTH_T, 0, 4.0 * AU_M, f64::NAN).unwrap();
    assert_eq!(lab.derived(1, 0), 0.0);
    assert!(lab.derived(1, 10).is_nan());
    let solar = Lab::new().unwrap();
    for i in 0..solar.body_count() {
        assert_ne!(solar.derived(i, 0), PAIR);
        assert!(solar.derived(i, 10).is_nan() && solar.derived(i, 11).is_nan());
    }
}

#[test]
fn the_abi_passes_the_pair_through() {
    assert_eq!(lab_load_preset(2), 0);
    assert_eq!(lab_add_star(SUN_LIKE, 0.0, 0.0, 0.0, 0.0), 0);
    assert_eq!(lab_add_companion(SUN_LIKE, 0, AU_M), 0);
    assert_eq!(lab_add_body(SUPER_EARTH, 0, 0.3 * AU_M, f64::NAN), 0);
    // Same placement as place_circumbinary, through the extern layer.
    let b = |i: u32, f: u32| lab_body(i, f);
    let (m0, m1, m) = (b(0, 0), b(1, 0), b(2, 0));
    let c = |f: u32| (m0 * b(0, f) + m1 * b(1, f)) / (m0 + m1);
    let (dx, dy) = (b(1, 2) - b(0, 2), b(1, 3) - b(0, 3));
    let n = dx.hypot(dy);
    let sense = (dx * (b(1, 6) - b(0, 6)) - dy * (b(1, 5) - b(0, 5))).signum();
    let (ux, uy) = (-sense * dy / n, sense * dx / n);
    let r = 4.0 * AU_M;
    let v = (G * (m0 + m1 + m) / r).sqrt();
    assert_eq!(
        lab_set_state(
            2,
            c(2) + r * ux,
            c(3) + r * uy,
            c(4),
            c(5) - sense * v * uy,
            c(6) + sense * v * ux,
            c(7)
        ),
        0
    );
    assert_eq!(lab_derived(2, 0), PAIR);
    assert_eq!((lab_derived(2, 10), lab_derived(2, 11)), (0.0, 1.0));
    assert!(rel(lab_derived(2, 1), r) < 1e-9);
    assert!(lab_derived(2, 12).is_nan(), "no field past 11");
}
