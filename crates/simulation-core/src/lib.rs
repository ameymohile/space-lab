//! Isolated Newtonian velocity Verlet. See docs/SCIENCE.md for validity limits.
#![forbid(unsafe_code)]

/// CODATA 2018 gravitational constant in m³ kg⁻¹ s⁻².
pub const G: f64 = 6.67430e-11;
/// Speed of light in vacuum, exact by the SI definition of the metre, in m/s.
pub const C_M_S: f64 = 299_792_458.0;
const MAX_BODIES: usize = 16;
const MAX_LOCAL_PHASE: f64 = 0.1;
const MAX_FRACTIONAL_TRAVEL: f64 = 0.1;
/// Deepest bisection of one interval in `step_substepped`, so substeps are at least h/4096.
pub const MAX_SUBSTEP_DEPTH: u32 = 12;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Body {
    pub mass_kg: f64,
    pub radius_m: f64,
    pub position_m: [f64; 3],
    pub velocity_m_s: [f64; 3],
}

impl Body {
    fn valid(&self) -> bool {
        self.mass_kg.is_finite()
            && self.mass_kg > 0.0
            && self.radius_m.is_finite()
            && self.radius_m > 0.0
            && finite(self.position_m)
            && finite(self.velocity_m_s)
    }
}

/// Indices immediately before this removal. Replay events in the order returned.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Merge {
    pub survivor: usize,
    pub absorbed: usize,
}

/// Cost of one `step_substepped` interval.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct StepStats {
    /// Accepted velocity Verlet substeps: 1 when the interval needed no subdivision,
    /// at most 2^MAX_SUBSTEP_DEPTH. Rejected trials are not counted.
    pub substeps: u32,
    /// Shortest accepted substep in seconds, h / 2^depth.
    pub min_substep_s: f64,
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

// Keep the offending pair private so v1 callers still see the same errors.
enum StepFailure {
    Contact(usize, usize),
    Unresolved(usize, usize),
    /// The substep's straight drift path enters contact (substepping only).
    DriftContact(usize, usize),
    InvalidInput,
    NumericalFailure,
}

impl From<StepFailure> for Error {
    fn from(failure: StepFailure) -> Self {
        match failure {
            StepFailure::Contact(..)
            | StepFailure::Unresolved(..)
            | StepFailure::DriftContact(..) => Self::CloseEncounter,
            StepFailure::InvalidInput => Self::InvalidInput,
            StepFailure::NumericalFailure => Self::NumericalFailure,
        }
    }
}

#[derive(Clone, Debug)]
pub struct System {
    bodies: Vec<Body>,
    /// Per-body compact flag (black hole), parallel to `bodies`. Kept out of
    /// `Body` so existing struct literals stay source-compatible.
    compact: Vec<bool>,
    step_s: f64,
}

impl System {
    /// Establish an inertial system with fixed step duration in seconds.
    pub fn new(bodies: Vec<Body>, step_s: f64) -> Result<Self, Error> {
        Self::build(bodies, step_s, step_s)
    }

    /// Like `new`, but the local phase guard need only pass at the finest substep
    /// h/4096, so a pair `new` rejects can start under `step_substepped`.
    /// `step` and `step_merging` keep their v1 and v2 guards on such a system.
    pub fn with_substeps(bodies: Vec<Body>, step_s: f64) -> Result<Self, Error> {
        Self::build(bodies, step_s, finest_substep(step_s))
    }

    fn build(bodies: Vec<Body>, step_s: f64, phase_dt: f64) -> Result<Self, Error> {
        if !(2..=MAX_BODIES).contains(&bodies.len())
            || !step_s.is_finite()
            || step_s <= 0.0
            || !bodies.iter().all(Body::valid)
        {
            return Err(Error::InvalidInput);
        }
        let compact = vec![false; bodies.len()];
        let system = Self {
            bodies,
            compact,
            step_s,
        };
        system.accelerations(phase_dt)?;
        system.check_diagnostics()?;
        Ok(system)
    }

    /// Read in original input order, which determines body identity.
    pub fn bodies(&self) -> &[Body] {
        &self.bodies
    }

