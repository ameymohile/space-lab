//! kerr-image-v1 accuracy clauses (TASK-0081). Measured values are printed
//! (`cargo test -p relativity --test kerr_ray -- --nocapture`) and recorded
//! in docs/models/RELATIVITY.md, "Kerr image".
use relativity::kerr;
use relativity::kerr_ray::{disk_redshift, trace_ray, Disk, Fate, KerrRay};
use relativity::{Error, Ray, C_M_S};
use std::f64::consts::{FRAC_PI_2, FRAC_PI_3, PI, TAU};

// One metre per mass unit m = GM/c².
const GM: f64 = C_M_S * C_M_S;

fn ray(spin: f64, inc: f64, alpha: f64, beta: f64, disk: Option<Disk>) -> KerrRay {
    trace_ray(GM, spin, inc, alpha, beta, disk).unwrap().value
}

fn sky(r: KerrRay) -> (f64, f64) {
    match r.fate {
        Fate::Escaped { theta_rad, phi_rad } => (theta_rad, phi_rad),
        other => panic!("expected escape, got {other:?}"),
    }
}

fn unit(theta: f64, phi: f64) -> [f64; 3] {
    [
        theta.sin() * phi.cos(),
        theta.sin() * phi.sin(),
        theta.cos(),
    ]
}

fn angle(p: [f64; 3], q: [f64; 3]) -> f64 {
    let c = [
        p[1] * q[2] - p[2] * q[1],
        p[2] * q[0] - p[0] * q[2],
        p[0] * q[1] - p[1] * q[0],
    ];
    let cross = (c[0] * c[0] + c[1] * c[1] + c[2] * c[2]).sqrt();
    cross.atan2(p[0] * q[0] + p[1] * q[1] + p[2] * q[2])
}

fn schwarzschild_deflection(b: f64) -> f64 {
    match relativity::trace_light_ray(2.0, b).unwrap().value {
        Ray::Deflected(d) => d.angle_rad,
        Ray::Captured => panic!("captured at b = {b}"),
    }
}

/// Spin 0: deflection agrees with `trace_light_ray` within 1e-6 rad.
#[test]
fn spin_zero_matches_schwarzschild_tracer() {
    let mut worst: f64 = 0.0;
    // Equatorial plane (i = π/2, β = 0): φ∞ = π + δ mod 2π, valid for loops.
    for b in [5.25, 5.3, 5.5, 6.0, 7.0, 10.0, 20.0, 50.0, 200.0, 999.0] {
        let delta = schwarzschild_deflection(b);
        let (theta, phi) = sky(ray(0.0, FRAC_PI_2, b, 0.0, None));
        assert!((theta - FRAC_PI_2).abs() < 1e-12);
        let diff = (phi - (PI + delta)).rem_euclid(TAU);
        let diff = diff.min(TAU - diff);
        worst = worst.max(diff);
    }
    // Arbitrary planes and observers, including face-on and the poles of
    // the coordinate sphere: angle(observer, source) = π − δ for δ < π.
    for inc in [0.0, 0.3, FRAC_PI_3, FRAC_PI_2, 2.5, PI] {
        for k in 0..12 {
            let psi = TAU * k as f64 / 12.0;
            for b in [6.0, 8.0, 15.0, 100.0, 1000.0] {
                let delta = schwarzschild_deflection(b);
                let (theta, phi) = sky(ray(0.0, inc, b * psi.cos(), b * psi.sin(), None));
                let observer = unit(inc, 0.0);
                let diff = (angle(observer, unit(theta, phi)) - (PI - delta)).abs();
                worst = worst.max(diff);
            }
        }
    }
    println!("spin 0 worst deflection difference vs trace_light_ray: {worst:.3e} rad");
    assert!(worst < 1e-6, "{worst}");
}

fn captured(spin: f64, inc: f64, alpha: f64, beta: f64) -> bool {
    matches!(ray(spin, inc, alpha, beta, None).fate, Fate::Captured)
}

