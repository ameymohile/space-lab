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

// ---- CODEX-SCIENCE-M1c fixes (TASK-0064) ----

const SIGMA: f64 = 5.670_374_419e-8;
const AU: f64 = 149_597_870_700.0;
const BLACK_HOLE: u32 = 5;

fn distance(lab: &Lab, i: usize, j: usize) -> f64 {
    (0..3)
        .map(|k| (lab.body_field(i, 2 + k) - lab.body_field(j, 2 + k)).powi(2))
        .sum::<f64>()
        .sqrt()
}

// CODEX-0068 M1: the lighter hole absorbs the catalog Sun and keeps its own slot.
#[test]
fn catalog_anchor_follows_the_suns_survivor_across_edits() {
    let sun = astro_models::SOLAR_MASS_KG;
    let mut lab = Lab::new().unwrap();
    lab.set_mass(0, 2.0 * sun).unwrap();
    lab.add_star(BLACK_HOLE, 7e8, 0.0, 0.0, 0.0).unwrap();
    lab.set_mass(5, sun).unwrap();
    lab.step(1).unwrap();
    assert_eq!(lab.merge_name(0), Some("Sun"));
    assert_eq!(lab.merge_field(0, 0), 4.0);
    assert_eq!(lab.name(3), Some("Mars"));
    lab.remove_body(3).unwrap();
    assert_eq!(lab.name(0), Some("Mercury"));
    assert_eq!(lab.name(2), Some("Earth"));
    assert_eq!(lab.name(3), Some("Star 1"));
    let v = (5..=7)
        .map(|k| (lab.body_field(2, k) - lab.body_field(3, k)).powi(2))
        .sum::<f64>()
        .sqrt();
    // Reviewer value rounded to 1 mm/s. Relative distance allows f64 recentering.
    assert!((v - 51_588.558).abs() < 0.001, "{v} m/s");
    assert!(rel(distance(&lab, 2, 3), lab.body_field(2, 8)) < 1e-14);
    assert_eq!(lab.remove_body(3), Err(Status::Invalid));
    lab.remove_body(0).unwrap();
    assert_eq!(lab.name(2), Some("Star 1"));
    assert_eq!(lab.remove_body(2), Err(Status::Invalid));

    // A new moon around Earth uses the remnant for its star-relative guide.
    lab.add_body(8, 1, 3.84e8, f64::NAN).unwrap();
    assert!(rel(lab.body_field(3, 8), distance(&lab, 3, 2)) < 1e-14);
}

#[test]
fn catalog_anchor_motion_is_inherited_by_circular_orbits() {
    let mut lab = Lab::new().unwrap();
    lab.replace_star(0, BLACK_HOLE).unwrap();
    let earth = lab.bodies()[3];
    let sun = lab.bodies()[0];
    lab.set_state(0, [1e9, -3e9, 2e9], [100.0, 200.0, -50.0])
        .unwrap();
    for k in 0..3 {
        let dx = lab.bodies()[3].position_m[k] - lab.bodies()[0].position_m[k];
        let dv = lab.bodies()[3].velocity_m_s[k] - lab.bodies()[0].velocity_m_s[k];
        // A few ulps at 1 au and 30 km/s.
        assert!((dx - (earth.position_m[k] - sun.position_m[k])).abs() < 1e-4);
        assert!((dv - (earth.velocity_m_s[k] - sun.velocity_m_s[k])).abs() < 1e-10);
    }
}

/// T_eq = [L(1 − A)/(16πσd²)]^¼, computed here from an independent L.
fn t_eq_from_l(l: f64, albedo: f64, d: f64) -> f64 {
    (l * (1.0 - albedo) / (16.0 * std::f64::consts::PI * SIGMA * d * d)).powf(0.25)
}

