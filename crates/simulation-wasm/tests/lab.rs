//! Native tests for the pure Lab and the ABI layer (docs/contracts/wasm-v1.md).
//! Every tolerance below states its derivation; none was widened to pass.

use simulation_core::G;
use simulation_wasm::lab::{self, Lab, Status, GOLDEN_ANGLE_RAD, STEP_S};
use simulation_wasm::*;
use std::f64::consts::TAU;

const SUN: usize = 0;
const EARTH: usize = 3;
/// One Julian year of 3600 s steps: 365.25 d × 24 h.
const YEAR_STEPS: u32 = 8766;

/// Every observable of the lab as raw bits, for bit-identical comparisons.
fn snapshot(lab: &Lab) -> Vec<u64> {
    let mut out = vec![lab.body_count() as u64, lab.elapsed_s().to_bits()];
    for i in 0..lab.body_count() {
        out.extend((0..10).map(|f| lab.body_field(i, f).to_bits()));
        out.extend(lab.name(i).unwrap().bytes().map(u64::from));
    }
    out.extend(
        [
            lab.energy_drift(),
            lab.momentum_drift(),
            lab.angular_drift(),
        ]
        .map(f64::to_bits),
    );
    out
}

fn fresh() -> Lab {
    Lab::new().expect("default lab builds")
}

/// Assert `f` fails with `expected` and leaves the lab bit-identical.
fn assert_rejected(
    lab: &mut Lab,
    expected: Status,
    f: impl FnOnce(&mut Lab) -> Result<(), Status>,
) {
    let before = snapshot(lab);
    assert_eq!(f(lab), Err(expected));
    assert_eq!(snapshot(lab), before, "failed edit must not change the lab");
}

/// Advance a lab so its state differs from t = 0 (an edit must reset this).
fn advanced() -> Lab {
    let mut lab = fresh();
    lab.step(10).unwrap();
    lab
}

fn catalog_mass(lab: &Lab, i: usize) -> f64 {
    lab.body_field(i, 9)
}

/// Barycenter and momentum residuals are cancellations of n ≤ 6 products,
/// each rounded to within 2⁻⁵³ ≈ 1.1e-16 of the largest term. A worst-case
/// bound is about 2·n·ε ≈ 1.3e-15 of Σ m|x| (or Σ m|v|). 1e-13 leaves ~75×
/// headroom for the extra operations in the shift itself.
const CANCELLATION_TOL: f64 = 1e-13;

#[test]
fn default_build_is_five_bodies_at_rest_about_origin() {
    let lab = fresh();
    let names: Vec<_> = (0..lab.body_count())
        .map(|i| lab.name(i).unwrap())
        .collect();
    assert_eq!(names, ["Sun", "Mercury", "Venus", "Earth", "Mars"]);
    assert_eq!(lab.elapsed_s(), 0.0);

    let bodies = lab.bodies();
    let mx: f64 = bodies.iter().map(|b| b.mass_kg * norm(b.position_m)).sum();
    let mv: f64 = bodies
        .iter()
        .map(|b| b.mass_kg * norm(b.velocity_m_s))
        .sum();
    let com: [f64; 3] =
        std::array::from_fn(|i| bodies.iter().map(|b| b.mass_kg * b.position_m[i]).sum());
    let p: [f64; 3] =
        std::array::from_fn(|i| bodies.iter().map(|b| b.mass_kg * b.velocity_m_s[i]).sum());
    assert!(
        norm(com) / mx <= CANCELLATION_TOL,
        "barycenter {:e}",
        norm(com) / mx
    );
    assert!(
        norm(p) / mv <= CANCELLATION_TOL,
        "momentum {:e}",
        norm(p) / mv
    );

    for (i, b) in bodies.iter().enumerate() {
        assert_eq!(b.mass_kg, catalog_mass(&lab, i));
        assert_eq!(b.position_m[2], 0.0);
        assert_eq!(b.velocity_m_s[2], 0.0);
    }
    assert_eq!(lab.body_field(SUN, 8), 0.0);
    assert!((lab.body_field(EARTH, 8) / lab::AU_M - 1.000_002_61).abs() < 1e-15);
    // Drifts are exactly zero at the baseline.
    assert_eq!(lab.energy_drift(), 0.0);
    assert_eq!(lab.momentum_drift(), 0.0);
    assert_eq!(lab.angular_drift(), 0.0);
}

