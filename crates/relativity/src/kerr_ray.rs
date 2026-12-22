//! Backward tracing of null geodesics from a distant observer in Kerr
//! (kerr-image-v1, TASK-0081). Boyer–Lindquist coordinates, Mino time λ,
//! conserved E = 1, L_z and Carter Q. See docs/models/RELATIVITY.md,
//! "Kerr image", for the formulation, conventions and measured accuracy.
//!
//! Lengths are in units of m = GM/c² internally. The state is
//! - u = 1/r with (du/dλ)² = U(u) = u⁴R(1/u), a quartic polynomial, so the
//!   ray starts exactly at infinity (u = 0, du/dλ = 1) and radial turning
//!   points need no special handling (second-order form ü = U′(u)/2);
//! - the polar motion as a point m on the unit sphere (BL θ, φ) moving under
//!   the potential −½a²m_z², which reproduces (dθ/dλ)² = Θ(θ) and
//!   dφ/dλ = L/sin²θ without the coordinate singularity at the poles;
//! - the remaining frame-dragging azimuth Φ, dΦ/dλ = a(2r − aL)/Δ, a pure
//!   rotation about the spin axis that commutes with the sphere motion.
use crate::kerr::{mass_length, photon_orbit_radius_m, Direction};
use crate::Classification::NumericalApproximation;
use crate::{wrap, Error, Output};
use std::f64::consts::{FRAC_PI_2, PI, TAU};

/// Largest accepted |α| and |β| in units of GM/c².
pub const MAX_SCREEN: f64 = 1e3;

