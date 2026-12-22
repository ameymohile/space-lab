//! TASK-0036 special relativity. Reference values and sources are in
//! docs/models/RELATIVITY.md, "Validation".
use relativity::Classification::EstablishedTheory;
use relativity::*;

fn close(actual: f64, reference: f64, relative: f64) {
    assert!(
        (actual / reference - 1.0).abs() <= relative,
        "got {actual}, expected {reference} within {relative} relative"
    );
}

fn norm(v: [f64; 3]) -> f64 {
    (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]).sqrt()
}

/// Deterministic xorshift64* in [0, 1); no crate.
struct Rng(u64);
impl Rng {
    fn next(&mut self) -> f64 {
        self.0 ^= self.0 >> 12;
        self.0 ^= self.0 << 25;
        self.0 ^= self.0 >> 27;
        (self.0.wrapping_mul(0x2545_F491_4F6C_DD1D) >> 11) as f64 / (1u64 << 53) as f64
    }
    fn signed(&mut self) -> f64 {
        2.0 * self.next() - 1.0
    }
    /// Uniform direction times a speed up to `max` (rejection sampled).
    fn beta(&mut self, max: f64) -> [f64; 3] {
        loop {
            let v = [self.signed(), self.signed(), self.signed()];
            let n = norm(v);
            if n > 1e-3 && n <= 1.0 {
                let s = max * self.next();
                return v.map(|c| c / n * s);
            }
        }
    }
}

#[test]
fn lorentz_factor_matches_exact_rational_cases() {
    // Pythagorean triples give exact γ: β = 3/5 → 5/4, 4/5 → 5/3, 12/13 → 13/5.
    for (beta, gamma) in [(0.6, 1.25), (0.8, 5.0 / 3.0), (12.0 / 13.0, 13.0 / 5.0)] {
        let g = lorentz_factor(beta).unwrap();
        close(g.value, gamma, 1e-15);
        assert_eq!(g.classification(), EstablishedTheory);
        close(lorentz_factor(-beta).unwrap().value, gamma, 1e-15);
    }
    assert_eq!(lorentz_factor(0.0).unwrap().value, 1.0);
    // Precision near β → 1: 1 − β = 1e-12 gives γ ≈ 1/√(2e-12).
    close(
        lorentz_factor(1.0 - 1e-12).unwrap().value,
        1.0 / (2e-12f64).sqrt(),
        1e-4,
    );
}

#[test]
fn muon_lifetime_dilates_by_gamma() {
    // Muon mean lifetime at rest 2.1969811e-6 s (Wikipedia "Muon", PDG value).
    let tau = 2.196_981_1e-6;
    // At β = 0.8 (γ = 5/3) the lab lifetime is 3.6616352e-6 s and the mean
    // decay length γβcτ = (4/3) c τ ≈ 878.2 m instead of cτ ≈ 658.6 m.
    let t = dilated_time_s(tau, 0.8).unwrap().value;
    close(t, tau * 5.0 / 3.0, 1e-15);
    close(t * 0.8 * C_M_S, 4.0 / 3.0 * C_M_S * tau, 1e-15);
    close(4.0 / 3.0 * C_M_S * tau, 878.2, 1e-4);
    // In the muon frame the same path is contracted by 1/γ.
    let l = contracted_length_m(878.2, 0.8).unwrap().value;
    close(l, 878.2 * 0.6, 1e-15);
}

#[test]
fn doppler_reduces_to_longitudinal_and_transverse_forms() {
    for beta in [1e-6f64, 0.1, 0.5, 0.9, 0.999] {
        let along = ((1.0 + beta) / (1.0 - beta)).sqrt();
        close(doppler_factor(beta, 1.0).unwrap().value, along, 1e-14);
        close(
            doppler_factor(beta, -1.0).unwrap().value,
            1.0 / along,
            1e-14,
        );
        let gamma = lorentz_factor(beta).unwrap().value;
        close(doppler_factor(beta, 0.0).unwrap().value, 1.0 / gamma, 1e-15);
    }
}

