//! Synthetic SI fixtures. See docs/SCIENCE.md for the merge model.
use simulation_core::{Body, Error, Merge, System, G};

fn body(mass_kg: f64, x: f64, vx: f64) -> Body {
    Body {
        mass_kg,
        radius_m: 1.0,
        position_m: [x, 0.0, 0.0],
        velocity_m_s: [vx, 0.0, 0.0],
    }
}

#[test]
fn equal_mass_head_on_merge_dissipates_relative_kinetic_energy() {
    let pair = vec![body(2.0, -5.0, 4.0), body(2.0, 5.0, -2.0)];
    let mut s = System::new(pair.clone(), 1.0).unwrap();
    let p = s.momentum();
    let kinetic_before = s.energy_j() + G * 2.0 * 2.0 / 10.0;
    assert_eq!(s.step(), Err(Error::CloseEncounter));
    assert_eq!(s.bodies(), pair);

    assert_eq!(
        s.step_merging().unwrap(),
        [Merge {
            survivor: 0,
            absorbed: 1
        }]
    );
    assert_eq!(s.bodies().len(), 1);
    let merged = s.bodies()[0];
    assert_eq!(merged.mass_kg, 4.0);
    assert_eq!(s.momentum(), p);
    assert_eq!(merged.position_m, [0.0; 3]);
    assert_eq!(merged.velocity_m_s, [1.0, 0.0, 0.0]);
    assert!((merged.radius_m.powi(3) / 2.0 - 1.0).abs() < 1e-14);

    // Reduced mass 1 kg, relative speed 6 m/s, no pair potential remains.
    let loss = kinetic_before - s.energy_j();
    assert!((loss / 18.0 - 1.0).abs() < 1e-14);
    assert_eq!(s.step_merging(), Err(Error::InvalidInput));
    assert_eq!(s.step(), Err(Error::InvalidInput));
    assert_eq!(s.bodies(), [merged]);
}

#[test]
fn oblique_graze_trips_only_the_surface_gap_guard() {
    // Travel exceeds the 0.125 m gap but stays below 10% of separation.
    let mut b = body(3.0, 0.0, 0.0);
    b.position_m[1] = 2.125;
    b.velocity_m_s = [0.0, -0.125, 0.0625];
    let mut s = System::new(vec![body(1.0, 0.0, 0.0), b], 1.0).unwrap();
    let p = s.momentum();
    let l = s.angular_momentum();
    assert_eq!(
        s.step_merging().unwrap(),
        [Merge {
            survivor: 1,
            absorbed: 0
        }]
    );
    assert_eq!(s.momentum(), p);
    assert_eq!(s.bodies()[0].position_m, [0.0, 0.75 * 2.125, 0.0]);
    assert_eq!(s.angular_momentum()[0], 0.75 * l[0]);
}

#[test]
fn cascade_merges_a_receding_body_in_actual_contact() {
    // The third sphere initially clears both, then overlaps their remnant.
    let mut third = body(4.0, 0.0, 0.0);
    third.position_m[1] = 1.9;
    third.velocity_m_s[1] = 1.0;
    let mut s = System::new(vec![body(1.0, -1.1, 1.0), body(1.0, 1.1, -1.0), third], 1.0).unwrap();
    let p = s.momentum();
    assert_eq!(
        s.step_merging().unwrap(),
        [
            Merge {
                survivor: 0,
                absorbed: 1
            },
            Merge {
                survivor: 1,
                absorbed: 0
            },
        ]
    );
    assert_eq!(s.bodies().len(), 1);
    assert_eq!(s.bodies()[0].mass_kg, 6.0);
    assert_eq!(s.momentum(), p);
    assert!((s.bodies()[0].radius_m.powi(3) / 3.0 - 1.0).abs() < 1e-14);
}

#[test]
fn retry_preserves_order_and_advances_exactly_once_from_the_merged_state() {
    let inner = body(1e9, 100.0, 0.0);
    let outer = body(1e9, 300.0, 0.0);
    let mut b = body(3.0, 12.0, 0.0);
    b.radius_m = 2.0;
    let mut s = System::new(vec![body(1.0, 0.0, 4.0), inner, b, outer], 1.0).unwrap();
    let mut merged = body(4.0, 9.0, 1.0);
    merged.radius_m = 9.0_f64.cbrt();
    let mut expected = System::new(vec![inner, merged, outer], 1.0).unwrap();
    expected.step().unwrap();
    assert_eq!(
        s.step_merging().unwrap(),
        [Merge {
            survivor: 2,
            absorbed: 0
        }]
    );
    assert_eq!(s.bodies(), expected.bodies());

    expected.step().unwrap();
    assert!(s.step_merging().unwrap().is_empty());
    assert_eq!(s.bodies(), expected.bodies());
}

#[test]
fn unresolved_second_force_evaluation_merges_before_drift() {
    // Initial local phase 0.098, drift about 8.5%, final phase above 0.1.
    let m = 0.098_f64.powi(2) * 10.0_f64.powi(3) / (2.0 * G);
    let mut s = System::new(vec![body(m, 0.0, 0.8), body(m, 10.0, 0.0)], 1.0).unwrap();
    assert_eq!(s.step(), Err(Error::CloseEncounter));
    assert_eq!(s.step_merging().unwrap().len(), 1);
    assert!((s.bodies()[0].position_m[0] - 5.0).abs() < 1e-14);
}

