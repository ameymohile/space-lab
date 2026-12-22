//! galaxy-v1 restricted N-body encounter (docs/contracts/galaxy-v1.md,
//! docs/models/GALAXY.md), in the style of Toomre & Toomre (1972, ApJ 178,
//! 623). Two galaxies are point masses under mutual (optionally Plummer
//! softened) gravity. Each carries a disk of massless test particles that
//! feel both centres and not each other. No dark-matter halo dynamics, no
//! disk self-gravity, no gas.
//!
//! Units: kpc, Myr, M☉. The state is separate from the solar-system Lab and
//! lives in its own `thread_local`.
//!
//! `#[no_mangle]` is reported by the `unsafe_code` lint (see the crate docs).
//! These symbols use the unique `gal_` prefix, take and return only scalars,
//! and contain no `unsafe` blocks.
#![allow(unsafe_code)]

use std::cell::RefCell;
use std::f64::consts::PI;

use crate::Status;

/// G in kpc³ M☉⁻¹ Myr⁻², from GM☉ (IAU 2015 B3 nominal 1.3271244e20 m³ s⁻²),
/// 1 Myr = 3.15576e13 s (Julian) and 1 kpc = 3.0856775814913673e19 m (IAU
/// 2012 au, pc = 648000/π au). See GALAXY.md for the arithmetic.
pub const G: f64 = 4.498_502_15e-12;

/// Parameter limits for `gal_reset` and `gal_step` (GALAXY.md, "Limits").
pub const MASS_MIN: f64 = 1e6;
pub const MASS_MAX: f64 = 1e14;
pub const R_PERI_MIN: f64 = 0.1;
pub const R_PERI_MAX: f64 = 1e5;
pub const E_MAX: f64 = 10.0;
pub const INCL_ABS_MAX: f64 = 360.0;
pub const N_PER_DISK_MAX: u32 = 5000;
pub const DISK_R_MIN: f64 = 0.1;
pub const DISK_R_MAX: f64 = 200.0;
pub const SOFTENING_MAX: f64 = 100.0;
pub const STEPS_MAX: u32 = 10_000;
pub const DT_MAX: f64 = 10.0;

/// Centre substep: h ≤ ETA · √(r³ / GM), where r is the softened separation.
const ETA: f64 = 0.002;
const MAX_SUBSTEPS: u32 = 100_000;
/// Pericentre is reached this many outer-ring periods (of the heavier galaxy)
/// after t = 0, or at half an orbit for bound orbits whose half period is
/// shorter.
const PERI_DELAY_PERIODS: f64 = 2.0;

pub type V3 = [f64; 3];

fn sub(a: V3, b: V3) -> V3 {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}
fn add_scaled(a: V3, b: V3, s: f64) -> V3 {
    [a[0] + s * b[0], a[1] + s * b[1], a[2] + s * b[2]]
}
fn dot(a: V3, b: V3) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}
fn scale(a: V3, s: f64) -> V3 {
    [a[0] * s, a[1] * s, a[2] * s]
}

/// Encounter parameters, as passed to `gal_reset`.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Params {
    pub m1: f64,
    pub m2: f64,
    pub r_peri_kpc: f64,
    pub e: f64,
    pub incl1_deg: f64,
    pub incl2_deg: f64,
    pub n_per_disk: u32,
    pub disk_r_kpc: f64,
    pub softening_kpc: f64,
    pub seed: u32,
}

impl Params {
    fn valid(&self) -> bool {
        let in_range = |x: f64, lo: f64, hi: f64| x.is_finite() && x >= lo && x <= hi;
        in_range(self.m1, MASS_MIN, MASS_MAX)
            && in_range(self.m2, MASS_MIN, MASS_MAX)
            && in_range(self.r_peri_kpc, R_PERI_MIN, R_PERI_MAX)
            && in_range(self.e, 0.0, E_MAX)
            && in_range(self.incl1_deg, -INCL_ABS_MAX, INCL_ABS_MAX)
            && in_range(self.incl2_deg, -INCL_ABS_MAX, INCL_ABS_MAX)
            && (1..=N_PER_DISK_MAX).contains(&self.n_per_disk)
            && in_range(self.disk_r_kpc, DISK_R_MIN, DISK_R_MAX)
            && in_range(self.softening_kpc, 0.0, SOFTENING_MAX)
    }
}

