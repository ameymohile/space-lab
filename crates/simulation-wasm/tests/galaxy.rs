//! galaxy-v1 restricted N-body encounter (TASK-0057, docs/models/GALAXY.md).
//! The measured values these thresholds rest on are quoted in GALAXY.md,
//! "Validation". Run with `--nocapture` to print them.
use simulation_wasm::galaxy::{Galaxy, Orbit, Params, G};
use simulation_wasm::*;

const M: f64 = 1e11;

fn params(e: f64, incl1: f64, n: u32) -> Params {
    Params {
        m1: M,
        m2: M,
        r_peri_kpc: 25.0,
        e,
        incl1_deg: incl1,
        incl2_deg: 0.0,
        n_per_disk: n,
        disk_r_kpc: 15.0,
        softening_kpc: 0.0,
        seed: 7,
    }
}

fn dist(a: [f64; 3], b: [f64; 3]) -> f64 {
    ((a[0] - b[0]).powi(2) + (a[1] - b[1]).powi(2) + (a[2] - b[2]).powi(2)).sqrt()
}

#[test]
fn g_follows_from_si_constants() {
    let gm_sun = 1.327_124_4e20; // IAU 2015 B3 nominal, m³ s⁻²
    let myr = 1e6 * 365.25 * 86_400.0;
    let kpc = 1e3 * 648_000.0 / std::f64::consts::PI * 149_597_870_700.0;
    let derived = gm_sun * myr * myr / (kpc * kpc * kpc);
    assert!((derived / G - 1.0).abs() < 1e-8, "derived {derived}");
}

/// Steps to past the analytic pericentre and returns (min separation, time
/// of min, peri_time).
fn measure_pericentre(p: Params, dt: f64) -> (f64, f64, f64) {
    let mut g = Galaxy::new(p).unwrap();
    let peri = g.peri_time_myr;
    let (mut best, mut t_best) = (f64::INFINITY, 0.0);
    while g.time_myr < peri + 200.0 {
        g.step(1, dt).unwrap();
        let d = dist(g.centre_x[0], g.centre_x[1]);
        if d < best {
            best = d;
            t_best = g.time_myr;
        }
    }
    (best, t_best, peri)
}

#[test]
fn centres_reproduce_the_analytic_pericentre_without_softening() {
    for e in [1.0, 0.5, 2.0] {
        let p = params(e, 0.0, 1);
        let (best, t_best, peri) = measure_pericentre(p, 0.25);
        let rel = (best / p.r_peri_kpc - 1.0).abs();
        println!("e = {e}: r_min = {best} kpc (rel {rel:.2e}), t = {t_best} vs {peri} Myr");
        assert!(rel < 1e-4, "e = {e}: pericentre {best}");
        assert!(
            (t_best - peri).abs() <= 0.5,
            "e = {e}: time {t_best} vs {peri}"
        );
    }
}

#[test]
fn initial_state_matches_the_orbit_and_disks_are_circular() {
    let p = params(1.0, 30.0, 200);
    let g = Galaxy::new(p).unwrap();
    // Barycentre at rest at the origin.
    for k in 0..3 {
        let x = M * g.centre_x[0][k] + M * g.centre_x[1][k];
        let v = M * g.centre_v[0][k] + M * g.centre_v[1][k];
        assert!(x.abs() < 1e-9 * M && v.abs() < 1e-12 * M);
    }
    // Pericentre at least two outer periods away.
    let outer = 2.0 * std::f64::consts::PI * (15f64.powi(3) / (G * M)).sqrt();
    assert!((g.peri_time_myr - 2.0 * outer).abs() < 1e-6 * outer);
    // Radii between 0.2 and 1.0 disk_r, disk 1 first.
    assert_eq!(g.px.len(), 400);
    for (i, x) in g.px.iter().enumerate() {
        let r = dist(*x, g.centre_x[i / 200]);
        assert!((2.9999..=15.0001).contains(&r), "particle {i} at {r}");
    }
    // Orbit time inverse.
    let o = Orbit {
        mu: 2.0 * G * M,
        q: 25.0,
        e: 1.3,
    };
    let f = o.anomaly_at(-777.0);
    assert!((o.time_from_peri(f) + 777.0).abs() < 1e-6);
}

#[test]
fn isolated_disk_stays_on_circles_for_ten_orbits() {
    let p = Params {
        m2: 1e6,
        r_peri_kpc: 1e5,
        n_per_disk: 300,
        ..params(1.0, 0.0, 300)
    };
    let mut g = Galaxy::new(p).unwrap();
    let r0: Vec<f64> = (0..300).map(|i| dist(g.px[i], g.centre_x[0])).collect();
    let outer = 2.0 * std::f64::consts::PI * (15f64.powi(3) / (G * M)).sqrt();
    let dt = 0.5;
    let steps = (10.0 * outer / dt).ceil() as u32;
    let mut worst: f64 = 0.0;
    let mut left = steps;
    while left > 0 {
        let n = left.min(500);
        g.step(n, dt).unwrap();
        left -= n;
        for (i, r_init) in r0.iter().enumerate() {
            worst = worst.max((dist(g.px[i], g.centre_x[0]) / r_init - 1.0).abs());
        }
    }
    println!("isolated disk: {steps} steps of {dt} Myr, worst radius drift {worst:.3e}");
    assert!(worst < 0.01, "radius drift {worst}");
}

