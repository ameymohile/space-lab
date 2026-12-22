//! Pure inner-system lab: seed catalog, editable config, one `System` and its
//! conservation baselines. Implements docs/contracts/wasm-v1.md without any ABI
//! concerns, so it is tested natively. Seed provenance: docs/DATA_SOURCES.md.
#![forbid(unsafe_code)]

use simulation_core::{Body, Error, System, G};

/// Result codes shared with the ABI layer (wasm-v1 "Status codes").
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(i32)]
pub enum Status {
    Ok = 0,
    Invalid = 1,
    Encounter = 2,
    Numerical = 3,
    NotReady = 4,
}

impl From<Error> for Status {
    fn from(error: Error) -> Self {
        match error {
            Error::InvalidInput => Status::Invalid,
            Error::CloseEncounter => Status::Encounter,
            Error::NumericalFailure => Status::Numerical,
        }
    }
}

/// IAU 2012 Resolution B1 astronomical unit in m.
pub const AU_M: f64 = 149_597_870_700.0;
/// Fixed integration step in s.
pub const STEP_S: f64 = 3600.0;
pub const MAX_STEPS_PER_CALL: u32 = 20_000;
pub const MASS_SCALE_MIN: f64 = 0.1;
pub const MASS_SCALE_MAX: f64 = 10.0;
pub const ADD_ORBIT_MIN_M: f64 = 0.3 * AU_M;
pub const ADD_ORBIT_MAX_M: f64 = 2.0 * AU_M;
pub const ADD_MASS_MIN_EARTHS: f64 = 0.01;
pub const ADD_MASS_MAX_EARTHS: f64 = 10.0;
/// Golden angle in rad, as written in the contract. Synthetic phase spacing.
pub const GOLDEN_ANGLE_RAD: f64 = 2.399963;
pub const NOVA_NAME: &str = "Nova";
/// Phase slot of the generated body: after the four catalog planets.
const NOVA_SLOT: u32 = 5;

/// Published seed values. See docs/DATA_SOURCES.md for sources and caveats.
struct Seed {
    name: &'static str,
    gm_m3_s2: f64,
    radius_m: f64,
    orbit_m: f64,
}

const CATALOG: [Seed; 5] = [
    // GM: JPL SSD astro_par (DE440), published as 1.32712440041279419e20; the
    // literal below is the same binary64 value with the unrepresentable tail
    // dropped. Radius: IAU 2015 B3 nominal / NSSDC 695 700 km.
    Seed {
        name: "Sun",
        gm_m3_s2: 1.327_124_400_412_794_2e20,
        radius_m: 6.957e8,
        orbit_m: 0.0,
    },
    // GM: JPL DE440. Radius: JPL phys_par. a: JPL approx_pos Table 1 (J2000).
    Seed {
        name: "Mercury",
        gm_m3_s2: 2.203_186_855_1e13,
        radius_m: 2.4394e6,
        orbit_m: 0.387_099_27 * AU_M,
    },
    Seed {
        name: "Venus",
        gm_m3_s2: 3.248_585_92e14,
        radius_m: 6.0518e6,
        orbit_m: 0.723_335_66 * AU_M,
    },
    // Earth alone (no Moon); a is the Earth-Moon barycenter's.
    Seed {
        name: "Earth",
        gm_m3_s2: 3.986_004_355_07e14,
        radius_m: 6.371_008_4e6,
        orbit_m: 1.000_002_61 * AU_M,
    },
    // Mars system GM (Phobos and Deimos add ~2e-8 relative).
    Seed {
        name: "Mars",
        gm_m3_s2: 4.282_837_581_6e13,
        radius_m: 3.3895e6,
        orbit_m: 1.523_710_34 * AU_M,
    },
];

const EARTH: usize = 3;

/// Catalog mass of Earth in kg (GM / G), the unit of the add-mass limits.
pub fn earth_mass_kg() -> f64 {
    CATALOG[EARTH].gm_m3_s2 / G
}