/// Capture boundary vs `kerr_shadow` on 64 directions, within 1e-3 of the
/// shadow radius: bisect along each vertex direction about the centre.
#[test]
fn capture_boundary_matches_shadow() {
    let n = 64;
    let mut worst: f64 = 0.0;
    for spin in [0.0, 0.5, 0.9, 0.998] {
        for inc in [0.0, 0.1, FRAC_PI_3, FRAC_PI_2, 2.7] {
            let centre = -spin * inc.sin();
            let pts: Vec<_> = (0..n)
                .map(|j| kerr::shadow_point_m(GM, spin, inc, n, j).unwrap().value)
                .collect();
            let radius = pts
                .iter()
                .map(|p| (p.alpha_m - centre).hypot(p.beta_m))
                .sum::<f64>()
                / n as f64;
            for p in &pts {
                let (dx, dy) = (p.alpha_m - centre, p.beta_m);
                let r_shadow = dx.hypot(dy);
                let (ux, uy) = (dx / r_shadow, dy / r_shadow);
                let (mut lo, mut hi) = (r_shadow - 0.05 * radius, r_shadow + 0.05 * radius);
                assert!(captured(spin, inc, centre + lo * ux, lo * uy));
                assert!(!captured(spin, inc, centre + hi * ux, hi * uy));
                while hi - lo > 1e-7 * radius {
                    let mid = 0.5 * (lo + hi);
                    if captured(spin, inc, centre + mid * ux, mid * uy) {
                        lo = mid;
                    } else {
                        hi = mid;
                    }
                }
                worst = worst.max((0.5 * (lo + hi) - r_shadow).abs() / radius);
            }
        }
    }
    println!("capture boundary worst |Δρ|/R_shadow over 20 cases × 64: {worst:.3e}");
    assert!(worst < 1e-3, "{worst}");
}

/// Face-on (λ = 0) disk: g equals 1/u^t from the metric, evaluated here
/// independently from g_tt, g_tφ, g_φφ at the equator with Keplerian Ω.
#[test]
fn face_on_disk_redshift() {
    let mut worst: f64 = 0.0;
    for spin in [0.0, 0.5, 0.9, 0.998] {
        let isco = kerr::isco_radius_m(GM, spin, kerr::Direction::Prograde)
            .unwrap()
            .value;
        let disk = Some(Disk {
            inner_m: isco,
            outer_m: 100.0,
        });
        for (k, s) in [4.0, 6.0, 8.0, 12.0, 20.0, 40.0, 80.0].iter().enumerate() {
            let psi = 0.7 * k as f64;
            let r = ray(spin, 0.0, s * psi.cos(), s * psi.sin(), disk);
            let Fate::Disk { r_m: x, g } = r.fate else {
                if *s < 7.0 {
                    continue; // inside the shadow of the inner edge
                }
                panic!("no hit at {s}: {r:?}");
            };
            // Rays near the shadow pass through the hole inside the ISCO first.
            assert!(r.crossings == 0 || *s < 12.0, "{r:?}");
            let omega = 1.0 / (x.powf(1.5) + spin);
            let gtt = -(1.0 - 2.0 / x);
            let gtp = -2.0 * spin / x;
            let gpp = x * x + spin * spin + 2.0 * spin * spin / x;
            let expected = (-(gtt + 2.0 * gtp * omega + gpp * omega * omega)).sqrt();
            worst = worst.max((g - expected).abs());
            if spin == 0.0 {
                assert!((g - (1.0 - 3.0 / x).sqrt()).abs() < 1e-14);
            }
        }
    }
    println!("face-on g worst |Δg| vs metric 1/u^t: {worst:.3e}");
    assert!(worst < 1e-13);
    // At and inside the prograde light ring no circular orbit exists.
    assert!(disk_redshift(0.0, 3.0, 0.0).is_nan());
}

