//! Synthetic wasm-v1 initial conditions. Numerical budgets are in docs/SCIENCE.md.
use simulation_core::{Body, StepStats, System, G};

const H: f64 = 3600.0;
const HOURS_PER_YEAR: usize = 8766; // Julian year
const N: usize = 5;
const NAMES: [&str; N] = ["Sun", "Mercury", "Venus", "Earth", "Mars"];

// JPL SSD, accessed 2026-12-22. DE440 GM in SI (planet entries × 1e9,
// Earth alone, Mars system), AU and Julian year: https://ssd.jpl.nasa.gov/astro_par.html
const GM: [f64; N] = [
    1.327_124_400_412_794_2e20,
    22031.868551e9,
    324858.592000e9,
    398600.435507e9,
    42828.375816e9,
];
const AU: f64 = 149_597_870_700.0;
// J2000 a in au, Table 1 (EM Bary as Earth distance proxy):
// https://ssd.jpl.nasa.gov/planets/approx_pos.html
const AXES_AU: [f64; N] = [0.0, 0.38709927, 0.72333566, 1.00000261, 1.52371034];
// IAU 2015 B3 nominal Sun and JPL mean planetary radii (km × 1000):
// https://ssd.jpl.nasa.gov/planets/phys_par.html
const RADII_M: [f64; N] = [
    695_700_000.0,
    2_439_400.0,
    6_051_800.0,
    6_371_008.4,
    3_389_500.0,
];

fn inner_system() -> [Body; N] {
    let mut bodies = std::array::from_fn(|i| {
        let r = AXES_AU[i] * AU;
        let speed = if i == 0 {
            0.0
        } else {
            ((GM[0] + GM[i]) / r).sqrt()
        };
        let (sin, cos) = (i as f64 * 2.399963).sin_cos();
        Body {
            mass_kg: GM[i] / G,
            radius_m: RADII_M[i],
            position_m: [r * cos, r * sin, 0.0],
            velocity_m_s: [-speed * sin, speed * cos, 0.0],
        }
    });
    let total: f64 = bodies.iter().map(|b| b.mass_kg).sum();
    for axis in 0..2 {
        let center = bodies
            .iter()
            .map(|b| b.mass_kg * b.position_m[axis])
            .sum::<f64>()
            / total;
        let bulk = bodies
            .iter()
            .map(|b| b.mass_kg * b.velocity_m_s[axis])
            .sum::<f64>()
            / total;
        for b in &mut bodies {
            b.position_m[axis] -= center;
            b.velocity_m_s[axis] -= bulk;
        }
    }
    bodies
}

#[test]
#[ignore = "8,766,000 steps, run with cargo test --release -- --ignored --nocapture"]
fn millennium_energy_stays_bounded() {
    let mut system = System::new(inner_system().to_vec(), H).unwrap();
    let initial = system.energy_j();
    let mut means = [0.0; 10];
    let mut drift = 0.0;
    for (i, mean) in means.iter_mut().enumerate() {
        let mut peak = 0.0_f64;
        for _ in 0..100 * HOURS_PER_YEAR {
            system.step().unwrap();
            drift = (system.energy_j() - initial) / initial.abs();
            peak = peak.max(drift.abs());
            *mean += drift;
        }
        *mean /= (100 * HOURS_PER_YEAR) as f64;
        println!("century {}: peak {peak:.6e}, mean {mean:.6e}", i + 1);
        assert!(peak < 1e-10, "century {}: peak {peak}", i + 1);
    }
    // Fit the signed century means against time in millennia centered at year 500.
    let mut covariance = 0.0;
    let mut variance = 0.0;
    for (i, mean) in means.iter().enumerate() {
        let t = (i as f64 + 0.5) / means.len() as f64 - 0.5;
        covariance += t * mean;
        variance += t * t;
    }
    let trend = covariance / variance;
    println!("final {drift:.6e}, fitted change per millennium {trend:.6e}");
    assert!(trend.abs() < 1e-12, "trend {trend}");
}