#[test]
fn phases_are_golden_angle_prograde_circular() {
    let lab = fresh();
    let sun = lab.bodies()[SUN];
    for k in 1..lab.body_count() {
        let b = lab.bodies()[k];
        let r = [
            b.position_m[0] - sun.position_m[0],
            b.position_m[1] - sun.position_m[1],
            0.0,
        ];
        let v = [
            b.velocity_m_s[0] - sun.velocity_m_s[0],
            b.velocity_m_s[1] - sun.velocity_m_s[1],
            0.0,
        ];
        let want = (k as f64 * GOLDEN_ANGLE_RAD).rem_euclid(TAU);
        let got = r[1].atan2(r[0]).rem_euclid(TAU);
        // Both bodies are shifted by the same barycentric offset, so the
        // heliocentric angle only carries rounding of order ε ≈ 1e-16 rad plus
        // a few ulps from sin_cos/atan2. 1e-9 rad is a loose, safe bound; the
        // check exists to catch a wrong slot (≥ 0.1 rad apart), not roundoff.
        assert!((got - want).abs() < 1e-9, "body {k}: {got} vs {want}");
        let a = lab.body_field(k, 8);
        assert!((norm(r) / a - 1.0).abs() < 1e-12);
        let speed = (G * (sun.mass_kg + b.mass_kg) / a).sqrt();
        assert!((norm(v) / speed - 1.0).abs() < 1e-12);
        // Prograde: (r × v)_z > 0, and v ⟂ r.
        assert!(r[0] * v[1] - r[1] * v[0] > 0.0);
        assert!((r[0] * v[0] + r[1] * v[1]).abs() / (norm(r) * norm(v)) < 1e-12);
    }
}

#[test]
fn set_mass_limits_at_and_just_past_both_bounds() {
    for i in 0..5 {
        let m = catalog_mass(&fresh(), i);
        for scale in [lab::MASS_SCALE_MIN, lab::MASS_SCALE_MAX] {
            let mut lab = advanced();
            assert_eq!(lab.set_mass(i, scale * m), Ok(()), "body {i} at {scale}x");
            assert_eq!(lab.body_field(i, 0), scale * m);
            assert_eq!(lab.body_field(i, 9), m, "catalog mass is immutable");
            assert_eq!(lab.elapsed_s(), 0.0, "edit rebuilds from t = 0");
        }
        let mut lab = advanced();
        for bad in [
            lab::MASS_SCALE_MIN * m * (1.0 - 1e-12),
            lab::MASS_SCALE_MAX * m * (1.0 + 1e-12),
            f64::NAN,
            f64::INFINITY,
            -m,
            0.0,
        ] {
            assert_rejected(&mut lab, Status::Invalid, |l| l.set_mass(i, bad));
        }
    }
    let mut lab = advanced();
    assert_rejected(&mut lab, Status::Invalid, |l| l.set_mass(5, 1.0));
    assert_rejected(&mut lab, Status::Invalid, |l| l.set_mass(usize::MAX, 1.0));
}

#[test]
fn add_planet_limits_at_and_just_past_both_bounds() {
    let (omin, omax, mmin, mmax) = (lab::limit(2), lab::limit(3), lab::limit(4), lab::limit(5));
    assert_eq!(omin, 0.3 * lab::AU_M);
    assert_eq!(omax, 2.0 * lab::AU_M);
    assert_eq!(mmin, 0.01 * catalog_mass(&fresh(), EARTH));
    assert_eq!(mmax, 10.0 * catalog_mass(&fresh(), EARTH));
    for (orbit, mass) in [(omin, mmin), (omin, mmax), (omax, mmin), (omax, mmax)] {
        let mut lab = advanced();
        assert_eq!(lab.add_planet(orbit, mass), Ok(()));
        assert_eq!(lab.body_count(), 6);
        assert_eq!(lab.name(5), Some("Nova"));
        assert_eq!(lab.body_field(5, 0), mass);
        assert_eq!(lab.body_field(5, 8), orbit);
        assert!(lab.body_field(5, 9).is_nan(), "Nova has no catalog mass");
        assert!(lab.body_field(5, 1) > 0.0);
        assert_eq!(lab.elapsed_s(), 0.0);
    }
    let mut lab = advanced();
    let mid = 1.5 * lab::AU_M;
    let earth = catalog_mass(&lab, EARTH);
    for (orbit, mass) in [
        (omin * (1.0 - 1e-12), earth),
        (omax * (1.0 + 1e-12), earth),
        (mid, mmin * (1.0 - 1e-12)),
        (mid, mmax * (1.0 + 1e-12)),
        (f64::NAN, earth),
        (mid, f64::NAN),
        (f64::INFINITY, earth),
    ] {
        assert_rejected(&mut lab, Status::Invalid, |l| l.add_planet(orbit, mass));
    }
}