    /// Compact flags in body order; every body starts non-compact.
    pub fn compact(&self) -> &[bool] {
        &self.compact
    }

    /// Mark one body as compact (a black hole) or not. Only the merge rule
    /// reads the flag: a compact body survives a merge with a non-compact one
    /// whatever the masses, and a compact survivor's radius becomes 2GM/c² at
    /// the merged mass. The body's current radius is left as given. Refuses
    /// an invalid index without changing anything.
    pub fn set_compact(&mut self, index: usize, compact: bool) -> Result<(), Error> {
        let flag = self.compact.get_mut(index).ok_or(Error::InvalidInput)?;
        *flag = compact;
        Ok(())
    }

    /// Replace one body's contact radius, for callers whose merge rule differs
    /// from the volume sum (a black hole keeps 2GM/c²). Refuses an invalid
    /// index or radius. No other state changes; a radius that now overlaps a
    /// neighbour is handled as contact by the next merging step.
    pub fn set_radius(&mut self, index: usize, radius_m: f64) -> Result<(), Error> {
        let body = self.bodies.get_mut(index).ok_or(Error::InvalidInput)?;
        if !radius_m.is_finite() || radius_m <= 0.0 {
            return Err(Error::InvalidInput);
        }
        body.radius_m = radius_m;
        Ok(())
    }

    /// Advance exactly one interval, committing only a fully validated state.
    pub fn step(&mut self) -> Result<(), Error> {
        *self = self.trial_step()?;
        Ok(())
    }

    /// Merge contact or unresolved approach, then retry from the start of the interval.
    /// Approach requires negative radial velocity before the trial's first kick.
    /// The more massive body survives a perfectly inelastic merge (lower index on ties),
    /// except that a compact body always survives a non-compact one (see `merge`).
    /// The last pair merges without a drift. Both step methods then return InvalidInput.
    /// Any error discards all tentative merges and motion.
    pub fn step_merging(&mut self) -> Result<Vec<Merge>, Error> {
        let mut events = Vec::new();
        let mut current = std::borrow::Cow::Borrowed(&*self);
        loop {
            let (i, j) = match current.trial_step() {
                Ok(next) => {
                    *self = next;
                    return Ok(events);
                }
                Err(StepFailure::Contact(i, j)) => (i, j),
                Err(StepFailure::Unresolved(i, j)) if current.approaching(i, j) => (i, j),
                Err(failure) => return Err(failure.into()),
            };

            // Each retry removes one body, so there are at most N - 2 retries.
            events.push(current.to_mut().merge(i, j)?);
            if current.bodies.len() == 1 {
                current.check_diagnostics()?;
                *self = current.into_owned();
                return Ok(events);
            }
        }
    }

    /// Advance exactly one interval h, bisecting it into symmetric velocity Verlet
    /// substeps wherever a guard trips, down to h/4096. Contact uses the exact straight
    /// drift path of each substep instead of the triangle-inequality gap guard.
    /// A pair merges only on contact at the start of a substep or, at the deepest
    /// level, when that substep's drift path touches. Merging then retries the same
    /// substep. A remnant left alone drifts freely to the end of the interval, and
    /// later steps return InvalidInput. An unresolved pair at h/4096 returns
    /// CloseEncounter. Any error discards all tentative merges and motion.
    pub fn step_substepped(&mut self) -> Result<(Vec<Merge>, StepStats), Error> {
        if self.bodies.len() < 2 {
            return Err(Error::InvalidInput);
        }
        let mut next = self.clone();
        let mut events = Vec::new();
        let mut stats = StepStats {
            substeps: 0,
            min_substep_s: self.step_s,
        };
        next.advance(self.step_s, 0, &mut events, &mut stats)?;
        *self = next;
        Ok((events, stats))
    }