#[test]
fn fast_receding_and_tangential_pairs_are_rejected() {
    for velocity in [[2.0, 0.0, 0.0], [0.0, 2.0, 0.0]] {
        let mut b = body(1.0, 10.0, 0.0);
        b.velocity_m_s = velocity;
        let pair = vec![body(1.0, 0.0, 0.0), b];
        let mut s = System::new(pair.clone(), 1.0).unwrap();
        assert_eq!(s.step_merging(), Err(Error::CloseEncounter));
        assert_eq!(s.bodies(), pair);
    }
}

#[test]
fn receding_pair_after_a_merge_rolls_back_the_entire_call() {
    let bodies = vec![
        body(1.0, -5.0, 2.0),
        body(1.0, 5.0, -2.0),
        body(1.0, 25.0, 4.0),
    ];
    let mut s = System::new(bodies.clone(), 1.0).unwrap();
    assert_eq!(s.step_merging(), Err(Error::CloseEncounter));
    assert_eq!(s.bodies(), bodies);
}

#[test]
fn nonfinite_diagnostics_after_a_merge_roll_back_the_entire_call() {
    // G m_i m_j is finite for each initial pair but overflows for the remnant
    // and distant third body. The trial must fail even with finite motion.
    let bodies = vec![
        body(1e159, -5e54, 1e54),
        body(1e159, 5e54, -1e54),
        body(1.5e159, 1e57, 0.0),
    ];
    let mut s = System::new(bodies.clone(), 1.0).unwrap();
    assert_eq!(s.step_merging(), Err(Error::NumericalFailure));
    assert_eq!(s.bodies(), bodies);
}

/// TASK-0064: `set_radius` changes only that body's radius and refuses
/// invalid input without touching the system.
#[test]
fn set_radius_changes_one_radius_or_nothing() {
    let pair = vec![body(2.0, -50.0, 0.0), body(1.0, 50.0, 0.0)];
    let mut s = System::new(pair.clone(), 1.0).unwrap();
    for (i, r) in [
        (2, 1.0),
        (0, 0.0),
        (0, -1.0),
        (0, f64::NAN),
        (0, f64::INFINITY),
    ] {
        assert_eq!(s.set_radius(i, r), Err(Error::InvalidInput), "{i} {r}");
        assert_eq!(s.bodies(), pair);
    }
    s.set_radius(1, 0.25).unwrap();
    let mut expected = pair.clone();
    expected[1].radius_m = 0.25;
    assert_eq!(s.bodies(), expected);
}

const SUN_KG: f64 = 1.988_47e30;
const C: f64 = 299_792_458.0;

fn r_s(mass_kg: f64) -> f64 {
    2.0 * G * mass_kg / (C * C)
}

fn star(mass_sun: f64, radius_m: f64, x: f64, vx: f64) -> Body {
    Body {
        mass_kg: mass_sun * SUN_KG,
        radius_m,
        position_m: [x, 0.0, 0.0],
        velocity_m_s: [vx, 0.0, 0.0],
    }
}

fn relative_momentum_error(before: [f64; 3], after: [f64; 3], scale: f64) -> f64 {
    (0..3)
        .map(|k| (after[k] - before[k]).powi(2))
        .sum::<f64>()
        .sqrt()
        / scale
}

/// TASK-0068: a 10 M☉ black hole swallows a 1 M☉ star early in a 1 s step.
/// A third 1 M☉ star sits 1.0e9 m out: inside the volume-sum radius plus its
/// own (≈ 1.4e9 m from the merged centre) but far outside r_s plus its own.
/// Core sets the compact survivor's radius to r_s inside the merge, so the
/// third star is not swallowed in the same step. Unflagged, core's volume-sum
/// rule makes it a second merge (the pre-TASK-0068 behaviour).
#[test]
fn a_later_merge_in_the_same_step_sees_the_black_holes_schwarzschild_radius() {
    let r = 7.0e8;
    let bodies = vec![
        star(10.0, r_s(10.0 * SUN_KG), 0.0, 0.0),
        // Closes its 1e7 m gap at 2e7 m/s, half way through the step.
        star(1.0, r, -(r + 1.0e7), 2.0e7),
        star(1.0, r, 1.0e9, 0.0),
    ];
    let mut s = System::with_substeps(bodies.clone(), 1.0).unwrap();
    assert_eq!(s.compact(), [false; 3]);
    s.set_compact(0, true).unwrap();
    assert_eq!(s.compact(), [true, false, false]);
    let p = s.momentum();
    let (events, _) = s.step_substepped().unwrap();
    assert_eq!(
        events,
        [Merge {
            survivor: 0,
            absorbed: 1
        }]
    );
    assert_eq!(s.bodies().len(), 2);
    assert_eq!(s.compact(), [true, false]);
    let bh = s.bodies()[0];
    assert_eq!(bh.mass_kg, 11.0 * SUN_KG);
    assert_eq!(bh.radius_m, r_s(11.0 * SUN_KG));
    assert_eq!(s.bodies()[1].radius_m, r);
    let scale = 2.0e7 * SUN_KG;
    assert!(relative_momentum_error(p, s.momentum(), scale) < 1e-14);

    // Control: the same scene without the flag merges twice in one step.
    let mut plain = System::with_substeps(bodies, 1.0).unwrap();
    let (events, _) = plain.step_substepped().unwrap();
    assert_eq!(events.len(), 2, "{events:?}");
    assert_eq!(plain.bodies().len(), 1);
}

