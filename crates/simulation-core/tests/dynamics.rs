//! Regression budgets and derivations are in docs/SCIENCE.md.
use simulation_core::{Body, Error, System, G};
use std::f64::consts::TAU;

const MU: f64 = 1e14;
const A: f64 = 1e8;
const MASS: f64 = MU / (2.0 * G);
const STEPS: usize = 4096;

fn orbit(e: f64) -> Vec<Body> {
    let r = A * (1.0 - e);
    let v = (MU * (1.0 + e) / r).sqrt();
    [-0.5, 0.5]
        .map(|k| Body {
            mass_kg: MASS,
            radius_m: 1e5,
            position_m: [k * r, 0.0, 0.0],
            velocity_m_s: [0.0, k * v, 0.0],
        })
        .to_vec()
}

fn period() -> f64 {
    TAU * (A.powi(3) / MU).sqrt()
}

fn distance(a: [f64; 3], b: [f64; 3]) -> f64 {
    a.into_iter()
        .zip(b)
        .map(|(x, y)| (x - y).powi(2))
        .sum::<f64>()
        .sqrt()
}

fn orbit_error(e: f64, n: usize, factor: f64) -> f64 {
    let mut system = System::new(orbit(e), period() / n as f64).unwrap();
    let q2 = (TAU / n as f64).powi(2);
    let energy = system.energy_j();
    let start = system.bodies()[1].position_m;
    for k in 1..=n {
        system.step().unwrap();
        let drift = (system.energy_j() / energy - 1.0).abs();
        assert!(drift < 4.0 * q2, "step {k}: energy drift {drift}");
        if k == n / 2 {
            let apoapsis = [-A * (1.0 + e) / 2.0, 0.0, 0.0];
            assert!(distance(system.bodies()[1].position_m, apoapsis) < factor * q2 * A / 2.0);
        }
    }
    let error = distance(system.bodies()[1].position_m, start) / (A / 2.0);
    assert!(error < factor * q2, "period residual {error}");
    error
}

#[test]
fn circular_period_and_convergence() {
    let ratio = orbit_error(0.0, STEPS / 2, 4.0) / orbit_error(0.0, STEPS, 4.0);
    assert!((3.8..4.2).contains(&ratio), "{ratio}");
}

#[test]
fn elliptical_period_and_convergence() {
    let ratio = orbit_error(0.3, STEPS / 2, 32.0) / orbit_error(0.3, STEPS, 32.0);
    assert!((3.8..4.2).contains(&ratio), "{ratio}");
}

#[test]
fn eccentric_positions_follow_keplers_equation() {
    let e = 0.3;
    let q = TAU / STEPS as f64;
    let mut system = System::new(orbit(e), period() / STEPS as f64).unwrap();
    for step in 1..=STEPS {
        system.step().unwrap();
        if step % (STEPS / 16) != 0 {
            continue;
        }
        // Solve E - e sin(E) = M in radians from the elapsed time alone.
        let mean = step as f64 * q;
        let mut anomaly = mean;
        for _ in 0..8 {
            anomaly -= (anomaly - e * anomaly.sin() - mean) / (1.0 - e * anomaly.cos());
        }
        assert!((anomaly - e * anomaly.sin() - mean).abs() < 1e-14);
        let relative = [
            A * (anomaly.cos() - e),
            A * (1.0 - e * e).sqrt() * anomaly.sin(),
            0.0,
        ];
        for (body, scale) in system.bodies().iter().zip([-0.5, 0.5]) {
            let error = distance(body.position_m, relative.map(|x| x * scale));
            assert!(error < 32.0 * q * q * A / 2.0, "step {step}: {error} m");
        }
    }
}

#[test]
fn acceleration_from_rest_matches_inverse_square() {
    for separation in [A, 2.0 * A] {
        let mut pair = orbit(0.0);
        pair[0].position_m = [0.0; 3];
        pair[1].position_m = [0.0, 0.0, separation];
        pair[0].velocity_m_s = [0.0; 3];
        pair[1].velocity_m_s = [0.0; 3];
        pair[1].mass_kg *= 2.0;
        let mut s = System::new(pair, 1.0).unwrap();
        s.step().unwrap();
        let expected = MU / separation.powi(2);
        assert!((s.bodies()[0].velocity_m_s[2] / expected - 1.0).abs() < 1e-8);
        assert!((s.bodies()[1].velocity_m_s[2] / expected + 0.5).abs() < 1e-8);
    }
}

#[test]
fn escape_speed_separates_bound_and_unbound_orbits() {
    for multiplier in [0.99, 1.0, 1.01] {
        let mut pair = orbit(0.0);
        let relative = multiplier * (2.0 * MU / A).sqrt();
        pair[0].velocity_m_s[1] = -relative / 2.0;
        pair[1].velocity_m_s[1] = relative / 2.0;
        let s = System::new(pair, 1.0).unwrap();
        let ratio = s.energy_j() / (MASS * relative.powi(2) / 4.0);
        if multiplier == 1.0 {
            assert!(ratio.abs() < 1e-14);
        } else {
            assert_eq!(ratio.signum(), (multiplier - 1.0).signum());
        }
    }
}

