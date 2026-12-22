//! wasm-v1.7 star age, end state and albedo (TASK-0034). Expected values come
//! from astro-models itself, so the adapter is checked bit for bit against the
//! relation it forwards; the physical checks of those relations live in
//! crates/astro-models and docs/models/ASTRO_MODELS.md.

use astro_models::{main_sequence_star, zero_age_star, SOLAR_LUMINOSITY_W, SOLAR_MASS_KG};
use simulation_wasm::lab::{Lab, Preset, Status, AGE_CLAMPED, AGE_KEPT, AGE_RESET, AU_M};
use simulation_wasm::*;

const RED_DWARF: u32 = 0;
const SUN_LIKE: u32 = 1;
const B_TYPE: u32 = 3;
const PRESENT_SUN: u32 = 4;
const BLACK_HOLE: u32 = 5;
const EARTH_T: u32 = 2;
const SUPER_EARTH: u32 = 10;
const Z: f64 = 0.02;
const GYR_S: f64 = 1e9 * 365.25 * 86_400.0;
const SUN_AGE_S: f64 = 4.57 * GYR_S;

fn empty() -> Lab {
    Lab::from_preset(Preset::Empty).unwrap()
}

/// One generated Sun-like star (1 M☉, Z = 0.02) with an Earth at 1 au.
fn sun_like() -> Lab {
    let mut lab = empty();
    lab.add_star(SUN_LIKE, 0.0, 0.0, 0.0, 0.0).unwrap();
    lab.add_body(EARTH_T, 0, AU_M, f64::NAN).unwrap();
    lab
}

/// Every observable a failed edit could disturb, as bits.
fn snapshot(lab: &Lab) -> Vec<u64> {
    let mut out = vec![lab.body_count() as u64, lab.elapsed_s().to_bits()];
    for i in 0..lab.body_count() {
        out.extend((0..15).map(|f| lab.body_field(i, f).to_bits()));
        out.extend((0..10).map(|f| lab.derived(i, f).to_bits()));
        out.push(u64::from(lab.end_state(i)));
    }
    out.push(u64::from(lab.star_age_clamped()));
    out
}

fn assert_rejected(
    lab: &mut Lab,
    expected: Status,
    f: impl FnOnce(&mut Lab) -> Result<(), Status>,
) {
    let before = snapshot(lab);
    assert_eq!(f(lab), Err(expected));
    assert_eq!(snapshot(lab), before, "failed edit must not change the lab");
}

/// The star's radius, L, T_eff and provenance must be the astro-models
/// evolved values at (mass, age), exactly.
fn assert_evolved(lab: &Lab, i: usize, age_s: f64) {
    let star = main_sequence_star(lab.body_field(i, 0), Z, age_s).unwrap();
    assert_eq!(lab.body_field(i, 13), age_s);
    assert_eq!(lab.body_field(i, 14), star.main_sequence_lifetime_s.value);
    assert_eq!(lab.body_field(i, 1), star.radius_m.value);
    assert_eq!(lab.derived(i, 6), star.luminosity_w.value);
    assert_eq!(lab.derived(i, 7), star.effective_temperature_k.value);
    assert_eq!(lab.derived(i, 8), 2.0);
}

