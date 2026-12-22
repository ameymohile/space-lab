//! wasm-v1.4 encounters (TASK-0021 follow-up): substepped steps, merges,
//! the work budget and preset bit-identity.

use simulation_core::System;
use simulation_wasm::lab::{self, Lab, Preset, Status, STEP_S};
use simulation_wasm::*;

const SUN_LIKE: u32 = 1;
const PRESENT_SUN: u32 = 4;
const EARTH_T: u32 = 2;

fn empty() -> Lab {
    Lab::from_preset(Preset::Empty).unwrap()
}

fn separation(lab: &Lab) -> f64 {
    let (a, b) = (&lab.bodies()[0], &lab.bodies()[1]);
    (0..3)
        .map(|k| (a.position_m[k] - b.position_m[k]).powi(2))
        .sum::<f64>()
        .sqrt()
}

/// Two ZAMS Sun-like stars head-on at a 2e5 m/s closing speed from 2e11 m.
fn head_on() -> Lab {
    let mut lab = empty();
    lab.add_star(SUN_LIKE, -1.0e11, 0.0, 1.0e5, 0.0).unwrap();
    lab.add_star(SUN_LIKE, 1.0e11, 0.0, -1.0e5, 0.0).unwrap();
    lab
}

#[test]
fn near_miss_is_resolved_by_substeps_without_merging() {
    // Impact parameter 3e9 m at 1e6 m/s: gravitational focusing gives a
    // periapsis q from b² = q² + 2μq/v² of ≈ 2.75e9 m, well outside contact
    // (2 × 0.888 R☉ ≈ 1.24e9 m). A whole 3600 s step would travel 3.6e9 m,
    // more than 0.1 q, so core must subdivide near periapsis.
    let mut lab = empty();
    lab.add_star(SUN_LIKE, -5.0e10, 1.5e9, 5.0e5, 0.0).unwrap();
    lab.add_star(SUN_LIKE, 5.0e10, -1.5e9, -5.0e5, 0.0).unwrap();
    let contact = lab.body_field(0, 1) + lab.body_field(1, 1);
    let (mut closest, mut most_substeps, mut finest) = (f64::INFINITY, 0, f64::INFINITY);
    for _ in 0..48 {
        assert_eq!(lab.step(1), Ok(()));
        assert_eq!(lab.merge_count(), 0);
        closest = closest.min(separation(&lab));
        most_substeps = most_substeps.max(lab.last_substeps());
        finest = finest.min(lab.last_min_substep_s());
    }
    assert_eq!(lab.body_count(), 2);
    assert!(lab.runnable());
    assert!(most_substeps > 1, "substeps {most_substeps}");
    assert!(finest < STEP_S);
    assert!(closest > 2.0 * contact, "closest {closest} m");
    // Sampled every 3600 s, the closest sample is at most one step's travel
    // (3.6e9 m) beyond periapsis.
    assert!(closest < 2.75e9 + 3.6e9, "closest {closest} m");
    // Energy: the travel guard picks substeps ≤ 0.1 q / v ≈ 275 s, i.e.
    // h/16 = 225 s at periapsis, where the Verlet phase per substep is
    // q_V = dt √(μ/q³) ≈ 225 × 1.13e-4 ≈ 0.025. Verlet's relative energy
    // error is O(q_V²) ≈ 6e-4, so that is the bound (measured: 2.8e-5).
    assert!(lab.energy_drift().abs() < 6e-4, "{}", lab.energy_drift());
}