fn center(s: &System) -> [f64; 3] {
    let total: f64 = s.bodies().iter().map(|b| b.mass_kg).sum();
    std::array::from_fn(|i| {
        s.bodies()
            .iter()
            .map(|b| b.mass_kg * b.position_m[i])
            .sum::<f64>()
            / total
    })
}

#[test]
fn three_bodies_conserve_momenta_and_barycenter_motion() {
    let mut bodies = orbit(0.3);
    bodies.push(Body {
        mass_kg: MASS / 10.0,
        radius_m: 1e5,
        position_m: [A, A, 3.0 * A],
        velocity_m_s: [300.0, -350.0, 100.0],
    });
    let mut s = System::new(bodies, period() / STEPS as f64).unwrap();
    let p = s.momentum();
    let l = s.angular_momentum();
    let c = center(&s);
    assert_eq!(p, [300.0, -350.0, 100.0].map(|v| MASS / 10.0 * v));
    assert!(l[0] > 0.0 && l[1] > 0.0 && l[2] > 0.0);
    for _ in 0..STEPS {
        s.step().unwrap();
    }
    let expected = std::array::from_fn(|i| c[i] + period() * p[i] / (2.1 * MASS));
    assert!(distance(center(&s), expected) / A < 1e-11);
    assert!(distance(s.angular_momentum(), l) / distance(l, [0.0; 3]) < 1e-11);
    assert!(distance(s.momentum(), p) / (MASS * (MU / A).sqrt()) < 1e-11);
}

#[test]
fn errors_have_messages_through_the_standard_error_trait() {
    for error in [
        Error::InvalidInput,
        Error::CloseEncounter,
        Error::NumericalFailure,
    ] {
        let cause: &dyn std::error::Error = &error;
        assert!(!cause.to_string().is_empty());
    }
}

#[test]
fn invalid_inputs_and_overflow_are_rejected() {
    for h in [0.0, -1.0, f64::NAN, f64::INFINITY] {
        assert_eq!(System::new(orbit(0.0), h).unwrap_err(), Error::InvalidInput);
    }
    for count in [0, 1, 17] {
        assert_eq!(
            System::new(vec![orbit(0.0)[0]; count], 1.0).unwrap_err(),
            Error::InvalidInput
        );
    }
    let valid = orbit(0.0)[0];
    for bad in [
        Body {
            mass_kg: -1.0,
            ..valid
        },
        Body {
            radius_m: 0.0,
            ..valid
        },
        Body {
            position_m: [f64::INFINITY; 3],
            ..valid
        },
        Body {
            velocity_m_s: [f64::NAN; 3],
            ..valid
        },
    ] {
        assert_eq!(
            System::new(vec![bad, orbit(0.0)[1]], 1.0).unwrap_err(),
            Error::InvalidInput
        );
    }
    let mut pair = orbit(0.0);
    pair[0].velocity_m_s[0] = f64::MAX;
    assert_eq!(System::new(pair, 1.0).unwrap_err(), Error::NumericalFailure);
}

#[test]
fn contact_and_excessive_timestep_are_rejected() {
    let mut pair = orbit(0.0);
    pair[0].radius_m = A / 2.0;
    pair[1].radius_m = A / 2.0;
    assert_eq!(System::new(pair, 1.0).unwrap_err(), Error::CloseEncounter);
    assert_eq!(
        System::new(orbit(0.0), period()).unwrap_err(),
        Error::CloseEncounter
    );
}

#[test]
fn unresolved_drift_never_commits_even_if_endpoint_would_clear() {
    for travel in [0.05 * A, 2.0 * A] {
        let mut pair = orbit(0.0);
        if travel < A {
            pair[0].radius_m = 0.48 * A;
            pair[1].radius_m = 0.48 * A;
        }
        pair[0].velocity_m_s = [travel, 0.0, 0.0];
        pair[1].velocity_m_s = [0.0; 3];
        let mut s = System::new(pair.clone(), 1.0).unwrap();
        assert_eq!(s.step(), Err(Error::CloseEncounter));
        assert_eq!(s.bodies(), pair);
    }
}

#[test]
fn failed_second_force_evaluation_rolls_back_the_drift() {
    let mut pair = orbit(0.0);
    pair[0].velocity_m_s = [400.0, 0.0, 0.0];
    pair[1].velocity_m_s = [-400.0, 0.0, 0.0];
    // Initial local phase is 0.098. Closing by 8.3% pushes it above 0.1.
    let mut s = System::new(pair.clone(), 9800.0).unwrap();
    assert_eq!(s.step(), Err(Error::CloseEncounter));
    assert_eq!(s.bodies(), pair);
}
