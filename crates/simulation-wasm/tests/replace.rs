//! wasm-v1.9 `lab_replace_star` (TASK-0043): the brief's "replace the Sun with
//! a black hole of the same mass; the orbits are unchanged" experiment.

use astro_models::{zero_age_star, SOLAR_LUMINOSITY_W, SOLAR_MASS_KG};
use simulation_core::G;
use simulation_wasm::lab::{Lab, Preset, Status, AU_M};
use simulation_wasm::*;

const SUN_LIKE: u32 = 1;
const B_TYPE: u32 = 3;
const PRESENT_SUN: u32 = 4;
const BLACK_HOLE: u32 = 5;
const EARTH_T: u32 = 2;
const MOON_T: u32 = 8;
const SUN: usize = 0;
const EARTH: usize = 3;
const C: f64 = 299_792_458.0;
/// One Julian year of 3600 s steps.
const YEAR_STEPS: u32 = 8766;

/// Every observable a failed edit could disturb, as bits.
fn snapshot(lab: &Lab) -> Vec<u64> {
    let mut out = vec![lab.body_count() as u64, lab.elapsed_s().to_bits()];
    for i in 0..lab.body_count() {
        out.extend((0..15).map(|f| lab.body_field(i, f).to_bits()));
        out.extend((0..10).map(|f| lab.derived(i, f).to_bits()));
        out.push(lab.name(i).map_or(0, |n| n.len() as u64));
    }
    out
}

fn assert_rejected(lab: &mut Lab, f: impl FnOnce(&mut Lab) -> Result<(), Status>) {
    let before = snapshot(lab);
    let names: Vec<_> = (0..lab.body_count()).map(|i| lab.name(i)).collect();
    assert_eq!(f(lab), Err(Status::Invalid));
    assert_eq!(snapshot(lab), before, "failed edit must not change the lab");
    let after: Vec<_> = (0..lab.body_count()).map(|i| lab.name(i)).collect();
    assert_eq!(after, names);
}

/// Mass, position and velocity (fields 0, 2–7) as bits.
fn state_bits(lab: &Lab, i: usize) -> Vec<u64> {
    [0, 2, 3, 4, 5, 6, 7]
        .iter()
        .map(|&f| lab.body_field(i, f).to_bits())
        .collect()
}

fn run_year(lab: &mut Lab) {
    let mut left = YEAR_STEPS;
    while left > 0 {
        lab.step(left).unwrap();
        assert_eq!(lab.merge_count(), 0, "nothing collides");
        assert!(lab.steps_taken() > 0);
        left -= lab.steps_taken();
    }
}

#[test]
fn the_sun_becomes_a_black_hole_of_the_same_mass() {
    let plain = Lab::new().unwrap();
    let mut lab = Lab::new().unwrap();
    lab.step(100).unwrap();
    assert_eq!(lab.replace_star(SUN, BLACK_HOLE), Ok(()));

    // Rebuilt from t = 0 with every mass and initial state bit for bit.
    assert_eq!(lab.elapsed_s(), 0.0);
    for i in 0..lab.body_count() {
        assert_eq!(state_bits(&lab, i), state_bits(&plain, i), "body {i}");
    }
    let mass = lab.body_field(SUN, 0);
    assert_eq!(mass, SOLAR_MASS_KG);
    let rs = lab.body_field(SUN, 1);
    assert_eq!(rs, 2.0 * G * mass / (C * C));
    assert!((rs - 2953.25).abs() < 0.01, "r_s = {rs} m");
    eprintln!("r_s(1 M☉) = {rs} m");

    assert_eq!(lab.name(SUN), Some("Sun (black hole)"));
    assert_eq!(lab.body_field(SUN, 10), 4.0, "body kind: black hole");
    assert_eq!(lab.body_field(SUN, 11), f64::from(BLACK_HOLE));
    assert_eq!(lab.body_field(SUN, 12), 1.0, "now a builder body");
    assert!(lab.body_field(SUN, 13).is_nan(), "a black hole has no age");
    assert_eq!(lab.body_field(SUN, 9), 10.0 * SOLAR_MASS_KG, "kind default");
    // Dark: no L, T_eff or provenance; no habitable zone.
    for f in [6, 7, 8] {
        assert!(lab.derived(SUN, f).is_nan(), "derived {f}");
    }
    assert!(lab.hz_edge(SUN, 0).is_nan() && lab.hz_edge(SUN, 1).is_nan());
    assert_eq!(lab.end_state(SUN), 0);
    // No luminous star left: Earth's T_eq and HZ status are NaN.
    assert!(plain.derived(EARTH, 4).is_finite());
    assert!(lab.derived(EARTH, 4).is_nan());
    assert!(lab.derived(EARTH, 5).is_nan());
}

