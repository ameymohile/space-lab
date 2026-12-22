//! Encounter substepping fixtures. Budgets are derived in docs/SCIENCE.md.
use simulation_core::{Body, Error, Merge, StepStats, System, G, MAX_SUBSTEP_DEPTH};

const FINEST: f64 = H / (1u32 << MAX_SUBSTEP_DEPTH) as f64;

const H: f64 = 3600.0;
// Earth GM alone (DE440) and Moon GM, mean radii (JPL SSD, accessed 2026-12-22).
const EARTH_GM: f64 = 398_600.435_507e9;
const MOON_GM: f64 = 4_902.800_118e9;
const EARTH_R: f64 = 6_371_008.4;
const MOON_R: f64 = 1_737_400.0;
const RADII: f64 = EARTH_R + MOON_R;
const MU: f64 = EARTH_GM + MOON_GM;

fn body(gm: f64, radius_m: f64, position_m: [f64; 3], velocity_m_s: [f64; 3]) -> Body {
    Body {
        mass_kg: gm / G,
        radius_m,
        position_m,
        velocity_m_s,
    }
}

/// Earth at rest at the origin frame's barycenter and a Moon-like body on an inbound
/// hyperbola with speed at infinity v_inf and periapsis q, starting at distance r0.
fn flyby(q: f64, v_inf: f64, r0: f64) -> Vec<Body> {
    let at_q = (v_inf * v_inf + 2.0 * MU / q).sqrt();
    let speed = (v_inf * v_inf + 2.0 * MU / r0).sqrt();
    let tangential = q * at_q / r0;
    let radial = -(speed * speed - tangential * tangential).sqrt();
    two_body([r0, 0.0, 0.0], [radial, tangential, 0.0])
}

/// Split relative state about a barycenter at rest at the origin.
fn two_body(d: [f64; 3], v: [f64; 3]) -> Vec<Body> {
    let (fe, fm) = (MOON_GM / MU, EARTH_GM / MU);
    vec![
        body(EARTH_GM, EARTH_R, d.map(|x| -fe * x), v.map(|x| -fe * x)),
        body(MOON_GM, MOON_R, d.map(|x| fm * x), v.map(|x| fm * x)),
    ]
}

fn separation(s: &System) -> f64 {
    let [a, b] = [s.bodies()[0].position_m, s.bodies()[1].position_m];
    (0..3).map(|k| (a[k] - b[k]).powi(2)).sum::<f64>().sqrt()
}

fn relative_l_error(s: &System, l0: [f64; 3]) -> f64 {
    let l = s.angular_momentum();
    let scale = l0.iter().map(|x| x * x).sum::<f64>().sqrt();
    (0..3).map(|k| (l[k] - l0[k]).powi(2)).sum::<f64>().sqrt() / scale
}

fn receding(s: &System) -> bool {
    let [a, b] = [s.bodies()[0], s.bodies()[1]];
    (0..3)
        .map(|k| (b.position_m[k] - a.position_m[k]) * (b.velocity_m_s[k] - a.velocity_m_s[k]))
        .sum::<f64>()
        > 0.0
}

struct Encounter {
    system: System,
    merges: Vec<Merge>,
    worst: StepStats,
    peak_energy_error: f64,
    peak_l_error: f64,
}

/// Step until the pair merges or recedes past r0 again. Energy is relative to E0.
fn encounter(bodies: Vec<Body>, r0: f64) -> Encounter {
    let mut system = System::new(bodies, H).unwrap();
    let (e0, l0) = (system.energy_j(), system.angular_momentum());
    let mut worst = StepStats {
        substeps: 0,
        min_substep_s: H,
    };
    let (mut peak_energy_error, mut peak_l_error) = (0.0_f64, 0.0_f64);
    for _ in 0..1000 {
        let (merges, stats) = system.step_substepped().unwrap();
        if stats.substeps > worst.substeps {
            worst.substeps = stats.substeps;
        }
        worst.min_substep_s = worst.min_substep_s.min(stats.min_substep_s);
        if !merges.is_empty() {
            return Encounter {
                system,
                merges,
                worst,
                peak_energy_error,
                peak_l_error,
            };
        }
        peak_energy_error = peak_energy_error.max((system.energy_j() / e0 - 1.0).abs());
        peak_l_error = peak_l_error.max(relative_l_error(&system, l0));
        if receding(&system) && separation(&system) > r0 {
            return Encounter {
                system,
                merges,
                worst,
                peak_energy_error,
                peak_l_error,
            };
        }
    }
    panic!("encounter did not finish within 1000 steps");
}

const R0: f64 = 60.0 * RADII;
const V_INF: f64 = 5_000.0;

