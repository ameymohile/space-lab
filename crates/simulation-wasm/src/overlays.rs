//! wasm-v1.6 overlay geometry (TASK-0032): Lagrange points of a pair in the
//! circular restricted three-body approximation, and the Routh criterion.
//! Display only; nothing here changes simulated state. Sources:
//! docs/models/ASTRO_MODELS.md "Adapter overlays (wasm-v1.6)".
#![forbid(unsafe_code)]

/// Routh's (1875) critical mass ratio μ = m₂/(m₁ + m₂) for linear stability
/// of L4/L5 in the circular restricted problem: (1 − √(23/27)) / 2 ≈ 0.03852,
/// equivalently m₁/m₂ > (25 + 3√69)/2 ≈ 24.96.
pub fn routh_critical_mu() -> f64 {
    0.5 * (1.0 - (23.0_f64 / 27.0).sqrt())
}

/// True when L4/L5 are linearly stable: the smaller mass fraction is below
/// Routh's value. `None` for non-positive or non-finite masses.
pub fn routh_stable(m1: f64, m2: f64) -> Option<bool> {
    let total = m1 + m2;
    if !(m1 > 0.0 && m2 > 0.0 && total.is_finite()) {
        return None;
    }
    Some(m1.min(m2) / total < routh_critical_mu())
}

/// Position of L`point` (1–5) in the co-rotating frame, in units of the
/// separation, origin at the barycenter, primary (mass 1 − μ) at −μ and
/// secondary (mass μ) at 1 − μ on +x, and +y along the secondary's motion.
/// L1 lies between the bodies, L2 beyond the secondary, L3 beyond the
/// primary, L4 leads the secondary by 60°, L5 trails it.
pub fn lagrange_unit(mu: f64, point: u32) -> Option<[f64; 2]> {
    if !(mu > 0.0 && mu < 1.0) {
        return None;
    }
    let (p, s) = (-mu, 1.0 - mu);
    let half_root3 = 0.75_f64.sqrt();
    Some(match point {
        1 => [collinear(mu, p, s)?, 0.0],
        2 => [collinear(mu, s, s + 2.0)?, 0.0],
        3 => [collinear(mu, p - 2.0, p)?, 0.0],
        4 => [0.5 - mu, half_root3],
        5 => [0.5 - mu, -half_root3],
        _ => return None,
    })
}

/// Root of the collinear equilibrium condition (Murray & Dermott 1999,
/// §3.6) on the open interval (lo, hi), which contains no body:
/// x − (1 − μ)(x + μ)/|x + μ|³ − μ(x − 1 + μ)/|x − 1 + μ|³ = 0.
/// Its derivative 1 + 2(1 − μ)/r₁³ + 2μ/r₂³ is positive, so the function is
/// increasing on each interval between the bodies and bisection converges to
/// the unique root. The search intervals bracket every root since |x| < 2.
fn collinear(mu: f64, lo: f64, hi: f64) -> Option<f64> {
    let f = |x: f64| {
        let (d1, d2) = (x + mu, x - 1.0 + mu);
        x - (1.0 - mu) * d1 / d1.abs().powi(3) - mu * d2 / d2.abs().powi(3)
    };
    let (mut a, mut b) = (lo, hi);
    // Step in from a body, where f is infinite.
    let nudge = 1e-15 * (b - a);
    if !(f(a + nudge) < 0.0 && f(b - nudge) > 0.0) {
        return None;
    }
    for _ in 0..200 {
        let m = 0.5 * (a + b);
        if m <= a || m >= b {
            break;
        }
        let fm = f(m);
        if fm < 0.0 {
            a = m;
        } else {
            b = m;
        }
    }
    Some(0.5 * (a + b))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn routh_value_matches_mass_ratio_form() {
        let mu = routh_critical_mu();
        assert!((mu - 0.038_520_896_504_551_1).abs() < 1e-15);
        let ratio = (1.0 - mu) / mu;
        assert!((ratio - (25.0 + 3.0 * 69f64.sqrt()) / 2.0).abs() < 1e-9);
    }

    #[test]
    fn equal_masses_are_symmetric() {
        let l1 = lagrange_unit(0.5, 1).unwrap()[0];
        let l2 = lagrange_unit(0.5, 2).unwrap()[0];
        let l3 = lagrange_unit(0.5, 3).unwrap()[0];
        assert!(l1.abs() < 1e-14);
        assert!((l2 + l3).abs() < 1e-14);
        // Known value for μ = 1/2: x ≈ 1.19841 (root of the quintic).
        assert!((l2 - 1.198_406).abs() < 1e-5, "{l2}");
    }
}