#[test]
fn sun_like_star_at_the_solar_age() {
    let mut lab = sun_like();
    let mass = lab.body_field(0, 0);
    assert_eq!(mass, SOLAR_MASS_KG);
    let zams = zero_age_star(mass, Z).unwrap();
    // A new generated star is at the ZAMS: age 0, zero-age provenance.
    assert_eq!(lab.body_field(0, 13), 0.0);
    assert_eq!(lab.body_field(0, 14), zams.main_sequence_lifetime_s.value);
    assert_eq!(lab.derived(0, 8), 1.0);
    let t_eq_young = lab.derived(1, 4);

    assert_eq!(lab.set_star_age(0, SUN_AGE_S), Ok(()));
    assert_evolved(&lab, 0, SUN_AGE_S);
    // ASTRO_MODELS.md quotes L = 0.9560 L☉, R = 0.9847 R☉, t_MS = 11.0 Gyr.
    let l = lab.derived(0, 6) / SOLAR_LUMINOSITY_W;
    let r = lab.body_field(0, 1) / 6.957e8;
    let t_ms_gyr = lab.body_field(0, 14) / GYR_S;
    println!(
        "1 M☉ at 4.57 Gyr: L = {l:.6} L☉, R = {r:.6} R☉, T_eff = {:.1} K, t_MS = {t_ms_gyr:.4} Gyr",
        lab.derived(0, 7)
    );
    assert!((l - 0.9560).abs() < 5e-5, "L = {l} L☉");
    assert!((r - 0.9847).abs() < 5e-5, "R = {r} R☉");
    assert!((t_ms_gyr - 11.0).abs() < 0.05, "t_MS = {t_ms_gyr} Gyr");
    // Mass is untouched; the lab rebuilt from t = 0 like every edit.
    assert_eq!(lab.body_field(0, 0), mass);
    assert_eq!(lab.elapsed_s(), 0.0);
    assert_eq!(lab.star_age_clamped(), AGE_KEPT);
    // A brighter star warms the planet: (T/T₀)⁴ = L/L₀ at a fixed distance.
    let ratio = (lab.derived(1, 4) / t_eq_young).powi(4);
    assert!((ratio - lab.derived(0, 6) / zams.luminosity_w.value).abs() < 1e-12);
    // The age is a parameter: stepping does not advance it.
    assert_eq!(lab.step(24), Ok(()));
    assert_eq!(lab.body_field(0, 13), SUN_AGE_S);

    // Back to age 0 (−0 is stored as +0) restores the zero-age values exactly.
    assert_eq!(lab.set_star_age(0, -0.0), Ok(()));
    assert_eq!(lab.body_field(0, 13).to_bits(), 0f64.to_bits());
    assert_eq!(lab.body_field(0, 1), zams.radius_m.value);
    assert_eq!(lab.derived(0, 6), zams.luminosity_w.value);
    assert_eq!(lab.derived(0, 8), 1.0);
}

#[test]
fn ages_beyond_t_ms_and_bad_arguments_are_refused() {
    let mut lab = sun_like();
    let t_ms = lab.body_field(0, 14);
    // Exactly t_MS is accepted (τ = 1); anything later has left the MS.
    assert_eq!(lab.set_star_age(0, t_ms), Ok(()));
    assert_evolved(&lab, 0, t_ms);
    for age in [
        t_ms * (1.0 + 1e-12),
        20.0 * GYR_S,
        -1.0,
        f64::NAN,
        f64::INFINITY,
    ] {
        assert_rejected(&mut lab, Status::Invalid, |l| l.set_star_age(0, age));
    }
    // Planets and bad indices.
    assert_rejected(&mut lab, Status::Invalid, |l| l.set_star_age(1, 0.0));
    assert_rejected(&mut lab, Status::Invalid, |l| l.set_star_age(2, 0.0));
}

#[test]
fn the_sun_and_black_holes_have_no_settable_age() {
    // Catalog Sun of the inner preset: observed values, NaN age and t_MS.
    let mut inner = Lab::new().unwrap();
    for i in 0..2 {
        assert!(inner.body_field(i, 13).is_nan() && inner.body_field(i, 14).is_nan());
    }
    assert_rejected(&mut inner, Status::Invalid, |l| {
        l.set_star_age(0, SUN_AGE_S)
    });
    assert_rejected(&mut inner, Status::Invalid, |l| l.set_star_age(0, 0.0));

    let mut lab = empty();
    lab.add_star(PRESENT_SUN, 0.0, 0.0, 0.0, 0.0).unwrap();
    lab.add_star(BLACK_HOLE, 1e13, 0.0, 0.0, 0.0).unwrap();
    for i in 0..2 {
        assert!(lab.body_field(i, 13).is_nan() && lab.body_field(i, 14).is_nan());
        assert_rejected(&mut lab, Status::Invalid, |l| l.set_star_age(i, 0.0));
    }
    // A mass edit on the present-day Sun still gives it no age (it switches
    // to the zero-age relation, v1.5).
    lab.set_mass(0, 1.5 * SOLAR_MASS_KG).unwrap();
    assert!(lab.body_field(0, 13).is_nan() && lab.body_field(0, 14).is_nan());
    assert_rejected(&mut lab, Status::Invalid, |l| l.set_star_age(0, 0.0));
}