/// HZ status from `astro_models::habitable_zone` at (L, T_eff, d); NaN
/// outside its 2600–7200 K domain, as the adapter reports.
fn hz_status(l: f64, teff: f64, d: f64) -> f64 {
    let Ok(zone) = astro_models::habitable_zone(l, teff) else {
        return f64::NAN;
    };
    if d < zone.inner_m.value {
        -1.0
    } else if d > zone.outer_m.value {
        1.0
    } else {
        0.0
    }
}

/// H1: a mass-edited catalog Sun keeps R☉ as its contact radius, but T_eq
/// follows the ZAMS L at the new mass, as HZ status (field 5) does. The
/// review measured 166.17 K and 401.43 K before the fix; from L, 112.55 K
/// and 509.39 K. A 2 M☉ ZAMS star is hotter than 7200 K, outside the
/// Kopparapu domain, so HZ status is NaN there; ×1.2 checks agreement on
/// the hot side instead.
#[test]
fn t_eq_follows_luminosity_after_a_catalog_sun_mass_edit() {
    const EARTH: usize = 3;
    for (scale, hand) in [(0.5, Some(112.55)), (2.0, Some(509.39)), (1.2, None)] {
        let mut lab = Lab::new().unwrap();
        let m = scale * lab.body_field(0, 9);
        lab.set_mass(0, m).unwrap();
        let zams = astro_models::zero_age_star(m, 0.02).unwrap();
        let (l, teff) = (zams.luminosity_w.value, zams.effective_temperature_k.value);
        assert_eq!(lab.derived(0, 6), l);
        // The contact radius stays the observed R☉, not the ZAMS radius.
        assert_ne!(lab.body_field(0, 1), zams.radius_m.value);
        let d = distance(&lab, 0, EARTH);
        let t = lab.derived(EARTH, 4);
        let expected = t_eq_from_l(l, 0.294, d);
        eprintln!("Sun x {scale}: T_eq = {t} K, from L {expected} K");
        // Same formula, different operation order: rounding only, 1e-12.
        assert!(rel(t, expected) < 1e-12, "{t} vs {expected}");
        // The review's value to its printed 0.01 K.
        if let Some(hand) = hand {
            assert!((t - hand).abs() < 0.01, "{t} vs {hand}");
        }
        // T_eq and HZ status describe the same flux: cold and outside at
        // 0.5 M☉ (112.6 K), hot and inside at 1.2 M☉, undefined at 2 M☉.
        let status = lab.derived(EARTH, 5);
        eprintln!("  T_eff = {teff} K, HZ status {status}");
        assert_eq!(status.to_bits(), hz_status(l, teff, d).to_bits());
        let want = match scale {
            s if s < 1.0 => 1.0,
            s if s < 1.5 => -1.0,
            _ => f64::NAN,
        };
        assert_eq!(status.to_bits(), want.to_bits(), "scale {scale}");
    }
    // The unedited Sun is unchanged at 255.13 K (fields 1, 6, 7 consistent).
    let lab = Lab::new().unwrap();
    let t = lab.derived(EARTH, 4);
    assert!((t - 255.13).abs() < 0.01, "unedited {t}");
}