/// Analytic two-body relative orbit (separation vector x2 − x1) in the xy
/// plane, pericentre on +x, angular momentum along +z.
#[derive(Clone, Copy, Debug)]
pub struct Orbit {
    pub mu: f64,
    pub q: f64,
    pub e: f64,
}

impl Orbit {
    fn p(&self) -> f64 {
        self.q * (1.0 + self.e)
    }

    /// Time since pericentre at true anomaly f (negative before pericentre).
    /// f is within (−f_max, f_max) (`f_max`), or exactly ±π for bound orbits.
    pub fn time_from_peri(&self, f: f64) -> f64 {
        let e = self.e;
        let mu = self.mu;
        if (e - 1.0).abs() < 1e-12 {
            // Barker's equation.
            let d = (0.5 * f).tan();
            let p = self.p();
            0.5 * (p * p * p / mu).sqrt() * (d + d * d * d / 3.0)
        } else if e < 1.0 {
            let a = self.q / (1.0 - e);
            let n = (a * a * a / mu).sqrt();
            if f.abs() >= PI {
                return f.signum() * PI * n;
            }
            let ecc = 2.0 * (((1.0 - e) / (1.0 + e)).sqrt() * (0.5 * f).tan()).atan();
            (ecc - e * ecc.sin()) * n
        } else {
            let a = self.q / (e - 1.0);
            let h = 2.0 * (((e - 1.0) / (e + 1.0)).sqrt() * (0.5 * f).tan()).atanh();
            (e * h.sinh() - h) * (a * a * a / mu).sqrt()
        }
    }

    /// Largest |f|: π for bound and (within the same ±1e-12 band as
    /// `time_from_peri`'s Barker branch) parabolic orbits, the asymptote
    /// arccos(−1/e) for hyperbolic ones.
    pub fn f_max(&self) -> f64 {
        if self.e < 1.0 + 1e-12 {
            PI
        } else {
            (-1.0 / self.e).acos()
        }
    }

    /// True anomaly at time t from pericentre (t < 0 before), by bisection.
    /// Bound orbits are limited to |t| ≤ half a period.
    pub fn anomaly_at(&self, t: f64) -> f64 {
        let fm = self.f_max();
        let (mut lo, mut hi) = if t < 0.0 { (-fm, 0.0) } else { (0.0, fm) };
        if self.e < 1.0 - 1e-12 && t.abs() >= self.time_from_peri(PI) {
            return t.signum() * PI;
        }
        for _ in 0..200 {
            let mid = 0.5 * (lo + hi);
            if self.time_from_peri(mid) < t {
                lo = mid;
            } else {
                hi = mid;
            }
        }
        0.5 * (lo + hi)
    }

    /// Relative position and velocity at true anomaly f.
    pub fn state(&self, f: f64) -> (V3, V3) {
        let p = self.p();
        let r = p / (1.0 + self.e * f.cos());
        let vs = (self.mu / p).sqrt();
        (
            [r * f.cos(), r * f.sin(), 0.0],
            [-vs * f.sin(), vs * (self.e + f.cos()), 0.0],
        )
    }
}