#[test]
fn aberration_has_the_classical_limit_and_beams_forward() {
    // Small β: θ − θ′ ≈ β sin θ (Bradley's classical aberration), with an
    // O(β²) remainder.
    let beta = 1e-4;
    for theta in [0.3f64, 1.0, std::f64::consts::FRAC_PI_2, 2.5] {
        let c = aberration_cos(beta, theta.cos()).unwrap().value;
        let shift = theta - c.acos();
        assert!(
            (shift - beta * theta.sin()).abs() < beta * beta,
            "θ = {theta}"
        );
    }
    // β → 1: everything except the point straight behind crowds towards the
    // apex. A source at θ = 90° appears at cos θ′ = β, i.e. θ′ ≈ 1/γ.
    let beta = 1.0 - 1e-8;
    let gamma = lorentz_factor(beta).unwrap().value;
    close(
        aberration_cos(beta, 0.0).unwrap().value.acos(),
        1.0 / gamma,
        1e-6,
    );
    assert!(aberration_cos(beta, -0.99).unwrap().value > 0.99);
    assert_eq!(aberration_cos(beta, -1.0).unwrap().value, -1.0);
    // The rest-frame / observer-frame relation is invertible: −β undoes it.
    for c in [-0.9, -0.2, 0.0, 0.4, 0.95] {
        let forward = aberration_cos(0.7, c).unwrap().value;
        close(
            aberration_cos(-0.7, forward).unwrap().value + 2.0,
            c + 2.0,
            1e-15,
        );
    }
}

#[test]
fn boost_composition_equals_velocity_addition() {
    let mut rng = Rng(0x5EED_0036);
    for _ in 0..1000 {
        let frame = rng.beta(0.999);
        let body = rng.beta(0.999);
        // 4-velocity of the body in S′, taken to S by the inverse boost.
        let g = 1.0 / (1.0 - norm(body).powi(2)).sqrt();
        let u_prime = FourVector::new(g, body.map(|c| g * c));
        let u = boost(frame.map(|c| -c), u_prime).unwrap().value;
        let from_boost = u.x.map(|c| c / u.t);
        let added = add_velocities(frame, body).unwrap().value;
        for i in 0..3 {
            assert!(
                (from_boost[i] - added[i]).abs() < 1e-12,
                "{from_boost:?} {added:?}"
            );
        }
        assert!(norm(added) < 1.0);
    }
    // Collinear case: (u + v)/(1 + uv).
    let w = add_velocities([0.5, 0.0, 0.0], [0.5, 0.0, 0.0])
        .unwrap()
        .value;
    close(w[0], 0.8, 1e-15);
}

#[test]
fn interval_is_invariant_under_random_boosts() {
    let mut rng = Rng(42);
    for _ in 0..1000 {
        let beta = rng.beta(0.99);
        let event = FourVector::new(
            1e3 * rng.signed(),
            [1e3 * rng.signed(), 1e3 * rng.signed(), 1e3 * rng.signed()],
        );
        let s = interval(event).unwrap().value;
        let moved = boost(beta, event).unwrap().value;
        let s2 = interval(moved).unwrap().value;
        // Absolute tolerance scales with the largest squared component
        // (cancellation between t² and |x|²) times γ² growth.
        let scale = moved.t * moved.t + event.t * event.t + 3e6;
        assert!((s2 - s).abs() <= 1e-13 * scale, "{s} vs {s2}");
        // Round trip.
        let back = boost(beta.map(|c| -c), moved).unwrap().value;
        assert!((back.t - event.t).abs() < 1e-9);
        for i in 0..3 {
            assert!((back.x[i] - event.x[i]).abs() < 1e-9);
        }
    }
    // Null stays null.
    let light = FourVector::new(1.0, [0.6, 0.0, 0.8]);
    let moved = boost([0.0, 0.9, 0.0], light).unwrap().value;
    assert!(interval(moved).unwrap().value.abs() < 1e-14);
}

#[test]
fn boost_along_x_matches_the_textbook_form() {
    // t′ = γ(t − βx), x′ = γ(x − βt), transverse unchanged.
    let e = FourVector::new(2.0, [1.0, 3.0, -4.0]);
    let b = boost([0.6, 0.0, 0.0], e).unwrap().value;
    close(b.t, 1.25 * (2.0 - 0.6), 1e-15);
    close(b.x[0], 1.25 * (1.0 - 1.2), 1e-14);
    assert_eq!((b.x[1], b.x[2]), (3.0, -4.0));
}