    fn advance(
        &mut self,
        dt: f64,
        depth: u32,
        events: &mut Vec<Merge>,
        stats: &mut StepStats,
    ) -> Result<(), Error> {
        loop {
            match self.substep_trial(dt) {
                Ok(next) => {
                    *self = next;
                    stats.substeps += 1;
                    stats.min_substep_s = stats.min_substep_s.min(dt);
                    return Ok(());
                }
                Err(StepFailure::Unresolved(..) | StepFailure::DriftContact(..))
                    if depth < MAX_SUBSTEP_DEPTH =>
                {
                    // Halving is exact in binary64, so the substeps sum to h exactly.
                    self.advance(0.5 * dt, depth + 1, events, stats)?;
                    return self.advance(0.5 * dt, depth + 1, events, stats);
                }
                Err(StepFailure::Contact(i, j) | StepFailure::DriftContact(i, j)) => {
                    events.push(self.merge(i, j)?);
                }
                Err(failure) => return Err(failure.into()),
            }
        }
    }

    /// One velocity Verlet substep of dt. A lone body drifts exactly.
    fn substep_trial(&self, dt: f64) -> Result<Self, StepFailure> {
        let mut next = self.clone();
        next.half_kick(dt)?;
        next.check_drift_path(dt)?;
        next.drift(dt)?;
        next.half_kick(dt)?;
        next.check_diagnostics()?;
        Ok(next)
    }

    /// Contact anywhere on the straight relative drift path takes precedence over
    /// the fractional travel guard, so a touching pair is never reported as merely
    /// unresolved.
    fn check_drift_path(&self, dt: f64) -> Result<(), StepFailure> {
        let mut unresolved = None;
        for (i, j) in self.pairs() {
            let (left, right) = (&self.bodies[i], &self.bodies[j]);
            let d = difference(right.position_m, left.position_m);
            let w = difference(right.velocity_m_s, left.velocity_m_s);
            let w2: f64 = w.iter().map(|x| x * x).sum();
            let closing: f64 = d.iter().zip(w).map(|(x, u)| x * u).sum();
            let t = if w2 > 0.0 {
                (-closing / w2).clamp(0.0, dt)
            } else {
                0.0
            };
            let closest = norm(std::array::from_fn(|k| d[k] + t * w[k]));
            if !closest.is_finite() {
                return Err(StepFailure::NumericalFailure);
            }
            if closest <= left.radius_m + right.radius_m {
                return Err(StepFailure::DriftContact(i, j));
            }
            if unresolved.is_none() && dt * w2.sqrt() > MAX_FRACTIONAL_TRAVEL * norm(d) {
                unresolved = Some(StepFailure::Unresolved(i, j));
            }
        }
        unresolved.map_or(Ok(()), Err)
    }

    fn approaching(&self, i: usize, j: usize) -> bool {
        let (a, b) = (&self.bodies[i], &self.bodies[j]);
        let d = difference(b.position_m, a.position_m);
        let v = difference(b.velocity_m_s, a.velocity_m_s);
        d.iter().zip(v).map(|(x, u)| x * u).sum::<f64>() < 0.0
    }

    /// Perfectly inelastic merge of pair (i, j). If exactly one body is compact
    /// it survives, whatever the masses; otherwise the more massive one does
    /// (lower index on ties). A compact survivor's radius is the Schwarzschild
    /// radius 2GM/c² at the merged mass, so later merges in the same interval
    /// see it; otherwise spherical volumes add.
    fn merge(&mut self, i: usize, j: usize) -> Result<Merge, Error> {
        let (a, b) = (self.bodies[i], self.bodies[j]);
        let keep_i = match (self.compact[i], self.compact[j]) {
            (true, false) => true,
            (false, true) => false,
            _ => a.mass_kg >= b.mass_kg,
        };
        let (survivor, absorbed) = if keep_i { (i, j) } else { (j, i) };
        let compact = self.compact[survivor];
        let mass_kg = a.mass_kg + b.mass_kg;
        let weighted = |x: [f64; 3], y: [f64; 3]| {
            std::array::from_fn(|k| (a.mass_kg * x[k] + b.mass_kg * y[k]) / mass_kg)
        };
        let merged = Body {
            mass_kg,
            radius_m: if compact {
                2.0 * G * mass_kg / (C_M_S * C_M_S)
            } else {
                (a.radius_m.powi(3) + b.radius_m.powi(3)).cbrt()
            },
            position_m: weighted(a.position_m, b.position_m),
            velocity_m_s: weighted(a.velocity_m_s, b.velocity_m_s),
        };
        if !merged.valid() {
            return Err(Error::NumericalFailure);
        }
        self.bodies[survivor] = merged;
        self.bodies.remove(absorbed);
        self.compact.remove(absorbed);
        Ok(Merge { survivor, absorbed })
    }

