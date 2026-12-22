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
