//! wasm-v1.10 fast time (TASK-0047): a settable external step h, its range,
//! bit-identity at 3600 s, and measured energy drift at large h. The printed
//! values are the ones recorded in docs/SCIENCE.md ("Fast time");
//! `cargo test --release --test fasttime -- --nocapture` shows them.

use simulation_wasm::lab::{Lab, Preset, Status, MAX_STEP_S, MIN_STEP_S, STEP_S};
use simulation_wasm::*;

const DAY_S: f64 = 86_400.0;
const YEAR_S: f64 = 365.25 * DAY_S;
const AU_M: f64 = 149_597_870_700.0;
const PRESENT_SUN: u32 = 4;
/// Builder templates 4–7 (Jupiter, Saturn, Uranus, Neptune).
const GIANTS: [(u32, f64); 4] = [(4, 5.2026), (5, 9.5549), (6, 19.2184), (7, 30.1104)];

/// Horizons preset indices: Sun 0, Mercury 1 … Neptune 8, Moon 9, Pluto 10.
fn horizons_without(mut drop: Vec<usize>) -> Lab {
    let mut lab = Lab::from_preset(Preset::Horizons).unwrap();
    drop.sort_unstable();
    for i in drop.into_iter().rev() {
        lab.remove_body(i).unwrap();
    }
    lab
}

/// Sun and the four giants with observed DE441 vectors.
fn observed_outer() -> Lab {
    horizons_without(vec![1, 2, 3, 4, 9, 10])
}

/// The builder system measured in Chrome: present-day Sun and the four giant
/// templates on circular orbits at their J2000 semi-major axes.
fn builder_outer() -> Lab {
    let mut lab = Lab::from_preset(Preset::Empty).unwrap();
    lab.add_star(PRESENT_SUN, 0.0, 0.0, 0.0, 0.0).unwrap();
    for (template, a_au) in GIANTS {
        lab.add_body(template, 0, a_au * AU_M, f64::NAN).unwrap();
    }
    lab
}

/// Sun, Mercury, Venus, Earth, Mars and the Moon with observed vectors.
fn inner_with_moon() -> Lab {
    horizons_without(vec![5, 6, 7, 8, 10])
}

/// Runs `years` at h, returning the peak |ΔE/E₀| and the largest substep count.
fn run(lab: &mut Lab, h: f64, years: f64) -> Result<(f64, u32), Status> {
    lab.set_step_s(h)?;
    let mut steps = (years * YEAR_S / h).round() as u32;
    let (mut peak, mut substeps) = (0.0_f64, 0_u32);
    while steps > 0 {
        let chunk = steps.min(100);
        lab.step(chunk)?;
        let taken = lab.steps_taken();
        assert!(taken > 0, "the work budget must allow at least one step");
        steps -= taken;
        substeps = substeps.max(lab.last_substeps());
        peak = peak.max(lab.energy_drift().abs());
    }
    Ok((peak, substeps))
}

#[test]
fn step_size_range_is_60_s_to_30_days() {
    let mut lab = Lab::new().unwrap();
    assert_eq!(lab.step_s(), STEP_S);
    for bad in [
        59.999,
        MAX_STEP_S + 1.0,
        0.0,
        -3600.0,
        f64::NAN,
        f64::INFINITY,
    ] {
        assert_eq!(lab.set_step_s(bad), Err(Status::Invalid), "{bad}");
        assert_eq!(lab.step_s(), STEP_S);
    }
    for good in [MIN_STEP_S, 6.0 * 3600.0, DAY_S, MAX_STEP_S] {
        assert_eq!(lab.set_step_s(good), Ok(()));
        assert_eq!(lab.step_s(), good);
    }
    assert_eq!(MAX_STEP_S, 2_592_000.0);
}