#[test]
fn nova_at_most_once_and_uses_add_limits() {
    let mut lab = fresh();
    let earth = catalog_mass(&lab, EARTH);
    lab.add_planet(1.2 * lab::AU_M, 5.0 * earth).unwrap();
    assert_rejected(&mut lab, Status::Invalid, |l| {
        l.add_planet(1.8 * lab::AU_M, earth)
    });
    // 0.01 M⊕ is below 0.1× Nova's own mass, but within the add limits.
    assert_eq!(lab.set_mass(5, lab::limit(4)), Ok(()));
    assert_eq!(lab.set_mass(5, lab::limit(5)), Ok(()));
    assert_rejected(&mut lab, Status::Invalid, |l| {
        l.set_mass(5, lab::limit(5) * (1.0 + 1e-12))
    });
    // After removing Nova, one added body may exist again (see DATA_SOURCES.md
    // "Contract interpretations").
    lab.remove_body(5).unwrap();
    assert_eq!(lab.add_planet(1.8 * lab::AU_M, earth), Ok(()));
}

/// Review M1a #4: Nova's radius follows the Earth-density rule for its current
/// mass, so direct creation and edit-to-the-same-mass give identical labs.
/// Catalog radii stay fixed through mass edits. Checked in both presets.
#[test]
fn nova_radius_is_independent_of_edit_history() {
    // The catalog presets; preset 2 (wasm-v1.3) starts empty and has no Nova.
    for preset in [lab::Preset::Inner, lab::Preset::Horizons] {
        let base = Lab::from_preset(preset).unwrap();
        let earth = catalog_mass(&base, EARTH);
        let nova = base.body_count();
        let orbit = 1.3 * lab::AU_M;

        let mut direct = base.clone();
        direct.add_planet(orbit, 8.0 * earth).unwrap();
        let mut edited = base.clone();
        edited.add_planet(orbit, earth).unwrap();
        let r_earth = edited.body_field(EARTH, 1);
        assert_eq!(edited.body_field(nova, 1), r_earth);
        edited.step(5).unwrap();
        edited.set_mass(nova, 8.0 * earth).unwrap();
        assert_eq!(snapshot(&edited), snapshot(&direct), "{preset:?}");
        // R⊕ · 8^(1/3) = 2 R⊕, up to one cbrt rounding.
        let r = edited.body_field(nova, 1);
        assert!((r - 2.0 * r_earth).abs() <= 4.0 * f64::EPSILON * r, "{r}");

        // A catalog mass edit leaves every radius unchanged.
        let radii = |lab: &Lab| -> Vec<u64> {
            (0..lab.body_count())
                .map(|i| lab.body_field(i, 1).to_bits())
                .collect()
        };
        let before = radii(&direct);
        direct.set_mass(EARTH, 2.0 * earth).unwrap();
        assert_eq!(radii(&direct), before);
    }
}

#[test]
fn remove_keeps_sun_and_at_least_two_bodies() {
    let mut lab = advanced();
    assert_rejected(&mut lab, Status::Invalid, |l| l.remove_body(0));
    assert_rejected(&mut lab, Status::Invalid, |l| l.remove_body(5));
    lab.remove_body(2).unwrap(); // Venus
    assert_eq!(lab.elapsed_s(), 0.0);
    let names: Vec<_> = (0..lab.body_count())
        .map(|i| lab.name(i).unwrap())
        .collect();
    assert_eq!(names, ["Sun", "Mercury", "Earth", "Mars"]);
    // Remaining bodies keep their catalog phase slot (Earth stays at 3 × golden angle).
    let (s, e) = (lab.bodies()[0], lab.bodies()[2]);
    let angle = (e.position_m[1] - s.position_m[1]).atan2(e.position_m[0] - s.position_m[0]);
    assert!((angle.rem_euclid(TAU) - (3.0 * GOLDEN_ANGLE_RAD).rem_euclid(TAU)).abs() < 1e-9);
    lab.remove_body(3).unwrap();
    lab.remove_body(1).unwrap();
    assert_eq!(lab.body_count(), 2);
    assert_rejected(&mut lab, Status::Invalid, |l| l.remove_body(1));
    assert_rejected(&mut lab, Status::Invalid, |l| l.remove_body(0));
}