#[test]
fn mass_change_keeps_or_clamps_the_age() {
    let mut lab = sun_like();
    lab.set_star_age(0, SUN_AGE_S).unwrap();

    // Lighter: t_MS grows, so the age is kept.
    lab.set_mass(0, 0.9 * SOLAR_MASS_KG).unwrap();
    assert_eq!(lab.star_age_clamped(), AGE_KEPT);
    assert_evolved(&lab, 0, SUN_AGE_S);

    // 2 M☉: t_MS ≈ 1.1 Gyr < 4.57 Gyr, so the age clamps to t_MS (τ = 1).
    lab.set_mass(0, 2.0 * SOLAR_MASS_KG).unwrap();
    assert_eq!(lab.star_age_clamped(), AGE_CLAMPED);
    let t_ms = lab.body_field(0, 14);
    println!("t_MS(2 M☉) = {:.4} Gyr", t_ms / GYR_S);
    assert!(t_ms < SUN_AGE_S);
    assert_evolved(&lab, 0, t_ms);

    // Going back down does not restore the lost age.
    lab.set_mass(0, SOLAR_MASS_KG).unwrap();
    assert_eq!(lab.star_age_clamped(), AGE_KEPT);
    assert_evolved(&lab, 0, t_ms);

    // The flag describes the latest committed edit; a failed edit leaves it.
    lab.set_mass(0, 2.0 * SOLAR_MASS_KG).unwrap();
    assert_eq!(lab.star_age_clamped(), AGE_KEPT, "already at t_MS(2 M☉)");
    lab.set_star_age(0, 0.5 * GYR_S).unwrap();
    lab.set_mass(0, 3.0 * SOLAR_MASS_KG).unwrap();
    assert_eq!(lab.star_age_clamped(), AGE_CLAMPED);
    assert_rejected(&mut lab, Status::Invalid, |l| l.set_mass(0, 1e40));
    assert_eq!(lab.star_age_clamped(), AGE_CLAMPED);
    lab.set_star_age(0, 0.0).unwrap();
    assert_eq!(lab.star_age_clamped(), AGE_KEPT);
    // At age 0 a mass change stays on the ZAMS.
    lab.set_mass(0, 0.5 * SOLAR_MASS_KG).unwrap();
    assert_eq!((lab.body_field(0, 13), lab.derived(0, 8)), (0.0, 1.0));
}

#[test]
fn end_state_codes() {
    let code = |kind: u32, solar: f64| {
        let mut lab = empty();
        lab.add_star(kind, 0.0, 0.0, 0.0, 0.0).unwrap();
        lab.set_mass(0, solar * SOLAR_MASS_KG).unwrap();
        lab.end_state(0)
    };
    assert_eq!(code(SUN_LIKE, 1.0), 1, "white dwarf");
    assert_eq!(code(SUN_LIKE, 8.0), 2, "WD or NS");
    assert_eq!(code(B_TYPE, 12.0), 3, "neutron star");
    assert_eq!(code(B_TYPE, 30.0), 4, "NS or BH");
    assert_eq!(code(RED_DWARF, 0.2), 1);

    let lab = Lab::new().unwrap();
    // The present-day Sun (observed, ~1 M☉) ends as a white dwarf.
    assert_eq!(lab.end_state(0), 1);
    // Planets and out-of-range indices: not applicable.
    assert_eq!((lab.end_state(3), lab.end_state(99)), (0, 0));
    let mut dark = empty();
    dark.add_star(BLACK_HOLE, 0.0, 0.0, 0.0, 0.0).unwrap();
    assert_eq!(dark.end_state(0), 0, "already a remnant");
    // Age does not change the end state (constant mass).
    let mut aged = sun_like();
    aged.set_star_age(0, SUN_AGE_S).unwrap();
    assert_eq!(aged.end_state(0), 1);
}