/// H1: after a star–star merge, the survivor's radius is core's volume sum
/// (2^⅓ × 0.888 R☉) while L follows the 2 M☉ ZAMS fit; T_eq must use L.
/// The review measured 298.99 K before the fix against ≈ 358 K from L.
#[test]
fn t_eq_follows_luminosity_after_a_star_merge() {
    let mut lab = empty();
    lab.add_star(SUN_LIKE, 0.0, 0.0, 0.0, 0.0).unwrap();
    lab.add_star(SUN_LIKE, 2.0e9, 0.0, 0.0, 0.0).unwrap();
    lab.add_body(EARTH_T, 0, 2.0 * AU, f64::NAN).unwrap();
    let m = lab.body_field(0, 0);
    lab.step(100).unwrap();
    assert_eq!(lab.merge_count(), 1);
    assert_eq!(lab.body_count(), 2);
    let zams = astro_models::zero_age_star(2.0 * m, 0.02).unwrap();
    let l = zams.luminosity_w.value;
    assert_eq!(lab.derived(0, 6), l);
    let r_sb = (l / (4.0 * std::f64::consts::PI * SIGMA)).sqrt()
        / zams.effective_temperature_k.value.powi(2);
    eprintln!("merged R / R_SB = {}", lab.body_field(0, 1) / r_sb);
    assert!(
        rel(lab.body_field(0, 1), r_sb) > 0.2,
        "radius differs from L"
    );
    let d = distance(&lab, 0, 1);
    let t = lab.derived(1, 4);
    let expected = t_eq_from_l(l, 0.294, d);
    eprintln!(
        "merged: d = {} au, T_eq = {t} K, from L {expected} K",
        d / AU
    );
    assert!(rel(t, expected) < 1e-12, "{t} vs {expected}");
    let status = lab.derived(1, 5);
    let teff = zams.effective_temperature_k.value;
    eprintln!("  T_eff = {teff} K, HZ status {status}");
    assert_eq!(status.to_bits(), hz_status(l, teff, d).to_bits());
}

/// M1: a black hole that absorbs a star keeps r_s = 2GM/c² at the merged
/// mass, in the config and in core's live system (not the volume sum
/// 6.18e8 m the review measured).
#[test]
fn a_black_hole_survivor_keeps_its_schwarzschild_radius() {
    let mut lab = empty();
    lab.add_star(BLACK_HOLE, 0.0, 0.0, 0.0, 0.0).unwrap();
    lab.add_star(SUN_LIKE, 2.0e9, 0.0, 0.0, 0.0).unwrap();
    // A distant planet keeps the lab runnable after the merge.
    lab.add_body(EARTH_T, 0, 5.0 * AU, f64::NAN).unwrap();
    let total = lab.body_field(0, 0) + lab.body_field(1, 0);
    lab.step(100).unwrap();
    assert_eq!(lab.merge_count(), 1);
    assert_eq!(lab.body_field(0, 11), 5.0, "survivor is the black hole");
    assert_eq!(lab.body_field(0, 0), total);
    let c = 299_792_458.0_f64;
    let r_s = 2.0 * simulation_core::G * total / (c * c);
    eprintln!("r_s(11 M_sun) = {r_s} m, radius {}", lab.body_field(0, 1));
    // 11 M☉: 3.2486e4 m.
    assert!((r_s - 3.2486e4).abs() < 1.0, "{r_s}");
    assert_eq!(lab.body_field(0, 1), r_s);
    assert_eq!(lab.bodies()[0].radius_m, r_s, "core system radius");
    // It persists through later steps and a rebuild (builder edit).
    lab.step(10).unwrap();
    assert_eq!(lab.bodies()[0].radius_m, r_s);
    lab.add_star(SUN_LIKE, 1.0e13, 0.0, 0.0, 0.0).unwrap();
    assert_eq!(lab.body_field(0, 1), r_s);
}

const BLUE_B: u32 = 3;

fn schwarzschild(mass_kg: f64) -> f64 {
    let c = 299_792_458.0_f64;
    2.0 * simulation_core::G * mass_kg / (c * c)
}