#[test]
fn near_miss_resolves_without_merging_and_bounds_energy_error() {
    for factor in [1.01, 1.001] {
        let bodies = flyby(factor * RADII, V_INF, R0);
        let e0 = System::new(bodies.clone(), H).unwrap().energy_j();

        // The v2 guard merges this miss about 23 radii sums apart.
        let mut old = System::new(bodies.clone(), H).unwrap();
        let first_merge = (0..100).find(|_| !old.step_merging().unwrap().is_empty());
        assert_eq!(first_merge, Some(16));

        let run = encounter(bodies, R0);
        assert!(
            run.merges.is_empty(),
            "periapsis {factor} radii sums merged"
        );
        assert_eq!(run.system.bodies().len(), 2);
        // Resolved by the local-phase and travel guards well above h/4096.
        assert!(run.worst.substeps > 1 && run.worst.substeps <= 64);
        assert!(run.worst.min_substep_s > FINEST);
        let final_error = (run.system.energy_j() / e0 - 1.0).abs();
        assert!(run.peak_energy_error < 1e-2, "{}", run.peak_energy_error);
        assert!(final_error < 2e-3, "{final_error}");
        assert!(run.peak_l_error < 1e-12, "{}", run.peak_l_error);
    }
}

#[test]
fn graze_merges_only_at_the_finest_substep() {
    for factor in [0.999, 0.9] {
        let bodies = flyby(factor * RADII, V_INF, R0);
        let p0 = System::new(bodies.clone(), H).unwrap().momentum();
        let run = encounter(bodies.clone(), R0);
        assert_eq!(
            run.merges,
            [Merge {
                survivor: 0,
                absorbed: 1
            }]
        );
        assert_eq!(run.worst.min_substep_s, FINEST);
        let remnant = run.system.bodies()[0];
        assert_eq!(remnant.mass_kg, bodies[0].mass_kg + bodies[1].mass_kg);
        let scale = bodies[1].mass_kg * V_INF;
        let p = run.system.momentum();
        assert!((0..3).all(|k| (p[k] - p0[k]).abs() < 1e-9 * scale));
        assert!(
            (remnant.radius_m.powi(3) / (EARTH_R.powi(3) + MOON_R.powi(3)) - 1.0).abs() < 1e-14
        );
        assert_eq!(
            run.system.clone().step_substepped(),
            Err(Error::InvalidInput)
        );
    }
}

#[test]
fn tight_moon_orbit_runs_through_exact_quarter_steps() {
    // Ten times closer than the Moon: local phase 0.30 at h, 0.076 at h/4.
    let r = 38_440_000.0;
    let bodies = two_body([r, 0.0, 0.0], [0.0, (MU / r).sqrt(), 0.0]);
    assert_eq!(
        System::new(bodies.clone(), H).unwrap_err(),
        Error::CloseEncounter
    );
    let mut fixed = System::with_substeps(bodies.clone(), H).unwrap();
    assert_eq!(fixed.step(), Err(Error::CloseEncounter));
    assert_eq!(fixed.step_merging(), Err(Error::CloseEncounter));
    // Construct at the quarter step and compare with the same arithmetic.
    let mut quarter = System::new(bodies.clone(), H / 4.0).unwrap();
    let mut s = System::with_substeps(bodies, H).unwrap();
    let e0 = s.energy_j();
    // About ten revolutions of 20.7 h.
    for _ in 0..207 {
        let (merges, stats) = s.step_substepped().unwrap();
        assert!(merges.is_empty());
        assert_eq!(
            stats,
            StepStats {
                substeps: 4,
                min_substep_s: H / 4.0
            }
        );
        for _ in 0..4 {
            quarter.step().unwrap();
        }
        assert_eq!(s.bodies(), quarter.bodies());
    }
    assert!((s.energy_j() / e0 - 1.0).abs() < 1e-3);
}

/// Equal-mass circular binary whose local phase is `phase` at h/4096.
fn binary_at_finest_phase(phase: f64) -> Vec<Body> {
    let (r, omega) = (1e4_f64, phase / FINEST);
    let gm = omega * omega * r.powi(3) / 2.0;
    let v = omega * r / 2.0;
    vec![
        body(gm, 1.0, [-r / 2.0, 0.0, 0.0], [0.0, -v, 0.0]),
        body(gm, 1.0, [r / 2.0, 0.0, 0.0], [0.0, v, 0.0]),
    ]
}