    fn trial_step(&self) -> Result<Self, StepFailure> {
        if self.bodies.len() < 2 {
            return Err(StepFailure::InvalidInput);
        }
        let mut next = self.clone();
        next.half_kick(self.step_s)?;
        next.check_drift(self.step_s)?;
        next.drift(self.step_s)?;
        next.half_kick(self.step_s)?;
        next.check_diagnostics()?;
        Ok(next)
    }

    fn drift(&mut self, dt: f64) -> Result<(), StepFailure> {
        for b in &mut self.bodies {
            for (x, v) in b.position_m.iter_mut().zip(b.velocity_m_s) {
                *x += v * dt;
            }
            if !finite(b.position_m) {
                return Err(StepFailure::NumericalFailure);
            }
        }
        Ok(())
    }

    fn accelerations(&self, dt: f64) -> Result<[[f64; 3]; MAX_BODIES], StepFailure> {
        let mut a = [[0.0; 3]; MAX_BODIES];
        for (i, j) in self.pairs() {
            let (left, right) = (&self.bodies[i], &self.bodies[j]);
            let d = difference(right.position_m, left.position_m);
            let r = norm(d);
            if r <= left.radius_m + right.radius_m {
                return Err(StepFailure::Contact(i, j));
            }
            let factor = G / r / r / r;
            if !factor.is_finite() || factor <= 0.0 {
                return Err(StepFailure::NumericalFailure);
            }
            if dt * (factor * (left.mass_kg + right.mass_kg)).sqrt() > MAX_LOCAL_PHASE {
                return Err(StepFailure::Unresolved(i, j));
            }
            for (axis, offset) in d.into_iter().enumerate() {
                let field = factor * offset;
                a[i][axis] += field * right.mass_kg;
                a[j][axis] -= field * left.mass_kg;
            }
        }
        if !a.iter().copied().all(finite) {
            return Err(StepFailure::NumericalFailure);
        }
        Ok(a)
    }

    fn half_kick(&mut self, dt: f64) -> Result<(), StepFailure> {
        let accelerations = self.accelerations(dt)?;
        for (b, a) in self.bodies.iter_mut().zip(accelerations) {
            for (v, component) in b.velocity_m_s.iter_mut().zip(a) {
                *v += 0.5 * dt * component;
            }
            if !finite(b.velocity_m_s) {
                return Err(StepFailure::NumericalFailure);
            }
        }
        Ok(())
    }

    fn check_drift(&self, dt: f64) -> Result<(), StepFailure> {
        for (i, j) in self.pairs() {
            let (left, right) = (&self.bodies[i], &self.bodies[j]);
            let r = norm(difference(left.position_m, right.position_m));
            let travel = dt * norm(difference(left.velocity_m_s, right.velocity_m_s));
            let gap = r - (left.radius_m + right.radius_m);
            // Conservatively reject even oblique passes if contact is possible.
            if travel > MAX_FRACTIONAL_TRAVEL * r || travel >= gap {
                return Err(StepFailure::Unresolved(i, j));
            }
        }
        Ok(())
    }

    fn pairs(&self) -> impl Iterator<Item = (usize, usize)> {
        let n = self.bodies.len();
        (0..n).flat_map(move |i| (i + 1..n).map(move |j| (i, j)))
    }

    fn check_diagnostics(&self) -> Result<(), StepFailure> {
        if !self.energy_j().is_finite()
            || !finite(self.momentum())
            || !finite(self.angular_momentum())
        {
            return Err(StepFailure::NumericalFailure);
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

fn finest_substep(step_s: f64) -> f64 {
    step_s / f64::from(1u32 << MAX_SUBSTEP_DEPTH)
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