#[test]
fn merger_beyond_the_model_domain_resets_the_age() {
    // Two aged 80 M☉ stars 1e11 m apart at rest fall together and merge into
    // 160 M☉, above the 100 M☉ limit of the fits.
    let mut lab = empty();
    lab.add_star(B_TYPE, 0.0, 0.0, 0.0, 0.0).unwrap();
    lab.add_star(B_TYPE, 1e11, 0.0, 0.0, 0.0).unwrap();
    for i in 0..2 {
        lab.set_mass(i, 80.0 * SOLAR_MASS_KG).unwrap();
        lab.set_star_age(i, 1e6 * 365.25 * 86_400.0).unwrap();
    }
    let mut merged = false;
    for _ in 0..50 {
        assert_eq!(lab.step(10), Ok(()));
        if lab.merge_count() > 0 {
            merged = true;
            break;
        }
    }
    assert!(merged, "the pair should collide within 500 h");
    assert_eq!(lab.body_count(), 1);
    assert_eq!(lab.star_age_clamped(), AGE_RESET);
    assert_eq!(lab.body_field(0, 13), 0.0);
    assert!(lab.body_field(0, 14).is_nan(), "no t_MS above 100 M☉");
    assert!(lab.derived(0, 6).is_nan() && lab.derived(0, 8).is_nan());
    assert_eq!(lab.end_state(0), 0);
}

#[test]
fn derived_albedo_is_the_one_t_eq_uses() {
    let mut lab = Lab::new().unwrap();
    // Catalog templates: NSSDCA Bond albedos (Mercury 0.068 … Mars 0.250).
    for (i, a) in [(1, 0.068), (2, 0.77), (3, 0.294), (4, 0.250)] {
        assert_eq!(lab.derived(i, 9), a, "body {i}");
    }
    // Stars: NaN.
    assert!(lab.derived(0, 9).is_nan());
    // Nova and archetypes: the 0.3 default.
    lab.add_planet(AU_M, lab::earth_mass_kg()).unwrap();
    assert_eq!(lab.derived(5, 9), 0.3);

    let mut b = sun_like();
    b.add_body(SUPER_EARTH, 0, 2.0 * AU_M, f64::NAN).unwrap();
    assert_eq!(b.derived(2, 9), 0.3);
    b.add_star(BLACK_HOLE, 1e14, 0.0, 0.0, 0.0).unwrap();
    assert!(b.derived(3, 9).is_nan());
    // Field 4 is reproduced from field 9 with the single-star relation
    // (the black hole is dark, so the Sun-like star is the only source).
    let distance = |i: usize| {
        (0..3)
            .map(|k| (b.body_field(i, 2 + k) - b.body_field(0, 2 + k)).powi(2))
            .sum::<f64>()
            .sqrt()
    };
    for i in [1, 2] {
        let t = astro_models::equilibrium_temperature_k(
            b.derived(0, 7),
            b.body_field(0, 1),
            distance(i),
            b.derived(i, 9),
            0.25,
        )
        .unwrap()
        .value;
        assert!((b.derived(i, 4) / t - 1.0).abs() < 1e-12, "body {i}");
    }
}

#[test]
fn abi_round_trip() {
    assert_eq!(lab_set_star_age(0, 0.0), 4);
    assert_eq!((lab_star_age_clamped(), lab_end_state(0)), (0, 0));
    assert_eq!(lab_load_preset(2), 0);
    assert_eq!(lab_add_star(SUN_LIKE, 0.0, 0.0, 0.0, 0.0), 0);
    assert_eq!(lab_body(0, 13), 0.0);
    assert_eq!(lab_set_star_age(0, SUN_AGE_S), 0);
    assert_eq!(lab_body(0, 13), SUN_AGE_S);
    assert_eq!(lab_derived(0, 8), 2.0);
    assert!(lab_derived(0, 9).is_nan());
    assert_eq!(lab_set_star_age(0, 1e30), 1);
    assert_eq!(lab_set_mass(0, 2.0 * SOLAR_MASS_KG), 0);
    assert_eq!(lab_star_age_clamped(), 1);
    assert_eq!(lab_body(0, 13), lab_body(0, 14));
    assert_eq!(lab_end_state(0), 1);
    assert_eq!(lab_end_state(5), 0);
}