#[test]
fn sky_map_agrees_with_scalar_aberration_doppler_and_beaming() {
    let mut rng = Rng(7);
    for _ in 0..500 {
        let beta = rng.beta(0.99);
        let speed = norm(beta);
        let n = rng.beta(1.0);
        let p = sky_map(beta, n, 5e14).unwrap();
        assert_eq!(p.classification(), EstablishedTheory);
        let p = p.value;
        close(norm(p.direction), 1.0, 1e-15);
        let cos_rest = (n[0] * beta[0] + n[1] * beta[1] + n[2] * beta[2]) / (norm(n) * speed);
        let cos_obs =
            (p.direction[0] * beta[0] + p.direction[1] * beta[1] + p.direction[2] * beta[2])
                / speed;
        let expected = aberration_cos(speed, cos_rest.clamp(-1.0, 1.0))
            .unwrap()
            .value;
        assert!((cos_obs - expected).abs() < 1e-12);
        // Frequency ratio equals the Doppler factor written with the
        // observer-frame angle (the source "approaches" along −β).
        let d = doppler_factor(speed, cos_obs.clamp(-1.0, 1.0))
            .unwrap()
            .value;
        close(p.frequency_ratio, d, 1e-11);
        close(p.observed_frequency_hz, 5e14 * d, 1e-11);
        close(
            p.specific_intensity_ratio,
            beaming_ratio(d, Intensity::Specific).unwrap().value,
            1e-10,
        );
        close(
            p.bolometric_intensity_ratio,
            beaming_ratio(d, Intensity::Bolometric).unwrap().value,
            1e-10,
        );
    }
    // Head-on: no direction change, blueshift √((1+β)/(1−β)).
    let p = sky_map([0.0, 0.0, 0.6], [0.0, 0.0, 2.0], 1.0)
        .unwrap()
        .value;
    assert_eq!(p.direction, [0.0, 0.0, 1.0]);
    close(p.frequency_ratio, 2.0, 1e-15);
    close(p.bolometric_intensity_ratio, 16.0, 1e-14);
    close(p.specific_intensity_ratio, 8.0, 1e-14);
}

#[test]
fn invalid_input_is_refused_without_panicking() {
    use Error::InvalidInput;
    for b in [1.0, -1.0, 1.5, f64::NAN, f64::INFINITY] {
        assert_eq!(lorentz_factor(b), Err(InvalidInput));
        assert_eq!(doppler_factor(b, 0.0), Err(InvalidInput));
        assert_eq!(aberration_cos(b, 0.0), Err(InvalidInput));
        assert_eq!(dilated_time_s(1.0, b), Err(InvalidInput));
        assert_eq!(contracted_length_m(1.0, b), Err(InvalidInput));
    }
    assert_eq!(doppler_factor(0.5, 1.01), Err(InvalidInput));
    assert_eq!(aberration_cos(0.5, f64::NAN), Err(InvalidInput));
    let e = FourVector::new(0.0, [0.0; 3]);
    assert_eq!(boost([0.6, 0.8, 0.0], e), Err(InvalidInput));
    assert_eq!(boost([f64::NAN, 0.0, 0.0], e), Err(InvalidInput));
    assert_eq!(
        boost([0.1, 0.0, 0.0], FourVector::new(f64::NAN, [0.0; 3])),
        Err(InvalidInput)
    );
    assert_eq!(
        interval(FourVector::new(f64::INFINITY, [0.0; 3])),
        Err(InvalidInput)
    );
    assert_eq!(add_velocities([1.0, 0.0, 0.0], [0.0; 3]), Err(InvalidInput));
    assert_eq!(
        add_velocities([0.0; 3], [0.0, 0.0, -1.0]),
        Err(InvalidInput)
    );
    assert_eq!(beaming_ratio(0.0, Intensity::Specific), Err(InvalidInput));
    assert_eq!(
        beaming_ratio(-1.0, Intensity::Bolometric),
        Err(InvalidInput)
    );
    assert_eq!(sky_map([0.0; 3], [0.0; 3], 1.0), Err(InvalidInput));
    assert_eq!(sky_map([0.0; 3], [1.0, 0.0, 0.0], 0.0), Err(InvalidInput));
    assert_eq!(
        sky_map([0.0, 1.0, 0.0], [1.0, 0.0, 0.0], 1.0),
        Err(InvalidInput)
    );
}