/// Contract `lab_limit(kind)`. Unknown kinds return NaN.
pub fn limit(kind: u32) -> f64 {
    match kind {
        0 => MASS_SCALE_MIN,
        1 => MASS_SCALE_MAX,
        2 => ADD_ORBIT_MIN_M,
        3 => ADD_ORBIT_MAX_M,
        4 => ADD_MASS_MIN_EARTHS * earth_mass_kg(),
        5 => ADD_MASS_MAX_EARTHS * earth_mass_kg(),
        6 => STEP_S,
        7 => f64::from(MAX_STEPS_PER_CALL),
        _ => f64::NAN,
    }
}

/// One configured body. Order in `Lab::entries` is identity and ABI index.
#[derive(Clone, Debug, PartialEq)]
struct Entry {
    name: &'static str,
    mass_kg: f64,
    radius_m: f64,
    orbit_m: f64,
    /// `None` for the generated Nova.
    catalog_mass_kg: Option<f64>,
    /// k in the phase `k × golden angle`; stable across removals.
    slot: u32,
}

impl Entry {
    fn mass_range(&self) -> (f64, f64) {
        match self.catalog_mass_kg {
            Some(m) => (MASS_SCALE_MIN * m, MASS_SCALE_MAX * m),
            None => (limit(4), limit(5)),
        }
    }
}

#[derive(Clone, Copy, Debug)]
struct Baseline {
    energy_j: f64,
    momentum: [f64; 3],
    angular_momentum: [f64; 3],
    momentum_scale: f64,
}

#[derive(Clone, Debug)]
pub struct Lab {
    entries: Vec<Entry>,
    system: System,
    baseline: Baseline,
    elapsed_s: f64,
    steps_taken: u32,
}

impl Lab {
    /// Default config: the catalog at catalog masses, no added body.
    pub fn new() -> Result<Self, Status> {
        let entries = CATALOG
            .iter()
            .zip(0u32..)
            .map(|(seed, slot)| {
                let mass_kg = seed.gm_m3_s2 / G;
                Entry {
                    name: seed.name,
                    mass_kg,
                    radius_m: seed.radius_m,
                    orbit_m: seed.orbit_m,
                    catalog_mass_kg: Some(mass_kg),
                    slot,
                }
            })
            .collect();
        Self::build(entries)
    }

    /// Construct bodies from config and capture baselines. Pure: nothing is
    /// committed by the caller unless this succeeds.
    fn build(entries: Vec<Entry>) -> Result<Self, Status> {
        let sun_mass = entries[0].mass_kg;
        let mut bodies: Vec<Body> = entries
            .iter()
            .map(|e| {
                if e.slot == 0 {
                    return Body {
                        mass_kg: e.mass_kg,
                        radius_m: e.radius_m,
                        position_m: [0.0; 3],
                        velocity_m_s: [0.0; 3],
                    };
                }
                let angle = f64::from(e.slot) * GOLDEN_ANGLE_RAD;
                let (sin, cos) = angle.sin_cos();
                let speed = (G * (sun_mass + e.mass_kg) / e.orbit_m).sqrt();
                Body {
                    mass_kg: e.mass_kg,
                    radius_m: e.radius_m,
                    position_m: [e.orbit_m * cos, e.orbit_m * sin, 0.0],
                    // ẑ × r̂: prograde, counter-clockwise seen from +z.
                    velocity_m_s: [-speed * sin, speed * cos, 0.0],
                }
            })
            .collect();

        let total_mass: f64 = bodies.iter().map(|b| b.mass_kg).sum();
        let center: [f64; 3] = std::array::from_fn(|i| {
            bodies
                .iter()
                .map(|b| b.mass_kg * b.position_m[i])
                .sum::<f64>()
                / total_mass
        });
        let drift: [f64; 3] = std::array::from_fn(|i| {
            bodies
                .iter()
                .map(|b| b.mass_kg * b.velocity_m_s[i])
                .sum::<f64>()
                / total_mass
        });
        for b in &mut bodies {
            for i in 0..3 {
                b.position_m[i] -= center[i];
                b.velocity_m_s[i] -= drift[i];
            }
        }

        let system = System::new(bodies, STEP_S)?;
        let momentum_scale: f64 = system
            .bodies()
            .iter()
            .map(|b| b.mass_kg * norm(b.velocity_m_s))
            .sum();
        let baseline = Baseline {
            energy_j: system.energy_j(),
            momentum: system.momentum(),
            angular_momentum: system.angular_momentum(),
            momentum_scale,
        };
        if !baseline.energy_j.is_finite()
            || baseline.energy_j == 0.0
            || !momentum_scale.is_finite()
            || momentum_scale <= 0.0
            || norm(baseline.angular_momentum) == 0.0
        {
            return Err(Status::Numerical);
        }
        Ok(Self {
            entries,
            system,
            baseline,
            elapsed_s: 0.0,
            steps_taken: 0,
        })
    }