#[test]
fn step_limits_and_counts() {
    let mut lab = fresh();
    assert_eq!(lab.step(0), Ok(()));
    assert_eq!(lab.steps_taken(), 0);
    let before = snapshot(&lab);
    assert_eq!(lab.step(lab::MAX_STEPS_PER_CALL + 1), Err(Status::Invalid));
    assert_eq!(lab.steps_taken(), 0);
    assert_eq!(snapshot(&lab), before);
    assert_eq!(lab.step(lab::MAX_STEPS_PER_CALL), Ok(()));
    assert_eq!(lab.steps_taken(), lab::MAX_STEPS_PER_CALL);
    assert_eq!(lab.elapsed_s(), f64::from(lab::MAX_STEPS_PER_CALL) * STEP_S);
}

#[test]
fn limits_table() {
    assert_eq!(lab::limit(0), 0.1);
    assert_eq!(lab::limit(1), 10.0);
    assert_eq!(lab::limit(6), 3600.0);
    assert_eq!(lab::limit(7), 20_000.0);
    assert!(lab::limit(8).is_nan());
    assert!(lab::limit(u32::MAX).is_nan());
}

/// Time at which Earth's heliocentric angle has advanced one full turn,
/// linearly interpolated between steps.
fn earth_period_s(lab: &mut Lab, earth: usize) -> f64 {
    let angle = |lab: &Lab| {
        let (s, e) = (lab.bodies()[SUN], lab.bodies()[earth]);
        (e.position_m[1] - s.position_m[1]).atan2(e.position_m[0] - s.position_m[0])
    };
    let (mut prev, mut swept) = (angle(lab), 0.0);
    for n in 1..=YEAR_STEPS + 200 {
        lab.step(1).unwrap();
        let now = angle(lab);
        let d = (now - prev + TAU / 2.0).rem_euclid(TAU) - TAU / 2.0;
        if swept + d >= TAU {
            return (f64::from(n - 1) + (TAU - swept) / d) * STEP_S;
        }
        swept += d;
        prev = now;
    }
    panic!("Earth did not complete a turn");
}

fn kepler_period_s(lab: &Lab, i: usize) -> f64 {
    let a = lab.body_field(i, 8);
    TAU * (a * a * a / (G * (lab.body_field(SUN, 0) + lab.body_field(i, 0)))).sqrt()
}

#[test]
fn earth_period_matches_kepler_two_body() {
    // Sun + Earth only: an isolated Kepler problem, so the only error is the
    // integrator's. Verlet's circular phase lag is ≈ 2πq²/3 rad per turn with
    // q = 2πh/T ≈ 7.2e-4 (SCIENCE.md), a relative period error of q²/3 ≈ 1.7e-7.
    // Linear interpolation of a uniformly advancing angle adds nothing at
    // first order. Tolerance 1e-6 ≈ 6× the predicted error.
    let mut lab = fresh();
    for i in [4, 2, 1] {
        lab.remove_body(i).unwrap();
    }
    let expected = kepler_period_s(&lab, 1);
    let q = TAU * STEP_S / expected;
    let got = earth_period_s(&mut lab, 1);
    let rel = (got / expected - 1.0).abs();
    println!(
        "two-body: T = {got} s, Kepler {expected} s, rel {rel:e}, q²/3 {:e}",
        q * q / 3.0
    );
    assert!(rel < 1e-6, "relative period error {rel:e}");
}

#[test]
fn earth_period_matches_kepler_in_default_system() {
    // With Mercury, Venus and Mars present Earth's heliocentric period is
    // perturbed. Scale: Σ m_planet / M_sun ≈ 2.9e-6 (excluding Earth), amplified
    // near conjunction by up to (a/Δ)² ≈ (1/0.28)² ≈ 13 for Venus (Δ = closest
    // circular-orbit separation in AU), giving ≈ 4e-5. Tolerance 1e-4 covers that
    // estimate with 2.5× margin; the integrator's own error (1.7e-7, see above)
    // is negligible. This is a physical, not numerical, budget.
    let mut lab = fresh();
    let expected = kepler_period_s(&lab, EARTH);
    let got = earth_period_s(&mut lab, EARTH);
    let rel = (got / expected - 1.0).abs();
    println!(
        "default: T = {got} s ({} d), Kepler {expected} s, rel {rel:e}",
        got / 86400.0
    );
    assert!(rel < 1e-4, "relative period error {rel:e}");
}