/// TASK-0068: a 10 M☉ black hole meets a 20 M☉ ZAMS star head on. The black
/// hole survives (it cannot be absorbed by a star), keeps r_s at 30 M☉ and
/// no starlight, and carries the pair's momentum. Before TASK-0068 the
/// heavier star survived as a star.
#[test]
fn a_black_hole_survives_a_merge_with_a_heavier_star() {
    let sun = astro_models::SOLAR_MASS_KG;
    let mut lab = empty();
    lab.add_star(BLUE_B, 0.0, 0.0, 0.0, 0.0).unwrap();
    lab.set_mass(0, 20.0 * sun).unwrap();
    let r_star = lab.body_field(0, 1);
    lab.add_star(BLACK_HOLE, r_star + 5.0e8, 0.0, -1.0e6, 0.0)
        .unwrap();
    let bh_name = lab.name(1).unwrap();
    let total = lab.body_field(0, 0) + lab.body_field(1, 0);
    let p: Vec<f64> = (0..3)
        .map(|k| {
            lab.bodies()
                .iter()
                .map(|b| b.mass_kg * b.velocity_m_s[k])
                .sum()
        })
        .collect();
    let p_scale = 10.0 * sun * 1.0e6;
    lab.step(1).unwrap();
    assert_eq!(lab.merge_count(), 1);
    assert_eq!(lab.body_count(), 1);
    assert_eq!(lab.merge_field(0, 0), 0.0);
    assert_eq!(lab.name(0), Some(bh_name), "survivor is the black hole");
    assert_eq!(lab.body_field(0, 10), 4.0, "kind black hole");
    assert_eq!(lab.body_field(0, 11), 5.0);
    assert_eq!(lab.body_field(0, 0), total);
    let r_s = schwarzschild(total);
    eprintln!("20 M_sun star + 10 M_sun BH: r_s = {r_s} m");
    assert_eq!(lab.body_field(0, 1), r_s);
    assert_eq!(lab.bodies()[0].radius_m, r_s, "core system radius");
    assert!(lab.derived(0, 6).is_nan(), "black-hole L stays NaN");
    assert!(lab.body_field(0, 13).is_nan(), "no age");
    let after = lab.bodies()[0];
    for k in 0..3 {
        let dp = after.mass_kg * after.velocity_m_s[k] - p[k];
        assert!(dp.abs() / p_scale < 1e-12, "axis {k}: {dp}");
    }
}

/// TASK-0068: a black hole swallows a Sun-like star while a second one sits
/// 9e8 m out, within the volume-sum radius plus its own (≈ 1.24e9 m) of the
/// merged centre but far outside r_s plus its own. Core now gives the black
/// hole r_s inside the merge, so the second star survives the same step.
/// Before TASK-0068 core still saw the volume-sum radius and merged it too.
/// The 60 s step also checks that `set_step_s` keeps the compact flag.
#[test]
fn a_second_merge_in_the_same_step_sees_the_black_holes_schwarzschild_radius() {
    let mut lab = empty();
    lab.add_star(BLACK_HOLE, 0.0, 0.0, 0.0, 0.0).unwrap();
    lab.add_star(SUN_LIKE, -7.0e8, 0.0, 2.0e6, 0.0).unwrap();
    lab.add_star(SUN_LIKE, 9.0e8, 0.0, 0.0, 0.0).unwrap();
    lab.set_step_s(60.0).unwrap();
    let r_star = lab.body_field(2, 1);
    let bystander = lab.name(2).unwrap();
    let total = lab.body_field(0, 0) + lab.body_field(1, 0);
    lab.step(1).unwrap();
    assert_eq!(lab.merge_count(), 1, "only the infalling star merges");
    assert_eq!(lab.body_count(), 2);
    assert_eq!(lab.merge_field(0, 0), 0.0);
    assert_eq!(lab.body_field(0, 10), 4.0);
    assert_eq!(lab.body_field(0, 0), total);
    assert_eq!(lab.body_field(0, 1), schwarzschild(total));
    assert_eq!(lab.name(1), Some(bystander));
    assert_eq!(lab.body_field(1, 1), r_star);
    let gap = separation(&lab) - r_star - schwarzschild(total);
    eprintln!("bystander gap after the step: {gap} m");
    assert!(gap > 0.0);
}