#[test]
fn head_on_pair_merges_and_leaves_one_body() {
    let mut lab = head_on();
    let m = lab.body_field(0, 0);
    let p0: f64 = lab.momentum_drift();
    assert_eq!(p0, 0.0);
    assert_eq!(lab.step(1000), Ok(()));
    let k = lab.steps_taken();
    assert!(k > 0 && k < 1000, "stopped after {k}");
    assert_eq!(lab.merge_count(), 1);
    // Equal masses: core keeps the lower index.
    assert_eq!(lab.merge_field(0, 0), 0.0);
    assert_eq!(lab.merge_field(0, 1), f64::from(k) * STEP_S);
    assert_eq!(lab.merge_field(0, 2), 1.0);
    assert_eq!(lab.merge_name(0), Some("Star 2"));
    assert!(lab.merge_field(1, 0).is_nan() && lab.merge_field(0, 3).is_nan());
    // One body left: reported, not runnable, and further steps are NOT_READY.
    assert_eq!(lab.body_count(), 1);
    assert_eq!(lab.name(0), Some("Star 1"));
    assert!(!lab.runnable());
    assert_eq!(lab.body_field(0, 0), 2.0 * m);
    assert!(lab.momentum_drift() < 1e-12, "{}", lab.momentum_drift());
    assert_eq!(lab.step(1), Err(Status::NotReady));
    assert_eq!(lab.merge_count(), 0);
    // A builder edit rebuilds from t = 0 with the merged config.
    lab.add_star(SUN_LIKE, 1.0e12, 0.0, 0.0, 3.0e4).unwrap();
    assert!(lab.runnable());
    assert_eq!(lab.body_field(0, 0), 2.0 * m);
    assert_eq!(lab.elapsed_s(), 0.0);
}

#[test]
fn work_budget_stops_early_but_stays_ok() {
    let mut lab = empty();
    lab.add_star(PRESENT_SUN, 0.0, 0.0, 0.0, 0.0).unwrap();
    for k in 0..15 {
        let orbit = (0.4 + 0.35 * f64::from(k)) * lab::AU_M;
        lab.add_body(EARTH_T, 0, orbit, f64::NAN).unwrap();
    }
    // 16 bodies, 120 pairs, 2 force evaluations per unsubdivided interval:
    // 240 pair evaluations per step, so the budget of 2e6 is reached after
    // ⌈2e6 / 240⌉ = 8334 steps.
    assert_eq!(lab.step(lab::MAX_STEPS_PER_CALL), Ok(()));
    assert_eq!(lab.last_substeps(), 1);
    assert_eq!(lab.steps_taken(), 8334);
    assert_eq!(lab.elapsed_s(), 8334.0 * STEP_S);
    // The next call continues normally.
    assert_eq!(lab.step(10), Ok(()));
    assert_eq!(lab.steps_taken(), 10);
}

#[test]
fn presets_are_bit_identical_to_plain_steps() {
    for (preset, steps) in [(Preset::Inner, 3000), (Preset::Horizons, 1500)] {
        let mut lab = Lab::from_preset(preset).unwrap();
        let mut reference = System::new(lab.bodies().to_vec(), STEP_S).unwrap();
        for _ in 0..steps {
            reference.step().unwrap();
        }
        lab.step(steps).unwrap();
        assert_eq!(lab.steps_taken(), steps);
        assert_eq!(lab.bodies(), reference.bodies(), "{preset:?}");
        assert_eq!(lab.last_substeps(), 1, "{preset:?}");
        assert_eq!(lab.last_min_substep_s(), STEP_S);
        assert_eq!(lab.merge_count(), 0);
    }
}

#[test]
fn abi_encounter_exports() {
    assert_eq!(lab_merge_count(), 0);
    assert!(lab_merge(0, 0).is_nan());
    assert_eq!((lab_merge_name_ptr(0), lab_merge_name_len(0)), (0, 0));
    assert_eq!(lab_last_substeps(), 0);
    assert!(lab_last_min_substep_s().is_nan());

    assert_eq!(lab_load_preset(2), 0);
    assert_eq!(lab_add_star(SUN_LIKE, -1.0e11, 0.0, 1.0e5, 0.0), 0);
    assert_eq!(lab_add_star(SUN_LIKE, 1.0e11, 0.0, -1.0e5, 0.0), 0);
    assert!(lab_last_min_substep_s().is_nan());
    assert_eq!(lab_step(1000), 0);
    assert_eq!(lab_merge_count(), 1);
    assert_eq!(lab_merge(0, 0), 0.0);
    assert_eq!(lab_merge_name_len(0), "Star 2".len() as u32);
    assert_ne!(lab_merge_name_ptr(0), 0);
    assert!(lab_last_substeps() >= 1);
    assert_eq!(lab_runnable(), 0);
    assert_eq!(lab_body_count(), 1);
    assert_eq!(lab_step(1), 4);
    assert_eq!(lab_merge_count(), 0);
}