/// TASK-0068: a second merge in the same step that does reach the black hole
/// keeps the compact rule: r_s at the total mass, black hole surviving.
#[test]
fn two_black_hole_merges_in_one_step_end_at_r_s_of_the_total_mass() {
    let r = 7.0e8;
    let bodies = vec![
        star(1.0, r, -(r + 1.0e7), 2.0e7),
        star(10.0, r_s(10.0 * SUN_KG), 0.0, 0.0),
        // Reaches the black hole about 5 s in, after the first merge.
        star(2.0, r, r + 5.0e7, -2.0e7),
    ];
    let mut s = System::with_substeps(bodies, 10.0).unwrap();
    s.set_compact(1, true).unwrap();
    let p = s.momentum();
    let (events, _) = s.step_substepped().unwrap();
    assert_eq!(events.len(), 2, "{events:?}");
    assert_eq!(s.bodies().len(), 1);
    assert_eq!(s.compact(), [true]);
    assert_eq!(events[0].absorbed, 0);
    let total = 13.0 * SUN_KG;
    assert_eq!(s.bodies()[0].mass_kg, total);
    assert_eq!(s.bodies()[0].radius_m, r_s(total));
    let scale = 2.0 * 2.0e7 * SUN_KG;
    assert!(relative_momentum_error(p, s.momentum(), scale) < 1e-14);
}

/// TASK-0068: a 20 M☉ star and a 10 M☉ black hole merge head on. The black
/// hole survives (index 1, though lighter and higher-indexed), with r_s at
/// 30 M☉ and the pair's momentum.
#[test]
fn a_black_hole_survives_a_heavier_star() {
    let r = 6.0 * 6.957e8;
    let bodies = vec![
        star(20.0, r, -(r + 1.0e7), 1.0e7),
        star(10.0, r_s(10.0 * SUN_KG), 0.0, -1.0e7),
    ];
    let mut s = System::with_substeps(bodies.clone(), 1.0).unwrap();
    s.set_compact(1, true).unwrap();
    let p = s.momentum();
    let (events, _) = s.step_substepped().unwrap();
    assert_eq!(
        events,
        [Merge {
            survivor: 1,
            absorbed: 0
        }]
    );
    let merged = s.bodies()[0];
    let total = 30.0 * SUN_KG;
    assert_eq!(merged.mass_kg, total);
    assert_eq!(merged.radius_m, r_s(total));
    eprintln!("r_s(30 M_sun) = {} m", merged.radius_m);
    // 30 × 2953.3 m (r_s of 1 M☉ with this mass and G).
    assert!((merged.radius_m - 8.860e4).abs() < 10.0);
    assert_eq!(s.compact(), [true]);
    // p = (20 − 10) M☉ × 1e7 m/s; the merged body carries all of it.
    assert!(relative_momentum_error(p, s.momentum(), 3.0e8 * SUN_KG) < 1e-14);
    let v = merged.velocity_m_s[0];
    assert!((v * 30.0 / 1.0e8 - 1.0).abs() < 1e-12, "v = {v}");

    // Unflagged, the heavier star survives with the volume-sum radius.
    let mut plain = System::with_substeps(bodies, 1.0).unwrap();
    let (events, _) = plain.step_substepped().unwrap();
    assert_eq!(events[0].survivor, 0);
    assert!(plain.bodies()[0].radius_m > r);
}

/// TASK-0068: two compact bodies follow the mass rule (heavier survives,
/// radius r_s at the merged mass); `set_compact` refuses a bad index.
#[test]
fn compact_pairs_keep_the_heavier_body_and_bad_indices_are_refused() {
    let bodies = vec![
        // 1e6 m contact radii keep the final approach resolvable at h/4096;
        // the merged radius is r_s whatever the inputs were.
        star(5.0, 1.0e6, -1.0e7, 2.0e7),
        star(10.0, 1.0e6, 0.0, 0.0),
    ];
    let mut s = System::with_substeps(bodies, 1.0).unwrap();
    assert_eq!(s.set_compact(2, true), Err(Error::InvalidInput));
    assert_eq!(s.compact(), [false, false]);
    s.set_compact(0, true).unwrap();
    s.set_compact(1, true).unwrap();
    let (events, _) = s.step_substepped().unwrap();
    assert_eq!(
        events,
        [Merge {
            survivor: 1,
            absorbed: 0
        }]
    );
    assert_eq!(s.bodies()[0].radius_m, r_s(15.0 * SUN_KG));
    assert_eq!(s.compact(), [true]);
}