/// Thin, opaque, equatorial disk between two Boyer–Lindquist radii (m).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Disk {
    pub inner_m: f64,
    pub outer_m: f64,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Fate {
    /// Direction at infinity the light came from: polar angle in [0, π] and
    /// azimuth in [0, 2π) about the spin axis, observer at φ = 0.
    Escaped { theta_rad: f64, phi_rad: f64 },
    /// Crossed the outer horizon.
    Captured,
    /// First equatorial crossing inside the disk: BL radius (m) and
    /// g = ν_obs/ν_emit for a prograde Keplerian emitter (NaN at or inside
    /// the prograde photon orbit, where no circular orbit exists).
    Disk { r_m: f64, g: f64 },
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct KerrRay {
    pub fate: Fate,
    /// Equatorial crossings before termination, excluding the disk hit.
    pub crossings: u32,
}

/// Integration tolerance (mixed absolute/relative, per component).
const TOL: f64 = 1e-11;
/// Rays still unresolved after this many attempted steps are reported as
/// `NumericalFailure` (in practice within ~1e-9 of the critical curve).
const MAX_STEPS: usize = 20_000;

/// Constants of one ray, all in units of m.
struct Ray {
    a: f64,
    l: f64,
    c2: f64,
    c3: f64,
    c4: f64,
}

type State = [f64; 9];
const U: usize = 0;
const UD: usize = 1;
const M: usize = 2;
const W: usize = 5;
const PHI: usize = 8;

impl Ray {
    fn deriv(&self, y: &State) -> State {
        let (u, a) = (y[U], self.a);
        let (mx, my, mz) = (y[M], y[M + 1], y[M + 2]);
        let (wx, wy, wz) = (y[W], y[W + 1], y[W + 2]);
        let w2 = wx * wx + wy * wy + wz * wz;
        let f = a * a * mz;
        let delta_u2 = 1.0 - 2.0 * u + a * a * u * u; // Δ/r²
        [
            y[UD],
            u * (self.c2 + u * (1.5 * self.c3 + 2.0 * self.c4 * u)),
            wx,
            wy,
            wz,
            -w2 * mx - f * mz * mx,
            -w2 * my - f * mz * my,
            -w2 * mz + f * (1.0 - mz * mz),
            // Backward in λ, so the sign of the forward rate is reversed.
            -a * u * (2.0 - a * self.l * u) / delta_u2,
        ]
    }
}

// Dormand–Prince 5(4) coefficients (Hairer, Nørsett & Wanner, Table 5.2).
const A21: f64 = 1.0 / 5.0;
const A3: [f64; 2] = [3.0 / 40.0, 9.0 / 40.0];
const A4: [f64; 3] = [44.0 / 45.0, -56.0 / 15.0, 32.0 / 9.0];
const A5: [f64; 4] = [
    19372.0 / 6561.0,
    -25360.0 / 2187.0,
    64448.0 / 6561.0,
    -212.0 / 729.0,
];
const A6: [f64; 5] = [
    9017.0 / 3168.0,
    -355.0 / 33.0,
    46732.0 / 5247.0,
    49.0 / 176.0,
    -5103.0 / 18656.0,
];
const B: [f64; 6] = [
    35.0 / 384.0,
    0.0,
    500.0 / 1113.0,
    125.0 / 192.0,
    -2187.0 / 6784.0,
    11.0 / 84.0,
];
const E: [f64; 7] = [
    71.0 / 57600.0,
    0.0,
    -71.0 / 16695.0,
    71.0 / 1920.0,
    -17253.0 / 339200.0,
    22.0 / 525.0,
    -1.0 / 40.0,
];

fn combine(y: &State, h: f64, ks: &[&State], cs: &[f64]) -> State {
    let mut out = *y;
    for (k, c) in ks.iter().zip(cs) {
        if *c != 0.0 {
            for i in 0..9 {
                out[i] += h * c * k[i];
            }
        }
    }
    out
}

/// One Dormand–Prince step: (5th-order solution, embedded error vector).
fn step(ray: &Ray, y: &State, k1: &State, h: f64) -> (State, State, State) {
    let k2 = ray.deriv(&combine(y, h, &[k1], &[A21]));
    let k3 = ray.deriv(&combine(y, h, &[k1, &k2], &A3));
    let k4 = ray.deriv(&combine(y, h, &[k1, &k2, &k3], &A4));
    let k5 = ray.deriv(&combine(y, h, &[k1, &k2, &k3, &k4], &A5));
    let k6 = ray.deriv(&combine(y, h, &[k1, &k2, &k3, &k4, &k5], &A6));
    let next = combine(y, h, &[k1, &k2, &k3, &k4, &k5, &k6], &B);
    let k7 = ray.deriv(&next);
    let mut err = [0.0; 9];
    for (i, e) in err.iter_mut().enumerate() {
        *e = h
            * (E[0] * k1[i]
                + E[2] * k3[i]
                + E[3] * k4[i]
                + E[4] * k5[i]
                + E[5] * k6[i]
                + E[6] * k7[i]);
    }
    (next, err, k7)
}

/// RMS error ratio; Φ is excluded while it cannot affect the outcome (see
/// `trace`), the angular-velocity components are scaled by |w|.
fn error_norm(y: &State, next: &State, err: &State, w_scale: f64, with_phi: bool, tol: f64) -> f64 {
    let mut sum = 0.0;
    let mut n = 0.0;
    for i in 0..9 {
        if i == PHI && !with_phi {
            continue;
        }
        let scale = if (W..W + 3).contains(&i) {
            w_scale
        } else {
            1.0
        };
        let bound = tol * (scale + y[i].abs().max(next[i].abs()));
        sum += (err[i] / bound).powi(2);
        n += 1.0;
    }
    (sum / n).sqrt()
}

/// Brackets a sign change of `g` on a step of length `h` from `y`, then
/// refines with the Illinois method on the step length, re-stepping from
/// `y` each time. Returns the state at the root.
fn locate(ray: &Ray, y: &State, k1: &State, h: f64, g: impl Fn(&State) -> f64) -> State {
    let (mut lo, mut hi) = (0.0, h);
    let mut best = step(ray, y, k1, h).0;
    let (mut g_lo, mut g_hi) = (g(y), g(&best));
    let mut side = 0;
    for _ in 0..60 {
        let s = (lo * g_hi - hi * g_lo) / (g_hi - g_lo);
        let s = if s > lo && s < hi { s } else { 0.5 * (lo + hi) };
        best = step(ray, y, k1, s).0;
        let gs = g(&best);
        if gs == 0.0 || (hi - lo).abs() <= 4.0 * f64::EPSILON * h.abs() {
            break;
        }
        if (gs > 0.0) == (g_lo > 0.0) {
            lo = s;
            g_lo = gs;
            if side == -1 {
                g_hi *= 0.5;
            }
            side = -1;
        } else {
            hi = s;
            g_hi = gs;
            if side == 1 {
                g_lo *= 0.5;
            }
            side = 1;
        }
    }
    best
}

fn validate(disk: Option<Disk>, m: f64, horizon: f64) -> Result<Option<(f64, f64)>, Error> {
    let Some(d) = disk else { return Ok(None) };
    let (inner, outer) = (d.inner_m / m, d.outer_m / m);
    if !(inner.is_finite() && outer.is_finite() && inner > horizon && inner < outer) {
        return Err(Error::InvalidInput);
    }
    Ok(Some((inner, outer)))
}

/// g = ν_obs/ν_emit for a prograde circular geodesic at radius x (units of
/// m), photon angular momentum λ (E = 1): g = 1/[u^t(1 − Ωλ)] with
/// u^t = (x^{3/2} + a)/(x^{3/4}√(x^{3/2} − 3x^{1/2} + 2a)) and
/// Ω = 1/(x^{3/2} + a) (Bardeen, Press & Teukolsky 1972, eqs. 2.15–16).
pub fn disk_redshift(spin: f64, x: f64, lambda: f64) -> f64 {
    let s = x.sqrt();
    let radicand = x * s - 3.0 * s + 2.0 * spin;
    if radicand <= 0.0 {
        return f64::NAN;
    }
    x.powf(0.75) * radicand.sqrt() / (x * s + spin - lambda)
}

/// Traces the light ray that reaches a distant observer at inclination i
/// (from the spin axis, azimuth 0) with Bardeen screen coordinates (α, β)
/// in metres: α = −L/sin i (positive towards +φ̂ at the observer), β > 0
/// towards the projected spin axis. Same convention and centre as
/// `kerr::shadow_point_m`. `disk = None` means no disk.
pub fn trace_ray(
    gm: f64,
    spin: f64,
    inclination_rad: f64,
    alpha_m: f64,
    beta_m: f64,
    disk: Option<Disk>,
) -> Result<Output<KerrRay>, Error> {
    if !(0.0..=PI).contains(&inclination_rad) {
        return Err(Error::InvalidInput);
    }
    let m = mass_length(gm, spin)?;
    let (alpha, beta) = (alpha_m / m, beta_m / m);
    if !(alpha.abs() <= MAX_SCREEN && beta.abs() <= MAX_SCREEN) {
        return Err(Error::InvalidInput);
    }
    let a = spin;
    let horizon = 1.0 + ((1.0 - a) * (1.0 + a)).sqrt();
    let disk = validate(disk, m, horizon)?;
    let r_ph = photon_orbit_radius_m(gm, spin, Direction::Prograde)?.value / m;
    let ray = trace(a, inclination_rad, alpha, beta, disk, horizon, r_ph, TOL)?;
    let ray = match ray.fate {
        Fate::Disk { r_m, g } => KerrRay {
            fate: Fate::Disk { r_m: r_m * m, g },
            ..ray
        },
        _ => ray,
    };
    Ok(wrap(ray, NumericalApproximation))
}

#[allow(clippy::too_many_arguments)]
fn trace(
    a: f64,
    inc: f64,
    alpha: f64,
    beta: f64,
    disk: Option<(f64, f64)>,
    horizon: f64,
    r_ph: f64,
    tol: f64,
) -> Result<KerrRay, Error> {
    // cos(π/2) in f64 is 6e-17; place an edge-on observer exactly in the plane.
    let (si, ci) = if inc == FRAC_PI_2 {
        (1.0, 0.0)
    } else {
        inc.sin_cos()
    };
    let l = -alpha * si;
    let q = beta * beta + (alpha * alpha - a * a) * ci * ci;
    let c = q + (l - a) * (l - a);
    let p0 = a * a - a * l;
    let ray = Ray {
        a,
        l,
        c2: 2.0 * p0 - c,
        c3: 2.0 * c,
        c4: p0 * p0 - a * a * c,
    };
    // Observer direction m₀ and backward angular velocity −βθ̂ + αφ̂.
    let mut y: State = [0.0, 1.0, si, 0.0, ci, -beta * ci, alpha, beta * si, 0.0];
    let w_scale = (alpha * alpha + beta * beta).sqrt().max(1.0);
    let u_horizon = 1.0 / horizon;
    let u_ph = 1.0 / r_ph;
    let mut h = 0.05 / w_scale;
    let mut k1 = ray.deriv(&y);
    let mut crossings = 0u32;
    let mut steps = 0usize;
    while steps < MAX_STEPS {
        steps += 1;
        // Inside the prograde light ring and moving in, a ray from infinity
        // is assumed to have no radial turning point left, so Φ (diverging
        // at the horizon) leaves step control; nothing else depends on Φ.
        let with_phi = !(y[U] > u_ph && y[UD] > 0.0);
        let (next, err, k7) = step(&ray, &y, &k1, h);
        let ratio = error_norm(&y, &next, &err, w_scale, with_phi, tol);
        if !ratio.is_finite() || ratio > 1.0 {
            let factor = if ratio.is_finite() {
                (0.9 * ratio.powf(-0.2)).max(0.2)
            } else {
                0.2
            };
            h *= factor;
            if h < 1e-300 {
                return Err(Error::NumericalFailure);
            }
            continue;
        }
        let crossed =
            (y[M + 2] > 0.0 && next[M + 2] <= 0.0) || (y[M + 2] < 0.0 && next[M + 2] >= 0.0);
        let escaped = y[UD] < 0.0 && next[U] <= 0.0;
        let captured = next[U] >= u_horizon;
        if crossed {
            let at = locate(&ray, &y, &k1, h, |s| s[M + 2]);
            let x = 1.0 / at[U];
            // A crossing found beyond the escape or horizon event in the
            // same step would be after termination; those are excluded by
            // requiring the located point to be strictly outside both.
            if at[U] > 0.0 && at[U] < u_horizon {
                if let Some((inner, outer)) = disk {
                    if (inner..=outer).contains(&x) {
                        let g = disk_redshift(a, x, l);
                        return Ok(KerrRay {
                            fate: Fate::Disk { r_m: x, g },
                            crossings,
                        });
                    }
                }
                crossings += 1;
            }
        }
        if captured {
            return Ok(KerrRay {
                fate: Fate::Captured,
                crossings,
            });
        }
        if escaped {
            let at = locate(&ray, &y, &k1, h, |s| s[U]);
            let (mx, my, mz) = (at[M], at[M + 1], at[M + 2]);
            let theta = (mx * mx + my * my).sqrt().atan2(mz);
            let mut phi = (my.atan2(mx) + at[PHI]).rem_euclid(TAU);
            if phi >= TAU {
                phi = 0.0;
            }
            if !(theta.is_finite() && phi.is_finite()) {
                return Err(Error::NumericalFailure);
            }
            return Ok(KerrRay {
                fate: Fate::Escaped {
                    theta_rad: theta,
                    phi_rad: phi,
                },
                crossings,
            });
        }
        y = renormalize(next);
        k1 = if y == next { k7 } else { ray.deriv(&y) };
        let factor = if ratio == 0.0 {
            5.0
        } else {
            (0.9 * ratio.powf(-0.2)).clamp(0.2, 5.0)
        };
        h *= factor;
    }
    Err(Error::NumericalFailure)
}

/// Projects m back onto the unit sphere and w onto its tangent plane.
fn renormalize(mut y: State) -> State {
    let n = (y[M] * y[M] + y[M + 1] * y[M + 1] + y[M + 2] * y[M + 2]).sqrt();
    for c in &mut y[M..M + 3] {
        *c /= n;
    }
    let radial = y[M] * y[W] + y[M + 1] * y[W + 1] + y[M + 2] * y[W + 2];
    for i in 0..3 {
        y[W + i] -= radial * y[M + i];
    }
    y
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Self-convergence: the production tolerance against 100× tighter, on
    /// a deterministic grid of rays at high spin. Printed values are quoted
    /// in docs/models/RELATIVITY.md.
    #[test]
    fn converges_at_high_spin() {
        let (mut d_sky, mut d_r, mut d_g, mut n) = (0.0f64, 0.0f64, 0.0f64, 0);
        for spin in [0.5f64, 0.9, 0.998] {
            let horizon = 1.0 + ((1.0 - spin) * (1.0 + spin)).sqrt();
            let r_ph = photon_orbit_radius_m(1.0, spin, Direction::Prograde)
                .unwrap()
                .value;
            let r_ph = r_ph / mass_length(1.0, spin).unwrap();
            let isco = crate::kerr::isco_radius_m(1.0, spin, Direction::Prograde)
                .unwrap()
                .value
                / mass_length(1.0, spin).unwrap();
            for inc in [0.05, 1.0, 1.5, 2.6] {
                for j in 0..24 {
                    for rho in [3.0, 6.0, 9.0, 25.0] {
                        let psi = TAU * j as f64 / 24.0;
                        let (al, be) = (rho * psi.cos(), rho * psi.sin());
                        let disk = Some((isco, 30.0));
                        let run = |tol| trace(spin, inc, al, be, disk, horizon, r_ph, tol).unwrap();
                        let (x, y) = (run(TOL), run(TOL * 1e-2));
                        assert_eq!(x.crossings, y.crossings);
                        n += 1;
                        match (x.fate, y.fate) {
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
                                let dp = (p1 - p2).abs();
                                d_sky = d_sky.max((t1 - t2).abs()).max(dp.min(TAU - dp));
                            }
                            (Fate::Disk { r_m: r1, g: g1 }, Fate::Disk { r_m: r2, g: g2 }) => {
                                d_r = d_r.max((r1 - r2).abs() / r1);
                                d_g = d_g.max((g1 - g2).abs());
                            }
                            (Fate::Captured, Fate::Captured) => {}
                            other => panic!("{other:?}"),
                        }
                    }
                }
            }
        }
        println!("{n} rays: sky {d_sky:.2e} rad, disk r {d_r:.2e} rel, g {d_g:.2e}");
        assert!(d_sky < 1e-7 && d_r < 1e-8 && d_g < 1e-8);
    }
}