#[test]
fn centre_energy_drift_is_bounded_through_the_encounter() {
    let mut g = Galaxy::new(params(1.0, 0.0, 1)).unwrap();
    let end = g.peri_time_myr + 1000.0;
    let mut worst: f64 = 0.0;
    while g.time_myr < end {
        g.step(10, 1.0).unwrap();
        worst = worst.max(g.energy_drift().abs());
    }
    println!("centre energy drift, dt = 1 Myr: worst {worst:.3e}");
    assert!(worst < 5e-6, "energy drift {worst}");
}

/// Fraction of disk-1 particles beyond 2 disk_r from centre 1 at `after`
/// Myr past pericentre.
fn tail_fraction(incl1: f64, after: f64) -> f64 {
    let mut g = Galaxy::new(params(1.0, incl1, 1000)).unwrap();
    let end = g.peri_time_myr + after;
    let n = ((end / 1.0).ceil()) as u32;
    let mut left = n;
    while left > 0 {
        let k = left.min(1000);
        g.step(k, 1.0).unwrap();
        left -= k;
    }
    let beyond = (0..1000)
        .filter(|&i| dist(g.px[i], g.centre_x[0]) > 30.0)
        .count();
    beyond as f64 / 1000.0
}

#[test]
fn prograde_passage_raises_a_tail_and_retrograde_does_not() {
    let pro = tail_fraction(0.0, 400.0);
    let retro = tail_fraction(180.0, 400.0);
    println!(
        "fraction beyond 2 disk_r, 400 Myr after pericentre: prograde {pro}, retrograde {retro}"
    );
    assert!(pro > 0.15, "prograde {pro}");
    assert!(retro < 0.05, "retrograde {retro}");
    assert!(pro > 4.0 * retro);
}

#[test]
fn abi_exports() {
    assert_eq!(gal_step(1, 1.0), 4, "NOT_READY before reset");
    assert!(gal_time_myr().is_nan());
    assert_eq!(gal_count(), 0);
    assert_eq!(gal_positions_ptr(), 0);
    assert!(gal_centre(0, 0).is_nan());
    assert!(gal_energy_drift().is_nan());

    assert_eq!(gal_reset(M, M, 25.0, 1.0, 0.0, 0.0, 100, 15.0, 0.5, 1), 0);
    assert_eq!(gal_count(), 200);
    assert_eq!(gal_time_myr(), 0.0);
    assert_ne!(gal_positions_ptr(), 0);
    let c = gal_centre(1, 0);
    assert!(c.is_finite());
    assert!(gal_centre(2, 0).is_nan() && gal_centre(0, 3).is_nan());

    // INVALID resets keep the current encounter.
    for bad in [
        gal_reset(0.0, M, 25.0, 1.0, 0.0, 0.0, 100, 15.0, 0.5, 1),
        gal_reset(M, M, 0.0, 1.0, 0.0, 0.0, 100, 15.0, 0.5, 1),
        gal_reset(M, M, 25.0, -0.1, 0.0, 0.0, 100, 15.0, 0.5, 1),
        gal_reset(M, M, 25.0, 1.0, f64::NAN, 0.0, 100, 15.0, 0.5, 1),
        gal_reset(M, M, 25.0, 1.0, 0.0, 0.0, 0, 15.0, 0.5, 1),
        gal_reset(M, M, 25.0, 1.0, 0.0, 0.0, 5001, 15.0, 0.5, 1),
        gal_reset(M, M, 25.0, 1.0, 0.0, 0.0, 100, 0.0, 0.5, 1),
        gal_reset(M, M, 25.0, 1.0, 0.0, 0.0, 100, 15.0, -1.0, 1),
    ] {
        assert_eq!(bad, 1);
    }
    assert_eq!(gal_count(), 200);
    assert_eq!(gal_centre(1, 0), c);

    assert_eq!(gal_step(10_001, 1.0), 1);
    assert_eq!(gal_step(1, 0.0), 1);
    assert_eq!(gal_step(1, 10.5), 1);
    assert_eq!(gal_step(0, 1.0), 0);
    assert_eq!(gal_time_myr(), 0.0);
    assert_eq!(gal_step(20, 2.5), 0);
    assert!((gal_time_myr() - 50.0).abs() < 1e-12);
    assert!(gal_energy_drift().abs() < 1e-6);
    assert!(gal_reset(M, M, 25.0, 1.0, 0.0, 0.0, 5000, 15.0, 0.0, 9) == 0);
    assert_eq!(gal_count(), 10_000);
}

#[test]
fn same_seed_same_disks_and_different_seed_rotates_rings() {
    let a = Galaxy::new(params(1.0, 0.0, 50)).unwrap();
    let b = Galaxy::new(params(1.0, 0.0, 50)).unwrap();
    let c = Galaxy::new(Params {
        seed: 8,
        ..params(1.0, 0.0, 50)
    })
    .unwrap();
    assert_eq!(a.positions(), b.positions());
    assert_ne!(a.positions(), c.positions());
}

/// CODEX-SCIENCE-M1c L2: e just below 1, inside the Barker band of
/// `time_from_peri`, has f_max = π (not acos(−1/e) = NaN) and builds.
#[test]
fn near_parabolic_bound_orbit_builds() {
    for e in [1.0 - 5e-13, 1.0 - 2e-12, 1.0, 1.0 + 5e-13, 1.0 + 1e-9] {
        let orbit = Orbit {
            mu: G * 2.0 * M,
            q: 25.0,
            e,
        };
        let fm = orbit.f_max();
        assert!(
            fm.is_finite() && fm > 0.0 && fm <= std::f64::consts::PI,
            "e {e}: f_max {fm}"
        );
        if e < 1.0 + 1e-12 {
            assert_eq!(fm, std::f64::consts::PI, "e {e}");
        }
        assert!(Galaxy::new(params(e, 0.0, 50)).is_ok(), "e {e}");
    }
}