// ---- wasm-v1.5 ----

fn rel(a: f64, b: f64) -> f64 {
    ((a - b) / b).abs()
}

#[test]
fn star_kind_limits() {
    let sun = astro_models::SOLAR_MASS_KG;
    // [0.1, 10] × the default, clipped to the Tout domain 0.1–100 M☉ for 0–3.
    let expected = [
        (0.1, 2.0),  // red dwarf 0.2 M☉: 0.02 clipped up to 0.1
        (0.1, 10.0), // Sun-like
        (0.14, 14.0),
        (0.8, 80.0), // B-type 8 M☉
    ];
    for (kind, (min, max)) in expected.iter().enumerate() {
        let kind = kind as u32;
        assert!(
            rel(lab_star_kind_limit(kind, 0), min * sun) < 1e-15,
            "{kind}"
        );
        assert!(
            rel(lab_star_kind_limit(kind, 1), max * sun) < 1e-15,
            "{kind}"
        );
    }
    let catalog_sun = Lab::new().unwrap().body_field(0, 9);
    assert_eq!(lab_star_kind_limit(PRESENT_SUN, 0), 0.1 * catalog_sun);
    assert_eq!(lab_star_kind_limit(PRESENT_SUN, 1), 10.0 * catalog_sun);
    assert!(rel(lab_star_kind_limit(5, 0), sun) < 1e-15);
    assert!(rel(lab_star_kind_limit(5, 1), 100.0 * sun) < 1e-15);
    assert!(lab_star_kind_limit(6, 0).is_nan() && lab_star_kind_limit(0, 2).is_nan());
    // The limits are the ones set_mass enforces.
    let mut lab = empty();
    lab.add_star(0, 0.0, 0.0, 0.0, 0.0).unwrap();
    assert_eq!(
        lab.set_mass(0, lab_star_kind_limit(0, 1) * 1.001),
        Err(Status::Invalid)
    );
    assert_eq!(lab.set_mass(0, lab_star_kind_limit(0, 1)), Ok(()));
}

#[test]
fn a_merged_zero_age_star_takes_the_relation_at_its_new_mass() {
    let mut lab = head_on();
    let m = lab.body_field(0, 0);
    lab.step(1000).unwrap();
    assert_eq!(lab.merge_count(), 1);
    let star = astro_models::zero_age_star(2.0 * m, 0.02).unwrap();
    assert_eq!(lab.body_field(0, 0), 2.0 * m);
    assert_eq!(lab.derived(0, 6), star.luminosity_w.value);
    assert_eq!(lab.derived(0, 7), star.effective_temperature_k.value);
    assert_eq!(lab.derived(0, 8), 1.0, "empirical fit");
}

#[test]
fn a_present_day_sun_that_grows_switches_to_the_zero_age_relation() {
    let mut lab = empty();
    lab.add_star(PRESENT_SUN, -1.0e11, 0.0, 1.0e5, 0.0).unwrap();
    lab.add_star(0, 1.0e11, 0.0, -1.0e5, 0.0).unwrap();
    assert_eq!(lab.derived(0, 6), astro_models::SOLAR_LUMINOSITY_W);
    assert_eq!(lab.derived(0, 8), 0.0, "observed");
    lab.step(1000).unwrap();
    assert_eq!(lab.merge_count(), 1);
    assert_eq!(lab.merge_name(0), Some("Star 2"));
    let mass = lab.body_field(0, 0);
    let star = astro_models::zero_age_star(mass, 0.02).unwrap();
    assert_eq!(lab.derived(0, 6), star.luminosity_w.value);
    assert_eq!(lab.derived(0, 8), 1.0);
    // A mass edit back to the observed mass restores the observed values.
    let observed = lab.body_field(0, 9);
    lab.set_mass(0, observed).unwrap();
    assert_eq!(lab.derived(0, 6), astro_models::SOLAR_LUMINOSITY_W);
    assert_eq!(lab.derived(0, 7), lab::SUN_TEFF_K);
    assert_eq!(lab.derived(0, 8), 0.0);
}