#[test]
fn worst_case_is_bounded_by_the_finest_substep() {
    // Phase 0.09 at h/4096 and 0.18 at h/2048: every substep sits at full depth.
    let mut s = System::with_substeps(binary_at_finest_phase(0.09), H).unwrap();
    let e0 = s.energy_j();
    for _ in 0..4 {
        let (merges, stats) = s.step_substepped().unwrap();
        assert!(merges.is_empty());
        assert_eq!(
            stats,
            StepStats {
                substeps: 1 << MAX_SUBSTEP_DEPTH,
                min_substep_s: FINEST
            }
        );
    }
    // Fixed-step Verlet at q = 0.09 rad per substep, about 9 revolutions.
    assert!((s.energy_j() / e0 - 1.0).abs() < 0.09 * 0.09);
}

#[test]
fn unresolved_at_the_finest_substep_rolls_back() {
    assert_eq!(
        System::with_substeps(binary_at_finest_phase(0.2), H).unwrap_err(),
        Error::CloseEncounter
    );
    // Starts at apoapsis with phase 0.0095 at h/4096. Periapsis, ten times
    // closer and about 135 finest substeps later, needs phase 0.3.
    let (rp, ra) = (1e3_f64, 1e4_f64);
    let gm = (0.3 / FINEST).powi(2) * rp.powi(3);
    let (a, e) = ((rp + ra) / 2.0, (ra - rp) / (ra + rp));
    let v = (gm * (1.0 - e) / (a * (1.0 + e))).sqrt();
    let bodies = vec![
        body(gm / 2.0, 1.0, [-ra / 2.0, 0.0, 0.0], [0.0, -v / 2.0, 0.0]),
        body(gm / 2.0, 1.0, [ra / 2.0, 0.0, 0.0], [0.0, v / 2.0, 0.0]),
    ];
    let mut s = System::with_substeps(bodies.clone(), H).unwrap();
    assert_eq!(s.step_substepped(), Err(Error::CloseEncounter));
    assert_eq!(s.bodies(), bodies);
}

fn small(mass_kg: f64, x: f64, vx: f64) -> Body {
    Body {
        mass_kg,
        radius_m: 1.0,
        position_m: [x, 0.0, 0.0],
        velocity_m_s: [vx, 0.0, 0.0],
    }
}

#[test]
fn final_remnant_drifts_to_the_end_of_the_interval() {
    // Gap 8 m closing at 6 m/s: contact at 4/3 s inside a 2 s interval.
    let pair = vec![small(2.0, -5.0, 4.0), small(2.0, 5.0, -2.0)];
    let mut s = System::new(pair.clone(), 2.0).unwrap();
    let p = s.momentum();
    let (merges, stats) = s.step_substepped().unwrap();
    assert_eq!(
        merges,
        [Merge {
            survivor: 0,
            absorbed: 1
        }]
    );
    assert_eq!(stats.min_substep_s, 2.0 / 4096.0);
    let remnant = s.bodies()[0];
    assert_eq!(remnant.mass_kg, 4.0);
    // Barycenter starts at 0 and moves at 1 m/s for exactly 2 s.
    assert!((remnant.position_m[0] - 2.0).abs() < 1e-12);
    assert!((s.momentum()[0] - p[0]).abs() < 1e-12);
    assert_eq!(s.step_substepped(), Err(Error::InvalidInput));
    assert_eq!(s.step(), Err(Error::InvalidInput));
    assert_eq!(s.bodies(), [remnant]);
}

#[test]
fn overlap_after_a_merge_cascades_at_substep_resolution() {
    // The pair touches at 0.1 s. Their remnant then overlaps the third sphere.
    let mut third = small(4.0, 0.0, 0.0);
    third.position_m[1] = 1.9;
    third.velocity_m_s[1] = 1.0;
    let bodies = vec![small(1.0, -1.1, 1.0), small(1.0, 1.1, -1.0), third];
    let mut s = System::new(bodies, 1.0).unwrap();
    let p = s.momentum();
    let (merges, _) = s.step_substepped().unwrap();
    assert_eq!(
        merges,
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
    assert_eq!(s.bodies()[0].mass_kg, 6.0);
    assert!((0..3).all(|k| (s.momentum()[k] - p[k]).abs() < 1e-12));
}

#[test]
fn receding_fast_pair_is_resolved_instead_of_rejected() {
    let mut b = small(1.0, 10.0, 2.0);
    b.velocity_m_s = [2.0, 0.0, 0.0];
    let mut s = System::new(vec![small(1.0, 0.0, 0.0), b], 1.0).unwrap();
    assert_eq!(s.clone().step_merging(), Err(Error::CloseEncounter));
    let (merges, stats) = s.step_substepped().unwrap();
    assert!(merges.is_empty());
    assert_eq!(stats.substeps, 2);
    assert!((s.bodies()[1].position_m[0] - 12.0).abs() < 1e-9);
}
