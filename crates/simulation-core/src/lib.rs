//! Isolated Newtonian velocity Verlet. See docs/SCIENCE.md for validity limits.
#![forbid(unsafe_code)]

/// CODATA 2018 gravitational constant in m³ kg⁻¹ s⁻².
pub const G: f64 = 6.67430e-11;
const MAX_BODIES: usize = 16;
const MAX_LOCAL_PHASE: f64 = 0.1;
const MAX_FRACTIONAL_TRAVEL: f64 = 0.1;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Body {
    pub mass_kg: f64,
    pub radius_m: f64,
    pub position_m: [f64; 3],
    pub velocity_m_s: [f64; 3],
}

#[derive(Debug, PartialEq, Eq)]
pub enum Error {
    InvalidInput,
    /// Contact occurred or the chosen timestep cannot resolve the pair.
    CloseEncounter,
    NumericalFailure,
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(match self {
            Self::InvalidInput => "invalid body data, body count or time step",
            Self::CloseEncounter => "contact or unresolved relative motion at this time step",
            Self::NumericalFailure => "numerical failure in the simulation state or diagnostics",
        })
    }
}

impl std::error::Error for Error {}

#[derive(Clone, Debug)]
pub struct System {
    bodies: Vec<Body>,
    step_s: f64,
}

impl System {
    /// Establish an inertial system with fixed step duration in seconds.
    pub fn new(bodies: Vec<Body>, step_s: f64) -> Result<Self, Error> {
        if !(2..=MAX_BODIES).contains(&bodies.len())
            || !step_s.is_finite()
            || step_s <= 0.0
            || bodies.iter().any(|b| {
                !b.mass_kg.is_finite()
                    || b.mass_kg <= 0.0
                    || !b.radius_m.is_finite()
                    || b.radius_m <= 0.0
                    || !finite(b.position_m)
                    || !finite(b.velocity_m_s)
            })
        {
            return Err(Error::InvalidInput);
        }
        let system = Self { bodies, step_s };
        system.accelerations()?;
        system.check_diagnostics()?;
        Ok(system)
    }

    /// Read in original input order, which determines body identity.
    pub fn bodies(&self) -> &[Body] {
        &self.bodies
    }

    /// Advance exactly one interval, committing only a fully validated state.
    pub fn step(&mut self) -> Result<(), Error> {
        let mut next = self.clone();
        next.half_kick()?;
        next.check_drift()?;
        for b in &mut next.bodies {
            for (x, v) in b.position_m.iter_mut().zip(b.velocity_m_s) {
                *x += v * self.step_s;
            }
            if !finite(b.position_m) {
                return Err(Error::NumericalFailure);
            }
        }
        next.half_kick()?;
        next.check_diagnostics()?;
        *self = next;
        Ok(())
    }

    fn accelerations(&self) -> Result<[[f64; 3]; MAX_BODIES], Error> {
        let mut a = [[0.0; 3]; MAX_BODIES];
        for (i, j) in self.pairs() {
            let (left, right) = (&self.bodies[i], &self.bodies[j]);
            let d = difference(right.position_m, left.position_m);
            let r = norm(d);
            if r <= left.radius_m + right.radius_m {
                return Err(Error::CloseEncounter);
            }
            let factor = G / r / r / r;
            if !factor.is_finite() || factor <= 0.0 {
                return Err(Error::NumericalFailure);
            }
            if self.step_s * (factor * (left.mass_kg + right.mass_kg)).sqrt() > MAX_LOCAL_PHASE {
                return Err(Error::CloseEncounter);
            }
            for (axis, offset) in d.into_iter().enumerate() {
                let field = factor * offset;
                a[i][axis] += field * right.mass_kg;
                a[j][axis] -= field * left.mass_kg;
            }
        }
        if !a.iter().copied().all(finite) {
            return Err(Error::NumericalFailure);
        }
        Ok(a)
    }

    fn half_kick(&mut self) -> Result<(), Error> {
        let accelerations = self.accelerations()?;
        for (b, a) in self.bodies.iter_mut().zip(accelerations) {
            for (v, component) in b.velocity_m_s.iter_mut().zip(a) {
                *v += 0.5 * self.step_s * component;
            }
            if !finite(b.velocity_m_s) {
                return Err(Error::NumericalFailure);
            }
        }
        Ok(())
    }

    fn check_drift(&self) -> Result<(), Error> {
        for (i, j) in self.pairs() {
            let (left, right) = (&self.bodies[i], &self.bodies[j]);
            let r = norm(difference(left.position_m, right.position_m));
            let travel = self.step_s * norm(difference(left.velocity_m_s, right.velocity_m_s));
            let gap = r - (left.radius_m + right.radius_m);
            // Conservatively reject even oblique passes if contact is possible.
            if travel > MAX_FRACTIONAL_TRAVEL * r || travel >= gap {
                return Err(Error::CloseEncounter);
            }
        }
        Ok(())
    }

    fn pairs(&self) -> impl Iterator<Item = (usize, usize)> {
        let n = self.bodies.len();
        (0..n).flat_map(move |i| (i + 1..n).map(move |j| (i, j)))
    }

    fn check_diagnostics(&self) -> Result<(), Error> {
        if !self.energy_j().is_finite()
            || !finite(self.momentum())
            || !finite(self.angular_momentum())
        {
            return Err(Error::NumericalFailure);
        }
        Ok(())
    }

    /// Total kinetic plus pair potential energy in joules.
    pub fn energy_j(&self) -> f64 {
        let kinetic: f64 = self
            .bodies
            .iter()
            .map(|b| 0.5 * b.mass_kg * b.velocity_m_s.iter().map(|v| v * v).sum::<f64>())
            .sum();
        let binding: f64 = self
            .pairs()
            .map(|(i, j)| {
                let (left, right) = (&self.bodies[i], &self.bodies[j]);
                G * left.mass_kg * right.mass_kg
                    / norm(difference(left.position_m, right.position_m))
            })
            .sum();
        kinetic - binding
    }

    /// Total linear momentum in kg m/s.
    pub fn momentum(&self) -> [f64; 3] {
        std::array::from_fn(|i| {
            self.bodies
                .iter()
                .map(|b| b.mass_kg * b.velocity_m_s[i])
                .sum()
        })
    }

    /// Angular momentum about the inertial origin in kg m²/s.
    pub fn angular_momentum(&self) -> [f64; 3] {
        std::array::from_fn(|i| {
            let j = (i + 1) % 3;
            let k = (i + 2) % 3;
            self.bodies
                .iter()
                .map(|b| {
                    b.mass_kg
                        * (b.position_m[j] * b.velocity_m_s[k]
                            - b.position_m[k] * b.velocity_m_s[j])
                })
                .sum()
        })
    }
}

fn finite(v: [f64; 3]) -> bool {
    v.into_iter().all(f64::is_finite)
}

fn difference(a: [f64; 3], b: [f64; 3]) -> [f64; 3] {
    std::array::from_fn(|i| a[i] - b[i])
}

fn norm(v: [f64; 3]) -> f64 {
    v.iter().map(|x| x * x).sum::<f64>().sqrt()
}