/// CODEX-SECOND-M1c M1 probe: preset 2, a black hole, an infalling Sun-like
/// star and Earth set on a fast inward path. Before TASK-0068, one 120 s
/// interval swallowed the star and then Earth with the volume-sum radius
/// (two merges) while two 60 s intervals over the same 120 s left Earth
/// 4.96e8 m out. Core now sets r_s inside the merge, so both give one merge.
#[test]
fn black_hole_merges_do_not_depend_on_the_outer_interval() {
    let mut outcomes = Vec::new();
    for h in [60.0, 120.0] {
        let mut lab = Lab::from_preset(lab::PRESETS[2]).unwrap();
        lab.add_star(BLACK_HOLE, 0.0, 0.0, 0.0, 0.0).unwrap();
        lab.add_star(SUN_LIKE, 6.19e8, 0.0, -1.0e5, 0.0).unwrap();
        lab.add_body(EARTH_T, 0, 1.0e11, f64::NAN).unwrap();
        lab.set_state(2, [-7.6e8, 0.0, 0.0], [2.0e6, 0.0, 0.0])
            .unwrap();
        lab.set_step_s(h).unwrap();
        lab.step((120.0 / h) as u32).unwrap();
        let mass = lab.body_field(0, 0);
        let gap = lab.body_field(0, 2) - lab.body_field(1, 2);
        eprintln!(
            "h = {h} s: elapsed {} s, merges {}, bodies {}, r = {} m, x0 - x1 = {gap} m",
            lab.elapsed_s(),
            lab.merge_count(),
            lab.body_count(),
            lab.body_field(0, 1)
        );
        assert_eq!(lab.elapsed_s(), 120.0);
        assert_eq!(lab.body_count(), 2, "h = {h}: Earth survives");
        assert_eq!(lab.body_field(0, 10), 4.0);
        assert_eq!(lab.body_field(0, 1), schwarzschild(mass));
        outcomes.push(gap);
    }
    // Same physics, different outer step: Earth ends at the same place (it
    // passes ≈ 5e8 m from the hole) to 1e-9, not swallowed in one case.
    assert!(
        (outcomes[0] / outcomes[1] - 1.0).abs() < 1e-9,
        "{outcomes:?}"
    );
}

/// CODEX-SECOND-M1c M2 probe: a comet hitting a 10 M☉ hole adds less than
/// half an ulp of mass, so the f64 mass is unchanged. Before TASK-0068 the
/// adapter skipped its radius reset (it only ran on a mass change) and the
/// radius grew by the volume sum, 29532.50 -> 29586.14 m. Core now applies
/// r_s on every compact merge; the live and the rebuilt radius both stay.
#[test]
fn a_merge_below_half_an_ulp_of_mass_keeps_the_black_holes_radius() {
    let mut lab = Lab::from_preset(lab::PRESETS[2]).unwrap();
    lab.add_star(BLACK_HOLE, 0.0, 0.0, 0.0, 0.0).unwrap();
    lab.add_body(17, 0, 1.0e11, f64::NAN).unwrap();
    lab.set_state(1, [5.0e7, 0.0, 0.0], [-6.0e7, 0.0, 0.0])
        .unwrap();
    // A distant planet keeps the lab runnable and lets us rebuild.
    lab.add_body(EARTH_T, 0, 5.0 * AU, f64::NAN).unwrap();
    let mass = lab.body_field(0, 0);
    let radius = lab.body_field(0, 1);
    assert_eq!(radius, schwarzschild(mass));
    lab.step(1).unwrap();
    assert_eq!(lab.merge_count(), 1);
    assert_eq!(lab.body_field(0, 0), mass, "mass increment rounds away");
    eprintln!("comet merge: radius {radius} -> {} m", lab.body_field(0, 1));
    assert_eq!(lab.body_field(0, 1), radius, "config radius");
    assert_eq!(lab.bodies()[0].radius_m, radius, "core system radius");
    // Rebuilt from the stored config (a builder edit) it is still r_s.
    lab.add_star(SUN_LIKE, 1.0e13, 0.0, 0.0, 0.0).unwrap();
    assert_eq!(lab.body_field(0, 1), radius);
    assert_eq!(lab.bodies()[0].radius_m, radius);
}