/// Higher-order images: a ray just outside the shadow crosses repeatedly.
#[test]
fn crossings_and_symmetry() {
    let disk = Some(Disk {
        inner_m: 6.0,
        outer_m: 20.0,
    });
    let inc = 1.3;
    for (alpha, beta) in [
        (3.0, 8.0),
        (-9.0, 2.0),
        (0.0, -6.0),
        (12.0, -12.0),
        (4.0, 5.3),
    ] {
        let up = ray(0.5, inc, alpha, beta, disk);
        let down = ray(0.5, PI - inc, alpha, -beta, disk);
        assert_eq!(up.crossings, down.crossings);
        match (up.fate, down.fate) {
            (Fate::Disk { r_m: r1, g: g1 }, Fate::Disk { r_m: r2, g: g2 }) => {
                assert!((r1 - r2).abs() < 1e-8 * r1 && (g1 - g2).abs() < 1e-9);
            }
            (
                Fate::Escaped {
                    theta_rad: t1,
                    phi_rad: p1,
                },
                Fate::Escaped {
                    theta_rad: t2,
                    phi_rad: p2,
                },
            ) => {
                assert!((t1 - (PI - t2)).abs() < 1e-8 && (p1 - p2).abs() < 1e-8);
            }
            (Fate::Captured, Fate::Captured) => {}
            other => panic!("asymmetric {other:?}"),
        }
    }
    // The photon ring: rays near the edge of the Schwarzschild shadow at
    // face-on loop; the crossing count grows towards b_c.
    let bc = 27f64.sqrt();
    let counts: Vec<u32> = [1e-1, 1e-2, 1e-4, 1e-6]
        .iter()
        .map(|e| ray(0.0, 0.0, bc * (1.0 + e), 0.0, None).crossings)
        .collect();
    println!("face-on crossings at b/b_c − 1 = 1e-1, 1e-2, 1e-4, 1e-6: {counts:?}");
    // From the pole, a swept angle π + δ crosses the equator at π/2, 3π/2, …
    assert!(counts.windows(2).all(|w| w[0] <= w[1]) && counts[3] >= counts[0] + 2);
    for b in [5.21, 5.25, 5.3, 5.5, 6.0, 8.0, 30.0] {
        let delta = schwarzschild_deflection(b);
        let expected = ((PI + delta - FRAC_PI_2) / PI).floor() as u32 + 1;
        assert_eq!(ray(0.0, 0.0, b, 0.0, None).crossings, expected, "b = {b}");
    }
    // Near-side disk hit is direct (0), far-side lensed image behind the
    // hole is order 0 as well; a ray grazing the shadow is order ≥ 1.
    let direct = ray(0.0, 1.3, 0.0, -3.0, disk);
    println!("direct near-side ray: {direct:?}");
    assert!(matches!(direct.fate, Fate::Disk { .. }) && direct.crossings == 0);
}

#[test]
fn invalid_inputs() {
    let disk = |i, o| {
        Some(Disk {
            inner_m: i,
            outer_m: o,
        })
    };
    let bad = [
        trace_ray(GM, 1.0, 1.0, 5.0, 5.0, None),
        trace_ray(GM, -0.1, 1.0, 5.0, 5.0, None),
        trace_ray(GM, 0.5, -0.1, 5.0, 5.0, None),
        trace_ray(GM, 0.5, 3.2, 5.0, 5.0, None),
        trace_ray(GM, 0.5, 1.0, 1000.1, 5.0, None),
        trace_ray(GM, 0.5, 1.0, 5.0, f64::NAN, None),
        trace_ray(0.0, 0.5, 1.0, 5.0, 5.0, None),
        trace_ray(GM, 0.5, 1.0, 5.0, 5.0, disk(1.8, 10.0)),
        trace_ray(GM, 0.5, 1.0, 5.0, 5.0, disk(10.0, 10.0)),
        trace_ray(GM, 0.5, 1.0, 5.0, 5.0, disk(6.0, f64::INFINITY)),
    ];
    for r in bad {
        assert_eq!(r.unwrap_err(), Error::InvalidInput);
    }
    assert!(trace_ray(GM, 0.5, 1.0, 1000.0, -1000.0, None).is_ok());
}