/// splitmix64, for deterministic ring phases from the u32 seed.
struct Rng(u64);
impl Rng {
    fn next_f64(&mut self) -> f64 {
        self.0 = self.0.wrapping_add(0x9e37_79b9_7f4a_7c15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
        z ^= z >> 31;
        (z >> 11) as f64 / (1u64 << 53) as f64
    }
}

/// Ring radii (fractions of disk_r, 0.2 to 1.0) and particle counts per ring.
/// K = max(1, ⌊√(n/3)⌋) rings; counts are proportional to radius (uniform
/// spacing along every ring), rounded by largest remainder to sum to n.
pub fn rings(n: u32) -> Vec<(f64, u32)> {
    let n = n as usize;
    let k = ((n as f64 / 3.0).sqrt().floor() as usize).clamp(1, n);
    let radii: Vec<f64> = (0..k)
        .map(|i| {
            if k == 1 {
                0.6
            } else {
                0.2 + 0.8 * i as f64 / (k - 1) as f64
            }
        })
        .collect();
    let total: f64 = radii.iter().sum();
    let exact: Vec<f64> = radii.iter().map(|r| n as f64 * r / total).collect();
    let mut counts: Vec<usize> = exact.iter().map(|x| x.floor() as usize).collect();
    let mut left = n - counts.iter().sum::<usize>();
    let mut order: Vec<usize> = (0..k).collect();
    order.sort_by(|&a, &b| {
        let ra = exact[a] - exact[a].floor();
        let rb = exact[b] - exact[b].floor();
        rb.total_cmp(&ra).then(a.cmp(&b))
    });
    for &i in &order {
        if left == 0 {
            break;
        }
        counts[i] += 1;
        left -= 1;
    }
    radii
        .into_iter()
        .zip(counts)
        .map(|(r, c)| (r, c as u32))
        .collect()
}

/// The encounter state. Positions and velocities in kpc and kpc/Myr, frame
/// origin at the centres' initial barycentre (at rest).
#[derive(Clone, Debug)]
pub struct Galaxy {
    pub params: Params,
    pub mass: [f64; 2],
    pub centre_x: [V3; 2],
    pub centre_v: [V3; 2],
    /// Particle positions; disk 1 first, then disk 2.
    pub px: Vec<V3>,
    pub pv: Vec<V3>,
    pub time_myr: f64,
    /// Time of the analytic pericentre (unsoftened two-body orbit).
    pub peri_time_myr: f64,
    energy0: f64,
    energy_scale: f64,
    positions_f32: Vec<f32>,
}

impl Galaxy {
    /// Builds the initial state. INVALID for parameters outside the limits.
    pub fn new(p: Params) -> Result<Galaxy, Status> {
        if !p.valid() {
            return Err(Status::Invalid);
        }
        let m = [p.m1, p.m2];
        let mtot = p.m1 + p.m2;
        let orbit = Orbit {
            mu: G * mtot,
            q: p.r_peri_kpc,
            e: p.e,
        };
        let heavier = p.m1.max(p.m2);
        let outer_period = 2.0 * PI * (p.disk_r_kpc.powi(3) / (G * heavier)).sqrt();
        let f0 = orbit.anomaly_at(-PERI_DELAY_PERIODS * outer_period);
        let peri_time = -orbit.time_from_peri(f0);
        let (r_rel, v_rel) = orbit.state(f0);
        let centre_x = [scale(r_rel, -p.m2 / mtot), scale(r_rel, p.m1 / mtot)];
        let centre_v = [scale(v_rel, -p.m2 / mtot), scale(v_rel, p.m1 / mtot)];

        let mut rng = Rng(u64::from(p.seed) ^ 0x5eed_0057_6a1a_c7ee);
        let eps2 = p.softening_kpc * p.softening_kpc;
        let n_total = 2 * p.n_per_disk as usize;
        let mut px = Vec::with_capacity(n_total);
        let mut pv = Vec::with_capacity(n_total);
        let ring_list = rings(p.n_per_disk);
        for (g, incl) in [p.incl1_deg, p.incl2_deg].into_iter().enumerate() {
            // Disk spin axis: +z tilted by incl about +x (the pericentre
            // direction). In-plane unit vectors u = x̂, w = spin × x̂.
            let (s, c) = incl.to_radians().sin_cos();
            let u: V3 = [1.0, 0.0, 0.0];
            let w: V3 = [0.0, c, s];
            for &(frac, count) in &ring_list {
                let r = frac * p.disk_r_kpc;
                let v = (G * m[g] * r * r / (r * r + eps2).powf(1.5)).sqrt();
                let phase = 2.0 * PI * rng.next_f64();
                for j in 0..count {
                    let a = phase + 2.0 * PI * f64::from(j) / f64::from(count);
                    let (sa, ca) = a.sin_cos();
                    let radial = add_scaled(scale(u, ca), w, sa);
                    let tangential = add_scaled(scale(u, -sa), w, ca);
                    px.push(add_scaled(centre_x[g], radial, r));
                    pv.push(add_scaled(centre_v[g], tangential, v));
                }
            }
        }
        let mut gal = Galaxy {
            params: p,
            mass: m,
            centre_x,
            centre_v,
            px,
            pv,
            time_myr: 0.0,
            peri_time_myr: peri_time,
            energy0: 0.0,
            energy_scale: 1.0,
            positions_f32: vec![0.0; 3 * n_total],
        };
        let (e0, scale0) = gal.energy_parts();
        gal.energy0 = e0;
        gal.energy_scale = scale0;
        gal.refresh_positions();
        if !gal.finite() {
            return Err(Status::Numerical);
        }
        Ok(gal)
    }