#[test]
fn the_orbits_are_unchanged_after_a_year() {
    let mut plain = Lab::new().unwrap();
    let mut lab = Lab::new().unwrap();
    lab.replace_star(SUN, BLACK_HOLE).unwrap();
    run_year(&mut plain);
    run_year(&mut lab);
    assert_eq!(lab.elapsed_s(), plain.elapsed_s());
    let mut worst = 0.0_f64;
    for i in 0..lab.body_count() {
        let d: f64 = (2..=4)
            .map(|f| (lab.body_field(i, f) - plain.body_field(i, f)).powi(2))
            .sum::<f64>()
            .sqrt();
        worst = worst.max(d);
    }
    let earth_a = (lab.derived(EARTH, 1), plain.derived(EARTH, 1));
    eprintln!(
        "after 1 yr: max position difference {worst} m, Earth a {} vs {} m, drift {:e}",
        earth_a.0,
        earth_a.1,
        lab.energy_drift()
    );
    // Integrator tolerance: far below the per-year energy drift scale.
    assert!(worst <= 1e-6 * AU_M, "max position difference {worst} m");
    assert!((earth_a.0 - earth_a.1).abs() <= 1e-9 * AU_M);
    assert_eq!(lab.derived(EARTH, 0), SUN as f64, "Earth still orbits it");
}

#[test]
fn other_kinds_follow_their_own_rules_at_the_same_mass() {
    let mut lab = Lab::new().unwrap();
    let before = state_bits(&lab, SUN);
    // Sun-like ZAMS at 1 M☉: Tout et al. values, age 0.
    lab.replace_star(SUN, SUN_LIKE).unwrap();
    let zams = zero_age_star(SOLAR_MASS_KG, 0.02).unwrap();
    assert_eq!(state_bits(&lab, SUN), before);
    assert_eq!(lab.name(SUN), Some("Sun"));
    assert_eq!(lab.body_field(SUN, 1), zams.radius_m.value);
    assert_eq!(lab.derived(SUN, 6), zams.luminosity_w.value);
    assert_eq!(lab.derived(SUN, 7), zams.effective_temperature_k.value);
    assert_eq!(lab.derived(SUN, 8), 1.0);
    assert_eq!(lab.body_field(SUN, 13), 0.0);
    // A B-type star's limits include 1 M☉; the radius comes from its relation.
    lab.replace_star(SUN, B_TYPE).unwrap();
    assert_eq!(lab.body_field(SUN, 11), f64::from(B_TYPE));
    assert_eq!(lab.body_field(SUN, 1), zams.radius_m.value);
    // Back to the present-day Sun: observed values at the observed mass.
    lab.replace_star(SUN, PRESENT_SUN).unwrap();
    assert_eq!(lab.body_field(SUN, 1), 6.957e8);
    assert_eq!(lab.derived(SUN, 6), SOLAR_LUMINOSITY_W);
    assert_eq!(lab.derived(SUN, 8), 0.0);
    assert!(lab.body_field(SUN, 13).is_nan());
    assert_eq!(state_bits(&lab, SUN), before);
}

#[test]
fn an_aged_star_resets_its_age() {
    let mut lab = Lab::from_preset(Preset::Empty).unwrap();
    lab.add_star(SUN_LIKE, 0.0, 0.0, 0.0, 0.0).unwrap();
    lab.add_body(EARTH_T, 0, AU_M, f64::NAN).unwrap();
    lab.set_star_age(0, 1e17).unwrap();
    lab.replace_star(0, SUN_LIKE).unwrap();
    assert_eq!(lab.body_field(0, 13), 0.0);
    assert_eq!(lab.derived(0, 8), 1.0);
}