#[test]
fn changing_h_keeps_the_run_and_sums_elapsed_time() {
    let mut lab = Lab::new().unwrap();
    lab.step(10).unwrap();
    lab.set_step_s(DAY_S).unwrap();
    assert_eq!(lab.elapsed_s(), 10.0 * STEP_S, "no reset on set_step_s");
    lab.step(5).unwrap();
    assert_eq!(lab.steps_taken(), 5);
    assert_eq!(lab.elapsed_s(), 10.0 * STEP_S + 5.0 * DAY_S);
    assert!(lab.last_work() > 0.0);
    // An edit rebuilds from t = 0 at the default h.
    lab.set_mass(1, lab.bodies()[1].mass_kg).unwrap();
    assert_eq!(lab.step_s(), STEP_S);
    assert_eq!(lab.elapsed_s(), 0.0);
}

#[test]
fn h_3600_is_bit_identical_to_the_default_run() {
    for preset in [Preset::Inner, Preset::Horizons] {
        let mut reference = Lab::from_preset(preset).unwrap();
        let mut detoured = Lab::from_preset(preset).unwrap();
        reference.step(500).unwrap();
        // Setting other values first must leave no trace once h is back at 3600 s.
        detoured.set_step_s(MAX_STEP_S).unwrap();
        detoured.set_step_s(60.0).unwrap();
        detoured.set_step_s(3600.0).unwrap();
        detoured.step(200).unwrap();
        detoured.set_step_s(3600.0).unwrap();
        detoured.step(300).unwrap();
        assert_eq!(reference.bodies(), detoured.bodies(), "{preset:?}");
        assert_eq!(reference.elapsed_s(), detoured.elapsed_s());
        assert_eq!(
            reference.energy_drift().to_bits(),
            detoured.energy_drift().to_bits()
        );
    }
}

#[test]
fn work_is_reported_per_call() {
    let mut lab = Lab::new().unwrap();
    assert_eq!(lab.last_work(), 0.0);
    lab.step(3).unwrap();
    // Five bodies, ten pairs, one substep per interval: two trial force sweeps.
    assert_eq!(lab.last_work(), 3.0 * 10.0 * 2.0);
    assert_eq!(lab.step(MAX_STEPS_PER_CALL_PLUS_ONE), Err(Status::Invalid));
    assert_eq!(lab.last_work(), 0.0);
}
const MAX_STEPS_PER_CALL_PLUS_ONE: u32 = simulation_wasm::lab::MAX_STEPS_PER_CALL + 1;

/// Peak |ΔE/E₀| over 100 years of the outer planets at h = 30 d. The bounds
/// are the measured values (docs/SCIENCE.md) with about 2x headroom.
#[test]
fn outer_planets_100_years_at_30_days() {
    for (name, mut lab, bound) in [
        ("observed", observed_outer(), 1e-4),
        ("builder", builder_outer(), 3e-6),
    ] {
        let mut reference = lab.clone();
        let (peak, substeps) = run(&mut lab, MAX_STEP_S, 100.0).unwrap();
        let (peak_1d, _) = run(&mut reference, DAY_S, 100.0).unwrap();
        println!(
            "outer {name}: 100 yr at 30 d peak |dE/E| = {peak:.3e} (max substeps {substeps}); at 1 d {peak_1d:.3e}"
        );
        assert_eq!(substeps, 1, "no giant needs substeps at 30 d");
        assert!(peak < bound, "{name}: {peak:e}");
        // Second order: 30x the step gives roughly 900x the energy error.
        assert!(peak > 100.0 * peak_1d, "{name}: {peak:e} vs {peak_1d:e}");
    }
}