// Planar [x, y, vx, vy]. Sum the field of all sources at each target
// independently of the core's pair loop, using published GM directly.
type State = [[f64; 4]; N];

fn derivative(state: &State) -> State {
    std::array::from_fn(|i| {
        let [x, y, vx, vy] = state[i];
        let (mut ax, mut ay) = (0.0, 0.0);
        for (j, source) in state.iter().enumerate() {
            if i == j {
                continue;
            }
            let dx = source[0] - x;
            let dy = source[1] - y;
            let r2 = dx * dx + dy * dy;
            let scale = GM[j] / (r2 * r2.sqrt());
            ax += scale * dx;
            ay += scale * dy;
        }
        [vx, vy, ax, ay]
    })
}

fn rk4(state: &mut State, h: f64) {
    let stage = |k: &State, dt: f64| -> State {
        std::array::from_fn(|i| std::array::from_fn(|j| state[i][j] + dt * k[i][j]))
    };
    let k1 = derivative(state);
    let k2 = derivative(&stage(&k1, h / 2.0));
    let k3 = derivative(&stage(&k2, h / 2.0));
    let k4 = derivative(&stage(&k3, h));
    for (i, row) in state.iter_mut().enumerate() {
        for (j, value) in row.iter_mut().enumerate() {
            *value += h / 6.0 * (k1[i][j] + 2.0 * (k2[i][j] + k3[i][j]) + k4[i][j]);
        }
    }
}

fn position_limits(duration_s: f64) -> [f64; N] {
    let mut limits = [0.0; N];
    for i in 1..N {
        let a = AXES_AU[i] * AU;
        let n = ((GM[0] + GM[i]) / a.powi(3)).sqrt();
        // Twice the circular Verlet phase lag, converted to arc length.
        limits[i] = 2.0 * a * n * duration_s * (n * H).powi(2) / 3.0;
        limits[0] += GM[i] / GM[0] * limits[i];
    }
    limits
}

#[test]
fn decade_positions_match_independent_rk4() {
    let hours = 10 * HOURS_PER_YEAR;
    let limits = position_limits(hours as f64 * H);
    let seed = inner_system();
    let mut system = System::new(seed.to_vec(), H).unwrap();
    let mut reference = seed.map(|b| {
        let [x, y, _] = b.position_m;
        let [vx, vy, _] = b.velocity_m_s;
        [x, y, vx, vy]
    });
    let mut coarse = reference;
    let mut peak = [0.0_f64; N];
    let mut refinement = [0.0_f64; N];
    for _ in 0..hours {
        system.step().unwrap();
        rk4(&mut coarse, H);
        rk4(&mut reference, H / 2.0);
        rk4(&mut reference, H / 2.0);
        for (i, body) in system.bodies().iter().enumerate() {
            let [x, y, ..] = reference[i];
            let [bx, by, bz] = body.position_m;
            let error = (bx - x).hypot(by - y).hypot(bz);
            let change = (coarse[i][0] - x).hypot(coarse[i][1] - y);
            assert!(error.is_finite() && change.is_finite());
            peak[i] = peak[i].max(error);
            refinement[i] = refinement[i].max(change);
        }
    }
    for i in 0..N {
        let name = NAMES[i];
        println!(
            "{name}: peak {:.6e} m, limit {:.6e} m, RK4 change {:.6e} m",
            peak[i], limits[i], refinement[i]
        );
        assert!(
            refinement[i] < 1e-3 * limits[i],
            "{name} reference resolution"
        );
        assert!(peak[i] < limits[i], "{name} position");
    }
}

#[test]
fn substepping_is_free_and_identical_for_the_inner_system() {
    let mut fixed = System::new(inner_system().to_vec(), H).unwrap();
    let mut substepped = fixed.clone();
    for _ in 0..HOURS_PER_YEAR {
        fixed.step().unwrap();
        let (merges, stats) = substepped.step_substepped().unwrap();
        assert!(merges.is_empty());
        assert_eq!(
            stats,
            StepStats {
                substeps: 1,
                min_substep_s: H
            }
        );
        assert_eq!(substepped.bodies(), fixed.bodies());
    }
}