    fn eps2(&self) -> f64 {
        self.params.softening_kpc * self.params.softening_kpc
    }

    /// (E, K + |U|) of the two centres, softened like the dynamics.
    fn energy_parts(&self) -> (f64, f64) {
        let k = 0.5 * self.mass[0] * dot(self.centre_v[0], self.centre_v[0])
            + 0.5 * self.mass[1] * dot(self.centre_v[1], self.centre_v[1]);
        let d = sub(self.centre_x[1], self.centre_x[0]);
        let u = -G * self.mass[0] * self.mass[1] / (dot(d, d) + self.eps2()).sqrt();
        (k + u, k + u.abs())
    }

    /// (E − E₀) / (K₀ + |U₀|) for the two centres. The denominator is used
    /// instead of |E₀| because E₀ = 0 for a parabolic orbit.
    pub fn energy_drift(&self) -> f64 {
        (self.energy_parts().0 - self.energy0) / self.energy_scale
    }

    /// Accelerations of centre 1 and centre 2 at positions x.
    fn centre_acc(&self, x: &[V3; 2]) -> [V3; 2] {
        let d = sub(x[1], x[0]);
        let r2 = dot(d, d) + self.eps2();
        let inv3 = 1.0 / (r2 * r2.sqrt());
        [
            scale(d, G * self.mass[1] * inv3),
            scale(d, -G * self.mass[0] * inv3),
        ]
    }

    fn particle_acc(&self, x: V3, c: &[V3; 2]) -> V3 {
        let eps2 = self.eps2();
        let mut a = [0.0; 3];
        for g in 0..2 {
            let d = sub(c[g], x);
            let r2 = dot(d, d) + eps2;
            a = add_scaled(a, d, G * self.mass[g] / (r2 * r2.sqrt()));
        }
        a
    }

    /// Centre substeps for a step of dt: ⌈dt / (ETA √(r³/GM))⌉, at least 1.
    pub fn substeps(&self, dt: f64) -> u32 {
        let d = sub(self.centre_x[1], self.centre_x[0]);
        let r2 = dot(d, d) + self.eps2();
        let t_dyn = (r2 * r2.sqrt() / (G * (self.mass[0] + self.mass[1]))).sqrt();
        let n = (dt / (ETA * t_dyn)).ceil();
        if n.is_finite() {
            n.clamp(1.0, f64::from(MAX_SUBSTEPS)) as u32
        } else {
            MAX_SUBSTEPS
        }
    }

    /// One KDK step of dt. Particles are kicked by the centres at t and at
    /// t + dt; the centres advance by their own KDK substeps in between.
    fn step_once(&mut self, dt: f64) {
        let c0 = self.centre_x;
        for i in 0..self.px.len() {
            let a = self.particle_acc(self.px[i], &c0);
            self.pv[i] = add_scaled(self.pv[i], a, 0.5 * dt);
            self.px[i] = add_scaled(self.px[i], self.pv[i], dt);
        }
        let n = self.substeps(dt);
        let h = dt / f64::from(n);
        let mut a = self.centre_acc(&self.centre_x);
        for _ in 0..n {
            for g in 0..2 {
                self.centre_v[g] = add_scaled(self.centre_v[g], a[g], 0.5 * h);
                self.centre_x[g] = add_scaled(self.centre_x[g], self.centre_v[g], h);
            }
            a = self.centre_acc(&self.centre_x);
            for g in 0..2 {
                self.centre_v[g] = add_scaled(self.centre_v[g], a[g], 0.5 * h);
            }
        }
        let c1 = self.centre_x;
        for i in 0..self.px.len() {
            let a = self.particle_acc(self.px[i], &c1);
            self.pv[i] = add_scaled(self.pv[i], a, 0.5 * dt);
        }
        self.time_myr += dt;
    }