/// The Moon at h = 30 d: core must substep (its 27 d orbit needs dt of about
/// 10 h) or raise ENCOUNTER, never return an unresolved state.
#[test]
fn inner_system_with_moon_at_30_days_substeps_or_stops() {
    let mut fast = inner_with_moon();
    let mut slow = fast.clone();
    match run(&mut fast, MAX_STEP_S, 10.0) {
        Err(status) => assert_eq!(status, Status::Encounter),
        Ok((peak, substeps)) => {
            let (peak_slow, _) = run(&mut slow, STEP_S, 10.0).unwrap();
            println!(
                "inner+Moon: 10 yr at 30 d peak |dE/E| = {peak:.3e}, max substeps {substeps}, shortest substep {:.0} s; at 3600 s {peak_slow:.3e}",
                fast.last_min_substep_s()
            );
            assert!(substeps >= 64, "the Moon forces substeps: {substeps}");
            assert!(peak < 1e-4, "{peak:e}");
            // The Moon stays bound to Earth (index 3) at about 384,000 km.
            let (earth, moon) = (&fast.bodies()[3], &fast.bodies()[5]);
            let d: f64 = (0..3)
                .map(|k| (earth.position_m[k] - moon.position_m[k]).powi(2))
                .sum::<f64>()
                .sqrt();
            assert!((3.4e8..4.2e8).contains(&d), "Earth-Moon {d:e} m");
            assert_eq!(fast.elapsed_s(), 122.0 * MAX_STEP_S);
        }
    }
}

/// An unresolvable pass at h = 30 d raises ENCOUNTER and keeps the last state.
#[test]
fn unresolvable_pass_at_30_days_raises_encounter() {
    // Two Sun-like stars 3e9 m apart on a near head-on graze: at 30 d even
    // h/4096 = 633 s cannot resolve the pass, while 3600 s can (depth 12 at
    // 0.88 s) or merges on contact.
    let mut lab = Lab::from_preset(Preset::Empty).unwrap();
    lab.add_star(1, -1.5e11, 2.0e9, 3.0e5, 0.0).unwrap();
    lab.add_star(1, 1.5e11, -2.0e9, -3.0e5, 0.0).unwrap();
    lab.set_step_s(MAX_STEP_S).unwrap();
    let mut outcome = Ok(());
    for _ in 0..100 {
        let before = lab.bodies().to_vec();
        outcome = lab.step(1);
        if outcome.is_err() {
            assert_eq!(lab.bodies(), &before[..], "a failed step keeps the state");
            break;
        }
    }
    assert_eq!(outcome, Err(Status::Encounter));
    lab.set_step_s(STEP_S).unwrap();
    // At 3600 s the same pass is resolved or merges; it no longer stops.
    for _ in 0..2000 {
        lab.step(10).unwrap();
        if lab.merge_count() > 0 || lab.body_count() < 2 {
            break;
        }
    }
}

#[test]
fn abi_exports_forward_to_the_lab() {
    assert_eq!(lab_reset(), 0);
    assert_eq!(lab_step_s(), STEP_S);
    assert_eq!(lab_set_step_s(10.0), Status::Invalid as i32);
    assert_eq!(lab_set_step_s(DAY_S), 0);
    assert_eq!(lab_step_s(), DAY_S);
    assert_eq!(lab_step(2), 0);
    assert_eq!(lab_elapsed_s(), 2.0 * DAY_S);
    assert!(lab_last_work() > 0.0);
    assert_eq!(lab_reset(), 0);
    assert_eq!(lab_step_s(), STEP_S);
}

/// Long-run check, not in the default suite: 100,000 years of the observed
/// giants at h = 30 d, about what 1 Myr/s would cover in 0.1 s.
#[test]
#[ignore]
fn outer_planets_100_kyr_at_30_days() {
    let mut lab = observed_outer();
    let started = std::time::Instant::now();
    let (peak, substeps) = run(&mut lab, MAX_STEP_S, 100_000.0).unwrap();
    let seconds = started.elapsed().as_secs_f64();
    println!(
        "outer observed: 100 kyr at 30 d peak |dE/E| = {peak:.3e}, final {:.3e}, substeps {substeps}, {seconds:.2} s native",
        lab.energy_drift()
    );
    assert!(peak < 1e-4, "{peak:e}");
}