#[test]
fn refusals_leave_the_lab_unchanged() {
    let mut lab = Lab::new().unwrap();
    assert_rejected(&mut lab, |l| l.replace_star(EARTH, BLACK_HOLE));
    assert_rejected(&mut lab, |l| l.replace_star(1, SUN_LIKE));
    assert_rejected(&mut lab, |l| l.replace_star(99, BLACK_HOLE));
    assert_rejected(&mut lab, |l| l.replace_star(SUN, 6));
    // Below the black-hole limit (1 M☉).
    lab.set_mass(SUN, 0.5 * SOLAR_MASS_KG).unwrap();
    assert_rejected(&mut lab, |l| l.replace_star(SUN, BLACK_HOLE));
    // Above the present-day Sun's limit (10 × its mass).
    let mut big = Lab::from_preset(Preset::Empty).unwrap();
    big.add_star(BLACK_HOLE, 0.0, 0.0, 0.0, 0.0).unwrap();
    big.set_mass(0, 50.0 * SOLAR_MASS_KG).unwrap();
    assert_rejected(&mut big, |l| l.replace_star(0, PRESENT_SUN));
    // The black-hole lower limit is exactly 1 M☉.
    assert_eq!(lab_star_kind_limit(BLACK_HOLE, 0), SOLAR_MASS_KG);
}

#[test]
fn horizons_keeps_its_epoch() {
    let plain = Lab::from_preset(Preset::Horizons).unwrap();
    let mut lab = Lab::from_preset(Preset::Horizons).unwrap();
    assert_eq!(lab.replace_star(SUN, BLACK_HOLE), Ok(()));
    assert_eq!(lab.preset(), Preset::Horizons);
    assert_eq!(
        lab.preset().epoch_jd_tdb().to_bits(),
        plain.preset().epoch_jd_tdb().to_bits()
    );
    for i in 0..lab.body_count() {
        assert_eq!(state_bits(&lab, i), state_bits(&plain, i), "body {i}");
    }
    assert_eq!(lab.name(SUN), Some("Sun (black hole)"));
    assert!(lab.derived(EARTH, 4).is_nan());
    // Observed vectors stay fixed: set_state is still refused under Horizons.
    assert_eq!(lab.set_state(SUN, [0.0; 3], [0.0; 3]), Err(Status::Invalid));
}

#[test]
fn the_name_rule() {
    let mut lab = Lab::new().unwrap();
    lab.replace_star(SUN, BLACK_HOLE).unwrap();
    // Replacing a black hole with a black hole does not stack the suffix.
    lab.replace_star(SUN, BLACK_HOLE).unwrap();
    assert_eq!(lab.name(SUN), Some("Sun (black hole)"));
    // Any other kind keeps the current name.
    lab.replace_star(SUN, PRESENT_SUN).unwrap();
    assert_eq!(lab.name(SUN), Some("Sun (black hole)"));

    // Builder: bodies placed around the star follow the rename.
    let mut b = Lab::from_preset(Preset::Empty).unwrap();
    b.add_star(SUN_LIKE, 0.0, 0.0, 0.0, 0.0).unwrap();
    b.add_body(EARTH_T, 0, AU_M, f64::NAN).unwrap();
    b.replace_star(0, BLACK_HOLE).unwrap();
    assert_eq!(b.name(0), Some("Star 1 (black hole)"));
    assert_eq!(b.name(1), Some("Earth 1"));
    b.add_body(MOON_T, 1, 4e8, f64::NAN).unwrap();
    let field8 = b.body_field(2, 8);
    assert!(
        (field8 - AU_M).abs() < 5e8,
        "the moon's field 8 is its distance from the renamed star, got {field8}"
    );
    // A second "Star 1" turned into a black hole would duplicate the name.
    b.add_star(SUN_LIKE, 1e13, 0.0, 0.0, 0.0).unwrap();
    assert_eq!(b.name(3), Some("Star 1"));
    assert_rejected(&mut b, |l| l.replace_star(3, BLACK_HOLE));
}

#[test]
fn abi_export() {
    assert_eq!(lab_replace_star(0, BLACK_HOLE), Status::NotReady as i32);
    assert_eq!(lab_reset(), 0);
    assert_eq!(lab_replace_star(3, BLACK_HOLE), Status::Invalid as i32);
    assert_eq!(lab_replace_star(0, BLACK_HOLE), 0);
    assert_eq!(lab_body(0, 10), 4.0);
    assert!((lab_body(0, 1) - 2953.25).abs() < 0.01);
    assert!(lab_derived(3, 4).is_nan());
}