    /// Rebuild from t = 0 with new config; commit only on success.
    fn rebuild(&mut self, entries: Vec<Entry>) -> Result<(), Status> {
        *self = Self::build(entries)?;
        Ok(())
    }

    pub fn set_mass(&mut self, index: usize, mass_kg: f64) -> Result<(), Status> {
        let entry = self.entries.get(index).ok_or(Status::Invalid)?;
        let (min, max) = entry.mass_range();
        // NaN fails `contains`, so it is rejected here too.
        if !(min..=max).contains(&mass_kg) {
            return Err(Status::Invalid);
        }
        let mut entries = self.entries.clone();
        entries[index].mass_kg = mass_kg;
        self.rebuild(entries)
    }

    pub fn add_planet(&mut self, orbit_m: f64, mass_kg: f64) -> Result<(), Status> {
        if self.entries.iter().any(|e| e.catalog_mass_kg.is_none())
            || !(ADD_ORBIT_MIN_M..=ADD_ORBIT_MAX_M).contains(&orbit_m)
            || !(limit(4)..=limit(5)).contains(&mass_kg)
        {
            return Err(Status::Invalid);
        }
        let mut entries = self.entries.clone();
        entries.push(Entry {
            name: NOVA_NAME,
            mass_kg,
            radius_m: nova_radius_m(mass_kg),
            orbit_m,
            catalog_mass_kg: None,
            slot: NOVA_SLOT,
        });
        self.rebuild(entries)
    }

    pub fn remove_body(&mut self, index: usize) -> Result<(), Status> {
        if index == 0 || index >= self.entries.len() || self.entries.len() <= 2 {
            return Err(Status::Invalid);
        }
        let mut entries = self.entries.clone();
        entries.remove(index);
        self.rebuild(entries)
    }

    /// Advance up to `count` steps, keeping every committed step on failure.
    pub fn step(&mut self, count: u32) -> Result<(), Status> {
        self.steps_taken = 0;
        if count > MAX_STEPS_PER_CALL {
            return Err(Status::Invalid);
        }
        for _ in 0..count {
            self.system.step()?;
            self.steps_taken += 1;
            self.elapsed_s += STEP_S;
        }
        Ok(())
    }

    pub fn steps_taken(&self) -> u32 {
        self.steps_taken
    }

    pub fn body_count(&self) -> usize {
        self.entries.len()
    }

    /// Contract `lab_body(index, field)`; NaN when out of range.
    pub fn body_field(&self, index: usize, field: u32) -> f64 {
        let (Some(entry), Some(body)) = (self.entries.get(index), self.system.bodies().get(index))
        else {
            return f64::NAN;
        };
        match field {
            0 => body.mass_kg,
            1 => body.radius_m,
            2..=4 => body.position_m[(field - 2) as usize],
            5..=7 => body.velocity_m_s[(field - 5) as usize],
            8 => entry.orbit_m,
            9 => entry.catalog_mass_kg.unwrap_or(f64::NAN),
            _ => f64::NAN,
        }
    }