#[test]
fn drifts_are_finite_and_small_after_one_year() {
    let mut lab = fresh();
    lab.step(YEAR_STEPS).unwrap();
    assert_eq!(lab.steps_taken(), YEAR_STEPS);
    let (e, p, l) = (
        lab.energy_drift(),
        lab.momentum_drift(),
        lab.angular_drift(),
    );
    println!("1 yr drift: energy {e:e}, momentum {p:e}, angular {l:e}");
    assert!(e.is_finite() && p.is_finite() && l.is_finite());
    // Energy: Verlet's bounded energy oscillation scales with the squared phase
    // increment of the fastest orbit. SCIENCE.md budgets 4q² for a full
    // ellipse; Mercury has the largest q = 2πh/T_Mercury ≈ 3.0e-3, so 4q² ≈ 3.5e-5.
    let q = TAU * STEP_S / kepler_period_s(&lab, 1);
    assert!(
        e.abs() <= 4.0 * q * q,
        "energy drift {e:e} > {:e}",
        4.0 * q * q
    );
    // Momentum and angular momentum are conserved exactly by pairwise Verlet in
    // exact arithmetic; only roundoff remains. SCIENCE.md's binary64 budget for
    // thousands of steps is 1e-11, applied here to the contract normalizations.
    assert!(p <= 1e-11, "momentum drift {p:e}");
    assert!(l <= 1e-11, "angular drift {l:e}");
}

#[test]
fn deterministic_rebuild() {
    let (mut a, mut b) = (fresh(), fresh());
    a.step(100).unwrap();
    b.step(60).unwrap();
    b.step(40).unwrap();
    assert_eq!(snapshot(&a), snapshot(&b));
}

// ---- ABI layer (each #[test] runs on its own thread, so its own lab) ----

#[test]
fn abi_not_ready_before_reset() {
    assert_eq!(lab_body_count(), 0);
    assert_eq!(lab_step(1), Status::NotReady as i32);
    assert_eq!(lab_set_mass(0, 1.0), 4);
    assert_eq!(lab_add_planet(1.0, 1.0), 4);
    assert_eq!(lab_remove_body(1), 4);
    assert_eq!(lab_steps_taken(), 0);
    assert!(lab_body(0, 0).is_nan());
    assert!(lab_elapsed_s().is_nan());
    assert!(lab_energy_drift().is_nan());
    assert_eq!((lab_name_ptr(0), lab_name_len(0)), (0, 0));
    // Limits do not need a lab.
    assert_eq!(lab_limit(6), 3600.0);
}

#[test]
fn abi_round_trip() {
    assert_eq!(lab_reset(), 0);
    assert_eq!(lab_body_count(), 5);
    assert_eq!(lab_name_len(3), 5);
    assert_ne!(lab_name_ptr(3), 0);
    assert_eq!((lab_name_ptr(5), lab_name_len(5)), (0, 0));
    assert!(lab_body(5, 0).is_nan());
    // Fields 10 and 11 exist since wasm-v1.3 and 12 (builder flag) since
    // v1.6; 13 is the first unknown field.
    assert_eq!(lab_body(0, 12), 0.0);
    assert!(lab_body(0, 13).is_nan());
    assert_eq!(lab_step(20_001), 1);
    assert_eq!(lab_step(24), 0);
    assert_eq!(lab_steps_taken(), 24);
    assert_eq!(lab_elapsed_s(), 24.0 * 3600.0);
    assert!(lab_energy_drift().is_finite());
    assert!(lab_momentum_drift().is_finite());
    assert!(lab_angular_drift().is_finite());
    assert_eq!(lab_remove_body(0), 1);
    assert_eq!(lab_add_planet(lab_limit(3), lab_limit(5)), 0);
    assert_eq!(lab_body_count(), 6);
    assert_eq!(lab_name_len(5), 4);
    assert_eq!(lab_add_planet(lab_limit(3), lab_limit(5)), 1);
    assert_eq!(lab_reset(), 0);
    assert_eq!(lab_body_count(), 5);
    assert_eq!(lab_elapsed_s(), 0.0);
}

fn norm(v: [f64; 3]) -> f64 {
    v.iter().map(|x| x * x).sum::<f64>().sqrt()
}