    fn finite(&self) -> bool {
        let ok = |v: &V3| v.iter().all(|x| x.is_finite());
        self.centre_x.iter().all(ok)
            && self.centre_v.iter().all(ok)
            && self.px.iter().all(ok)
            && self.pv.iter().all(ok)
    }

    fn refresh_positions(&mut self) {
        for (i, x) in self.px.iter().enumerate() {
            for k in 0..3 {
                self.positions_f32[3 * i + k] = x[k] as f32;
            }
        }
    }

    /// Advances n steps of dt Myr. INVALID (state unchanged) for n > 10000 or
    /// dt outside (0, 10] Myr. NUMERICAL if any value stops being finite; the
    /// state then rolls back to the start of the call.
    pub fn step(&mut self, n: u32, dt: f64) -> Result<(), Status> {
        if n > STEPS_MAX || !(dt.is_finite() && dt > 0.0 && dt <= DT_MAX) {
            return Err(Status::Invalid);
        }
        if n == 0 {
            return Ok(());
        }
        let backup = (
            self.centre_x,
            self.centre_v,
            self.px.clone(),
            self.pv.clone(),
            self.time_myr,
        );
        for _ in 0..n {
            self.step_once(dt);
        }
        if !self.finite() {
            (
                self.centre_x,
                self.centre_v,
                self.px,
                self.pv,
                self.time_myr,
            ) = backup;
            return Err(Status::Numerical);
        }
        self.refresh_positions();
        Ok(())
    }

    /// f32 xyz triples of every particle (disk 1 first), in kpc.
    pub fn positions(&self) -> &[f32] {
        &self.positions_f32
    }
}

thread_local! {
    static GALAXY: RefCell<Option<Galaxy>> = const { RefCell::new(None) };
}

fn with_galaxy<T>(missing: T, f: impl FnOnce(&mut Galaxy) -> T) -> T {
    GALAXY.with(|cell| match cell.borrow_mut().as_mut() {
        Some(g) => f(g),
        None => missing,
    })
}

/// Builds a new encounter. Atomic: on INVALID the previous one is kept.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub extern "C" fn gal_reset(
    m1: f64,
    m2: f64,
    r_peri_kpc: f64,
    e: f64,
    incl1_deg: f64,
    incl2_deg: f64,
    n_per_disk: u32,
    disk_r_kpc: f64,
    softening_kpc: f64,
    seed: u32,
) -> i32 {
    let params = Params {
        m1,
        m2,
        r_peri_kpc,
        e,
        incl1_deg,
        incl2_deg,
        n_per_disk,
        disk_r_kpc,
        softening_kpc,
        seed,
    };
    match Galaxy::new(params) {
        Ok(g) => {
            GALAXY.with(|cell| *cell.borrow_mut() = Some(g));
            Status::Ok as i32
        }
        Err(s) => s as i32,
    }
}

#[no_mangle]
pub extern "C" fn gal_step(n: u32, dt_myr: f64) -> i32 {
    with_galaxy(Status::NotReady as i32, |g| match g.step(n, dt_myr) {
        Ok(()) => Status::Ok as i32,
        Err(s) => s as i32,
    })
}

#[no_mangle]
pub extern "C" fn gal_time_myr() -> f64 {
    with_galaxy(f64::NAN, |g| g.time_myr)
}

#[no_mangle]
pub extern "C" fn gal_count() -> u32 {
    with_galaxy(0, |g| g.px.len() as u32)
}

#[no_mangle]
pub extern "C" fn gal_centre(i: u32, axis: u32) -> f64 {
    with_galaxy(f64::NAN, |g| {
        g.centre_x
            .get(i as usize)
            .and_then(|c| c.get(axis as usize))
            .copied()
            .unwrap_or(f64::NAN)
    })
}

/// Pointer to `3 × gal_count()` f32 values in linear memory; 0 before
/// `gal_reset`. Valid until the next `gal_*` call.
#[no_mangle]
pub extern "C" fn gal_positions_ptr() -> u32 {
    with_galaxy(0, |g| g.positions().as_ptr() as usize as u32)
}

#[no_mangle]
pub extern "C" fn gal_energy_drift() -> f64 {
    with_galaxy(f64::NAN, |g| g.energy_drift())
}