    pub fn name(&self, index: usize) -> Option<&'static str> {
        self.entries.get(index).map(|e| e.name)
    }

    pub fn elapsed_s(&self) -> f64 {
        self.elapsed_s
    }

    pub fn bodies(&self) -> &[Body] {
        self.system.bodies()
    }

    /// `(E − E₀) / |E₀|`
    pub fn energy_drift(&self) -> f64 {
        (self.system.energy_j() - self.baseline.energy_j) / self.baseline.energy_j.abs()
    }

    /// `|P − P₀| / Σ mᵢ|vᵢ|₀` (P₀ ≈ 0 in the barycentric frame).
    pub fn momentum_drift(&self) -> f64 {
        norm(difference(self.system.momentum(), self.baseline.momentum))
            / self.baseline.momentum_scale
    }

    /// `|L − L₀| / |L₀|`
    pub fn angular_drift(&self) -> f64 {
        let l0 = self.baseline.angular_momentum;
        norm(difference(self.system.angular_momentum(), l0)) / norm(l0)
    }
}

/// Generated body radius: Earth's mean density, so `R = R⊕ (m / M⊕)^(1/3)`.
/// Model value, not an observation (see DATA_SOURCES.md).
fn nova_radius_m(mass_kg: f64) -> f64 {
    CATALOG[EARTH].radius_m * (mass_kg / earth_mass_kg()).cbrt()
}

fn difference(a: [f64; 3], b: [f64; 3]) -> [f64; 3] {
    std::array::from_fn(|i| a[i] - b[i])
}

fn norm(v: [f64; 3]) -> f64 {
    v.iter().map(|x| x * x).sum::<f64>().sqrt()
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Two bodies on a head-on course. `check_drift` in core rejects a step once
    /// h|Δv| > 0.1 r, i.e. r < 7.2e8 m at |Δv| = 2e4 m/s, which happens after
    /// roughly (2e9 − 7.2e8) / 2e4 / 3600 ≈ 18 steps.
    fn collision_lab() -> Lab {
        let body = |x: f64, v: f64| Body {
            mass_kg: 1e24,
            radius_m: 1e6,
            position_m: [x, 0.0, 0.0],
            velocity_m_s: [v, 1.0, 0.0],
        };
        let system = System::new(vec![body(-1e9, 1e4), body(1e9, -1e4)], STEP_S).unwrap();
        let entry = |name, x: f64| Entry {
            name,
            mass_kg: 1e24,
            radius_m: 1e6,
            orbit_m: x.abs(),
            catalog_mass_kg: Some(1e24),
            slot: 0,
        };
        Lab {
            entries: vec![entry("A", -1e9), entry("B", 1e9)],
            baseline: Baseline {
                energy_j: system.energy_j(),
                momentum: system.momentum(),
                angular_momentum: system.angular_momentum(),
                momentum_scale: 2e28,
            },
            system,
            elapsed_s: 0.0,
            steps_taken: 0,
        }
    }

    #[test]
    fn step_stops_at_first_failure_and_keeps_prior_steps() {
        let mut lab = collision_lab();
        assert_eq!(lab.step(100), Err(Status::Encounter));
        let k = lab.steps_taken();
        assert!(k > 0 && k < 100, "failed after {k} steps");
        assert_eq!(lab.elapsed_s, f64::from(k) * STEP_S);

        // The kept state is exactly k successful steps from the start.
        let mut reference = collision_lab();
        for _ in 0..k {
            reference.system.step().unwrap();
        }
        assert_eq!(lab.system.bodies(), reference.system.bodies());
        // A further step fails immediately and changes nothing.
        let kept = lab.system.bodies().to_vec();
        assert_eq!(lab.step(5), Err(Status::Encounter));
        assert_eq!(lab.steps_taken(), 0);
        assert_eq!(lab.system.bodies(), kept.as_slice());
        assert_eq!(lab.elapsed_s, f64::from(k) * STEP_S);
    }

    #[test]
    fn core_errors_map_to_contract_codes() {
        assert_eq!(Status::from(Error::InvalidInput) as i32, 1);
        assert_eq!(Status::from(Error::CloseEncounter) as i32, 2);
        assert_eq!(Status::from(Error::NumericalFailure) as i32, 3);
        assert_eq!(Status::NotReady as i32, 4);
    }
}
