//! Pure simulation lab: seed catalog, editable config, one `System` and its
//! conservation baselines. Implements docs/contracts/wasm-v1.md without any ABI
//! concerns, so it is tested natively. Seed provenance: docs/DATA_SOURCES.md.
#![forbid(unsafe_code)]

use crate::{horizons, overlays};
use simulation_core::{Body, Error, System, C_M_S, G};
use std::f64::consts::PI;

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
/// Default integration step in s (wasm-v1.10 makes it settable).
pub const STEP_S: f64 = 3600.0;
/// wasm-v1.10 `lab_set_step_s` range: 60 s to 30 days.
pub const MIN_STEP_S: f64 = 60.0;
pub const MAX_STEP_S: f64 = 30.0 * 86_400.0;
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
}

// Preset 0 uses the first five catalog entries and these circular radii.
// Earth uses the Earth-Moon barycenter's fitted semi-major axis.
const INNER_ORBITS_M: [f64; 5] = [
    0.0,
    0.387_099_27 * AU_M,
    0.723_335_66 * AU_M,
    1.000_002_61 * AU_M,
    1.523_710_34 * AU_M,
];

const CATALOG: [Seed; horizons::VECTORS.len()] = [
    // GM: JPL SSD astro_par (DE440), published as 1.32712440041279419e20; the
    // literal below is the same binary64 value with the unrepresentable tail
    // dropped. Radius: IAU 2015 B3 nominal / NSSDC 695 700 km.
    Seed {
        name: "Sun",
        gm_m3_s2: 1.327_124_400_412_794_2e20,
        radius_m: 6.957e8,
    },
    // GM: JPL DE440. Radius: JPL phys_par. a: JPL approx_pos Table 1 (J2000).
    Seed {
        name: "Mercury",
        gm_m3_s2: 2.203_186_855_1e13,
        radius_m: 2.4394e6,
    },
    Seed {
        name: "Venus",
        gm_m3_s2: 3.248_585_92e14,
        radius_m: 6.0518e6,
    },
    // Earth alone (no Moon); a is the Earth-Moon barycenter's.
    Seed {
        name: "Earth",
        gm_m3_s2: 3.986_004_355_07e14,
        radius_m: 6.371_008_4e6,
    },
    // Mars system GM (Phobos and Deimos add ~2e-8 relative).
    Seed {
        name: "Mars",
        gm_m3_s2: 4.282_837_581_6e13,
        radius_m: 3.3895e6,
    },
    // DE440 system GM for unresolved satellites. Mean radii are planet-only.
    Seed {
        name: "Jupiter",
        gm_m3_s2: 1.267_127_641e17,
        radius_m: 6.9911e7,
    },
    Seed {
        name: "Saturn",
        gm_m3_s2: 3.794_058_484_18e16,
        radius_m: 5.8232e7,
    },
    Seed {
        name: "Uranus",
        gm_m3_s2: 5.794_556_4e15,
        radius_m: 2.5362e7,
    },
    Seed {
        name: "Neptune",
        gm_m3_s2: 6.836_527_100_58e15,
        radius_m: 2.4622e7,
    },
    Seed {
        name: "Moon",
        gm_m3_s2: 4.902_800_118e12,
        radius_m: 1.7374e6,
    },
    Seed {
        name: "Pluto",
        gm_m3_s2: 9.755e11,
        radius_m: 1.1883e6,
    },
];

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Preset {
    Inner,
    Horizons,
    /// wasm-v1.3 builder scene: starts with zero bodies.
    Empty,
}

pub const PRESETS: [Preset; 3] = [Preset::Inner, Preset::Horizons, Preset::Empty];

impl Preset {
    pub fn name(self) -> &'static str {
        match self {
            Self::Inner => "Inner System (idealized)",
            Self::Horizons => "Solar System (JPL Horizons)",
            Self::Empty => "Empty space",
        }
    }

    pub fn epoch_jd_tdb(self) -> f64 {
        match self {
            Self::Inner | Self::Empty => f64::NAN,
            Self::Horizons => horizons::JD_TDB,
        }
    }
}

const EARTH: usize = 3;
const MARS: usize = 4;
const JUPITER: usize = 5;
/// Core v1 body cap (simulation-core `MAX_BODIES`).
pub const MAX_BODIES: usize = 16;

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

// ---------------------------------------------------------------------------
// wasm-v1.3 star kinds and body templates. Provenance: docs/DATA_SOURCES.md,
// "Builder (wasm-v1.3, TASK-0021)".

/// Contract star kinds 0–5.
pub const STAR_KINDS: [&str; 6] = [
    "Red dwarf",
    "Sun-like star",
    "F-type star",
    "B-type star",
    "Sun (present day)",
    "Black hole",
];
const PRESENT_SUN: u32 = 4;
const BLACK_HOLE: u32 = 5;
/// IAU 2015 Resolution B3 nominal solar effective temperature in K.
pub const SUN_TEFF_K: f64 = 5772.0;
/// Metallicity of the astro-models ZAMS presets.
const PRESET_Z: f64 = 0.02;

/// Contract templates 0–17. 0–9 are catalog bodies (CATALOG[t + 1]).
pub const TEMPLATES: [&str; 18] = [
    "Mercury",
    "Venus",
    "Earth",
    "Mars",
    "Jupiter",
    "Saturn",
    "Uranus",
    "Neptune",
    "Moon",
    "Pluto",
    "Super-Earth",
    "Mini-Neptune",
    "Hot Jupiter",
    "Ice giant",
    "Ocean world",
    "Rocky world",
    "Asteroid",
    "Comet",
];
const CATALOG_TEMPLATES: u32 = 10;
const MOON_TEMPLATE: u32 = 8;

/// Bond albedo per catalog template (NASA NSSDCA planetary fact sheets).
const CATALOG_ALBEDO: [f64; 10] = [
    0.068, 0.77, 0.294, 0.250, 0.343, 0.342, 0.300, 0.290, 0.11, 0.72,
];
/// Contract default albedo for bodies without a cited value.
pub const DEFAULT_ALBEDO: f64 = 0.3;
/// Fast-rotator redistribution factor (contract f = 1/4).
const REDISTRIBUTION: f64 = 0.25;
/// CODATA 2018 Stefan–Boltzmann constant, W m⁻² K⁻⁴ (exact).
const STEFAN_BOLTZMANN: f64 = 5.670_374_419e-8;

// Chen & Kipping 2017 (ApJ 834, 17) Table 1 medians.
const CK_TERRAN_SLOPE: f64 = 0.2790;
const CK_NEPTUNIAN_SLOPE: f64 = 0.589;
const CK_JOVIAN_SLOPE: f64 = -0.044;
/// Terran-to-Neptunian transition, M⊕.
const CK_T1_EARTHS: f64 = 2.04;
/// Neptunian-to-Jovian transition, M_J.
const CK_T2_JUPITERS: f64 = 0.414;
/// Lower mass bound of the Chen & Kipping sample (hydrostatic equilibrium), kg.
const CK_MIN_KG: f64 = 2e21;
/// Archetype mass limits as a factor of the default mass.
const ARCHETYPE_SCALE_MIN: f64 = 0.5;
const ARCHETYPE_SCALE_MAX: f64 = 2.0;

/// A generated archetype: a measured representative body plus a radius rule
/// R = R₀ (m / m₀)^slope, valid for masses in `regime`.
struct Archetype {
    mass_kg: f64,
    radius_m: f64,
    slope: f64,
    regime: (f64, f64),
}

fn archetype(template: u32) -> Option<Archetype> {
    let (me, re) = (earth_mass_kg(), CATALOG[EARTH].radius_m);
    let t1 = CK_T1_EARTHS * me;
    let t2 = CK_T2_JUPITERS * CATALOG[JUPITER].gm_m3_s2 / G;
    let neptunian = (t1, t2);
    // The Jovian class ends at 0.0800 M☉, far above every limit used here.
    let jovian = (t2, f64::INFINITY);
    let exoplanet = |mass_earths: f64, radius_earths: f64, slope, regime| Archetype {
        mass_kg: mass_earths * me,
        radius_m: radius_earths * re,
        slope,
        regime,
    };
    // Constant density outside the Chen & Kipping domain (M < 2e21 kg).
    let small = |mass_kg, radius_m| Archetype {
        mass_kg,
        radius_m,
        slope: 1.0 / 3.0,
        regime: (0.0, CK_MIN_KG),
    };
    Some(match template {
        // NASA Exoplanet Archive default parameter sets (pl_bmasse, pl_rade).
        10 => exoplanet(3.24, 1.47, CK_NEPTUNIAN_SLOPE, neptunian), // Kepler-10 b
        11 => exoplanet(8.41, 2.733, CK_NEPTUNIAN_SLOPE, neptunian), // GJ 1214 b
        12 => exoplanet(232.0159, 15.58051, CK_JOVIAN_SLOPE, jovian), // HD 209458 b
        13 => exoplanet(22.1, 4.17, CK_NEPTUNIAN_SLOPE, neptunian), // GJ 436 b
        14 => exoplanet(5.6, 1.73, CK_NEPTUNIAN_SLOPE, neptunian),  // LHS 1140 b
        // Mars, the catalog values.
        15 => Archetype {
            mass_kg: CATALOG[MARS].gm_m3_s2 / G,
            radius_m: CATALOG[MARS].radius_m,
            slope: CK_TERRAN_SLOPE,
            regime: (CK_MIN_KG, t1),
        },
        // Ceres: JPL SSD dwarf-planet table (Park et al. 2016).
        16 => small(938.416e18, 469.7e3),
        // 1P/Halley: Sosa & Fernández 2009 mass, Keller et al. 1987 radius.
        17 => small(3.2e14, 5.2e3),
        _ => return None,
    })
}

/// Default (mass kg, radius m) of a template.
pub fn template_default(template: u32) -> Option<(f64, f64)> {
    if template < CATALOG_TEMPLATES {
        let seed = &CATALOG[template as usize + 1];
        return Some((seed.gm_m3_s2 / G, seed.radius_m));
    }
    archetype(template).map(|a| (a.mass_kg, a.radius_m))
}

/// Contract `lab_template_default(t)`: the default mass in kg, NaN if unknown.
pub fn template_default_mass(template: u32) -> f64 {
    template_default(template).map_or(f64::NAN, |(m, _)| m)
}

/// Contract `lab_star_kind_default(k)`: the default mass in kg, NaN if unknown.
pub fn star_kind_default(kind: u32) -> f64 {
    star_default_mass(kind).unwrap_or(f64::NAN)
}

/// Contract `lab_star_kind_limit(kind, which)`: 0 min, 1 max mass in kg.
pub fn star_kind_limit(kind: u32, which: u32) -> f64 {
    if kind as usize >= STAR_KINDS.len() {
        return f64::NAN;
    }
    let (min, max) = star_range(kind);
    match which {
        0 => min,
        1 => max,
        _ => f64::NAN,
    }
}

/// Contract `lab_template_limit(template, which)`: 0 min, 1 max mass in kg.
pub fn template_limit(template: u32, which: u32) -> f64 {
    let (min, max) = template_range(template).unwrap_or((f64::NAN, f64::NAN));
    match which {
        0 => min,
        1 => max,
        _ => f64::NAN,
    }
}

fn template_range(template: u32) -> Option<(f64, f64)> {
    if template < CATALOG_TEMPLATES {
        let (m, _) = template_default(template)?;
        return Some((MASS_SCALE_MIN * m, MASS_SCALE_MAX * m));
    }
    let a = archetype(template)?;
    Some((
        (ARCHETYPE_SCALE_MIN * a.mass_kg).max(a.regime.0),
        (ARCHETYPE_SCALE_MAX * a.mass_kg).min(a.regime.1),
    ))
}

/// Radius of a template body at `mass_kg`. Catalog radii are observations and
/// stay fixed, as for catalog mass edits.
fn template_radius(template: u32, mass_kg: f64) -> f64 {
    match archetype(template) {
        Some(a) => a.radius_m * (mass_kg / a.mass_kg).powf(a.slope),
        None => template_default(template).map_or(f64::NAN, |(_, r)| r),
    }
}

/// Physical model of a star kind at a mass: (radius, luminosity W, T_eff K).
/// Luminosity and T_eff are NaN for the black hole. `age_s` is used only by
/// the generated main-sequence kinds 0–3 (wasm-v1.7).
fn star_model(kind: u32, mass_kg: f64, age_s: f64) -> Result<(f64, f64, f64), Status> {
    match kind {
        0..=3 => aged_star(mass_kg, age_s),
        // Observed present-day values; they do not follow mass edits.
        PRESENT_SUN => Ok((
            CATALOG[0].radius_m,
            astro_models::SOLAR_LUMINOSITY_W,
            SUN_TEFF_K,
        )),
        // Schwarzschild radius as a contact radius.
        BLACK_HOLE => Ok((schwarzschild_radius(mass_kg), f64::NAN, f64::NAN)),
        _ => Err(Status::Invalid),
    }
}

/// Schwarzschild radius 2GM/c² in m. Core's compact merge rule uses the same
/// expression, so a black hole's radius is identical whichever side set it.
fn schwarzschild_radius(mass_kg: f64) -> f64 {
    2.0 * G * mass_kg / (C_M_S * C_M_S)
}

/// Core system for index-aligned `bodies` and `entries`, with every black
/// hole marked compact: it survives any merge with a non-compact body and
/// keeps r_s at the merged mass inside core (TASK-0068).
fn compact_system(bodies: Vec<Body>, entries: &[Entry], step_s: f64) -> Result<System, Status> {
    let mut system = System::with_substeps(bodies, step_s)?;
    for (index, entry) in entries.iter().enumerate() {
        if entry.origin.kind() == Kind::BlackHole {
            system.set_compact(index, true)?;
        }
    }
    Ok(system)
}

/// Default mass of a star kind in kg.
fn star_default_mass(kind: u32) -> Result<f64, Status> {
    let preset = match kind {
        0 => astro_models::Preset::RedDwarf,
        1 => astro_models::Preset::SunLike,
        2 => astro_models::Preset::FType,
        3 => astro_models::Preset::BlueB,
        PRESENT_SUN => return Ok(CATALOG[0].gm_m3_s2 / G),
        BLACK_HOLE => return Ok(10.0 * astro_models::SOLAR_MASS_KG),
        _ => return Err(Status::Invalid),
    };
    Ok(preset.star().map_err(model_status)?.mass_kg)
}

/// Mass-edit range of a builder star: [0.1, 10] × default, clipped to the
/// Tout et al. (1996) domain 0.1–100 M☉ for the ZAMS kinds.
fn star_range(kind: u32) -> (f64, f64) {
    let m = star_default_mass(kind).unwrap_or(f64::NAN);
    let (min, max) = (MASS_SCALE_MIN * m, MASS_SCALE_MAX * m);
    let sun = astro_models::SOLAR_MASS_KG;
    match kind {
        0..=3 => (min.max(0.1 * sun), max.min(100.0 * sun)),
        // wasm-v1.9: exactly 1 M☉ (not 0.1 × 10 M☉, which only happens to
        // round to it), so `lab_replace_star` can turn the Sun into a black
        // hole of the same mass.
        BLACK_HOLE => (sun, max),
        _ => (min, max),
    }
}

/// wasm-v1.7: (radius, L, T_eff) of a generated main-sequence star at
/// Z = `PRESET_Z`. Age 0 is the Tout et al. (1996) ZAMS exactly as before
/// v1.7; a positive age uses Hurley, Pols & Tout (2000) at constant mass.
/// Ages past t_MS are INVALID.
fn aged_star(mass_kg: f64, age_s: f64) -> Result<(f64, f64, f64), Status> {
    if age_s == 0.0 {
        let star = astro_models::zero_age_star(mass_kg, PRESET_Z).map_err(model_status)?;
        return Ok((
            star.radius_m.value,
            star.luminosity_w.value,
            star.effective_temperature_k.value,
        ));
    }
    let star = astro_models::main_sequence_star(mass_kg, PRESET_Z, age_s).map_err(|e| match e {
        astro_models::EvolutionError::NumericalFailure => Status::Numerical,
        astro_models::EvolutionError::InvalidInput
        | astro_models::EvolutionError::LeftMainSequence { .. } => Status::Invalid,
    })?;
    Ok((
        star.radius_m.value,
        star.luminosity_w.value,
        star.effective_temperature_k.value,
    ))
}

/// Main-sequence lifetime t_MS (s) at Z = `PRESET_Z`, Hurley et al. (2000)
/// eqs. 4–7; the same value `main_sequence_star` compares ages against.
fn main_sequence_lifetime_s(mass_kg: f64) -> Result<f64, Status> {
    astro_models::zero_age_star(mass_kg, PRESET_Z)
        .map(|star| star.main_sequence_lifetime_s.value)
        .map_err(model_status)
}

/// wasm-v1.7 `lab_star_age_clamped` codes: what the most recent mass change
/// did to an aged star's age.
pub const AGE_KEPT: u32 = 0;
pub const AGE_CLAMPED: u32 = 1;
pub const AGE_RESET: u32 = 2;

/// Contract `lab_end_state` codes, from `astro_models::Remnant`.
fn end_state_code(remnant: astro_models::Remnant) -> u32 {
    match remnant {
        astro_models::Remnant::WhiteDwarf => 1,
        astro_models::Remnant::WhiteDwarfOrNeutronStar => 2,
        astro_models::Remnant::NeutronStar => 3,
        astro_models::Remnant::NeutronStarOrBlackHole => 4,
    }
}

fn model_status(error: astro_models::Error) -> Status {
    match error {
        astro_models::Error::InvalidInput => Status::Invalid,
        astro_models::Error::NumericalFailure => Status::Numerical,
    }
}

/// Intern a generated name in a bounded table so name pointers stay valid for
/// the program. Each distinct name is leaked once.
fn intern(name: String) -> &'static str {
    thread_local! {
        static NAMES: std::cell::RefCell<Vec<&'static str>> = const { std::cell::RefCell::new(Vec::new()) };
    }
    NAMES.with(|cell| {
        let mut names = cell.borrow_mut();
        match names.iter().find(|s| **s == name) {
            Some(s) => *s,
            None => {
                let leaked: &'static str = Box::leak(name.into_boxed_str());
                names.push(leaked);
                leaked
            }
        }
    })
}

/// Builder names "<base> n" with the smallest unused n (n ≤ MAX_BODIES).
fn label(base: &'static str, taken: impl Fn(&str) -> bool) -> &'static str {
    (1..=MAX_BODIES + 1)
        .map(|n| intern(format!("{base} {n}")))
        .find(|name| !taken(name))
        .expect("at most MAX_BODIES names are taken")
}

/// wasm-v1.9 suffix for a star replaced by a black hole.
const BLACK_HOLE_SUFFIX: &str = " (black hole)";

/// Contract body kinds (`lab_body` field 10).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kind {
    Star = 0,
    Planet = 1,
    Moon = 2,
    SmallBody = 3,
    BlackHole = 4,
}

/// Where a configured body came from.
#[derive(Clone, Copy, Debug, PartialEq)]
enum Origin {
    Nova,
    Star(u32),
    Template(u32),
}

impl Origin {
    fn kind(self) -> Kind {
        match self {
            Self::Star(BLACK_HOLE) => Kind::BlackHole,
            Self::Star(_) => Kind::Star,
            Self::Template(MOON_TEMPLATE) => Kind::Moon,
            Self::Template(9 | 16 | 17) => Kind::SmallBody,
            Self::Template(_) | Self::Nova => Kind::Planet,
        }
    }

    fn id(self) -> f64 {
        match self {
            Self::Nova => f64::NAN,
            Self::Star(k) | Self::Template(k) => f64::from(k),
        }
    }

    /// wasm-v1.7: generated main-sequence kinds, the only ones with an age.
    fn ages(self) -> bool {
        matches!(self, Self::Star(0..=3))
    }

    fn albedo(self) -> f64 {
        match self {
            Self::Template(t) if t < CATALOG_TEMPLATES => CATALOG_ALBEDO[t as usize],
            _ => DEFAULT_ALBEDO,
        }
    }
}

/// Mass-weighted mean position and velocity: the barycentre shift `build`
/// removes. The summation order is the one `build` has always used.
fn barycenter(bodies: &[Body]) -> ([f64; 3], [f64; 3]) {
    let total_mass: f64 = bodies.iter().map(|b| b.mass_kg).sum();
    let center = std::array::from_fn(|i| {
        bodies
            .iter()
            .map(|b| b.mass_kg * b.position_m[i])
            .sum::<f64>()
            / total_mass
    });
    let drift = std::array::from_fn(|i| {
        bodies
            .iter()
            .map(|b| b.mass_kg * b.velocity_m_s[i])
            .sum::<f64>()
            / total_mass
    });
    (center, drift)
}

/// Circular orbits are relative to the catalog anchor. Fixed states are in
/// the common frame before the barycenter shift.
#[derive(Clone, Debug, PartialEq)]
enum Initial {
    Circular {
        slot: u32,
    },
    Fixed {
        position_m: [f64; 3],
        velocity_m_s: [f64; 3],
    },
}

/// One configured body. Order in `Lab::entries` is identity and ABI index.
#[derive(Clone, Debug, PartialEq)]
struct Entry {
    name: &'static str,
    /// The catalog Sun or its surviving descendant. Empty space has none.
    catalog_anchor: bool,
    mass_kg: f64,
    radius_m: f64,
    orbit_m: f64,
    /// Field 9: the default mass. `None` for the generated Nova.
    catalog_mass_kg: Option<f64>,
    initial: Initial,
    origin: Origin,
    /// Added through a v1.3 builder export (editable with `set_state`).
    builder: bool,
    /// Luminosity (W) and T_eff (K) for luminous stars.
    light: Option<(f64, f64)>,
    /// Name of the star a builder body was placed around, directly or through
    /// its host planet (contract v1.3 clarification on field 8).
    star: Option<&'static str>,
    /// wasm-v1.7 age in s for kinds 0–3 (0 = ZAMS), NaN for everything else.
    age_s: f64,
}

impl Entry {
    fn body(&self, entries: &[Entry]) -> Body {
        let (position_m, velocity_m_s) = match self.initial {
            Initial::Fixed {
                position_m,
                velocity_m_s,
            } => (position_m, velocity_m_s),
            Initial::Circular { slot: 0 } => ([0.0; 3], [0.0; 3]),
            Initial::Circular { slot } => {
                let anchor = entries
                    .iter()
                    .find(|e| e.catalog_anchor)
                    .expect("only catalog presets have circular orbits");
                let (sin, cos) = (f64::from(slot) * GOLDEN_ANGLE_RAD).sin_cos();
                let speed = (G * (anchor.mass_kg + self.mass_kg) / self.orbit_m).sqrt();
                // ẑ × r̂: prograde, counter-clockwise seen from +z.
                let mut x = [self.orbit_m * cos, self.orbit_m * sin, 0.0];
                let mut v = [-speed * sin, speed * cos, 0.0];
                if let Initial::Fixed {
                    position_m,
                    velocity_m_s,
                } = anchor.initial
                {
                    for k in 0..3 {
                        x[k] += position_m[k];
                        v[k] += velocity_m_s[k];
                    }
                }
                (x, v)
            }
        };
        Body {
            mass_kg: self.mass_kg,
            radius_m: self.radius_m,
            position_m,
            velocity_m_s,
        }
    }

    fn mass_range(&self) -> (f64, f64) {
        match (self.builder, self.origin, self.catalog_mass_kg) {
            (true, Origin::Star(k), _) => star_range(k),
            (true, Origin::Template(t), _) => template_range(t).unwrap_or((f64::NAN, f64::NAN)),
            (_, _, Some(m)) => (MASS_SCALE_MIN * m, MASS_SCALE_MAX * m),
            (_, _, None) => (limit(4), limit(5)),
        }
    }

    /// Update mass-dependent model quantities after a mass edit. Returns the
    /// `lab_star_age_clamped` code.
    fn set_mass(&mut self, mass_kg: f64) -> Result<u32, Status> {
        self.mass_kg = mass_kg;
        let outcome = self.retune_age();
        match (self.builder, self.origin) {
            // Nova's radius follows the Earth-density rule (contract v1.1 #3)
            // for its current mass, so it never depends on edit history.
            (_, Origin::Nova) => self.radius_m = nova_radius_m(mass_kg),
            (true, Origin::Template(t)) => self.radius_m = template_radius(t, mass_kg),
            (true, Origin::Star(k)) => {
                let (radius, _, _) = star_model(k, mass_kg, self.age_s)?;
                self.radius_m = radius;
            }
            // Catalog radii are observations and stay fixed.
            (false, _) => {}
        }
        self.refresh_light();
        Ok(outcome)
    }

    /// wasm-v1.7: after a mass change, keep an aged star's age, clamped to
    /// t_MS at the new mass. If the model cannot evaluate the star there, the
    /// age resets to 0 (ZAMS).
    fn retune_age(&mut self) -> u32 {
        if !(self.origin.ages() && self.age_s > 0.0) {
            return AGE_KEPT;
        }
        let Ok(t_ms) = main_sequence_lifetime_s(self.mass_kg) else {
            self.age_s = 0.0;
            return AGE_RESET;
        };
        let age = self.age_s.min(t_ms);
        if aged_star(self.mass_kg, age).is_err() {
            self.age_s = 0.0;
            return AGE_RESET;
        }
        let outcome = if age < self.age_s {
            AGE_CLAMPED
        } else {
            AGE_KEPT
        };
        self.age_s = age;
        outcome
    }

    /// True when a star's L and T_eff come from the zero-age relation: the
    /// ZAMS kinds, and the present-day Sun once its mass differs from the
    /// observed one (wasm-v1.5).
    fn zero_age_light(&self) -> bool {
        match self.origin {
            Origin::Star(0..=3) => true,
            Origin::Star(PRESENT_SUN) => Some(self.mass_kg) != self.catalog_mass_kg,
            _ => false,
        }
    }

    /// Recompute L and T_eff for the current mass (stars only). Outside the
    /// Tout domain (0.1–100 M☉) a zero-age star has no L or T_eff (NaN).
    fn refresh_light(&mut self) {
        self.light = match self.origin {
            Origin::Star(BLACK_HOLE) | Origin::Nova | Origin::Template(_) => None,
            Origin::Star(0..=3) => aged_star(self.mass_kg, self.age_s)
                .ok()
                .map(|(_, l, t)| (l, t)),
            Origin::Star(_) if self.zero_age_light() => {
                astro_models::zero_age_star(self.mass_kg, PRESET_Z)
                    .ok()
                    .map(|star| (star.luminosity_w.value, star.effective_temperature_k.value))
            }
            Origin::Star(_) => Some((astro_models::SOLAR_LUMINOSITY_W, SUN_TEFF_K)),
        };
    }
}

#[derive(Clone, Copy, Debug)]
struct Baseline {
    energy_j: f64,
    momentum: [f64; 3],
    angular_momentum: [f64; 3],
    momentum_scale: f64,
}

/// A built system and its t = 0 baselines.
#[derive(Clone, Debug)]
struct Sim {
    system: System,
    baseline: Baseline,
}

#[derive(Clone, Debug)]
pub struct Lab {
    preset: Preset,
    entries: Vec<Entry>,
    /// Builder insertions so far (phase slots); never decremented.
    insertions: u32,
    /// `None` while fewer than two bodies are staged.
    sim: Option<Sim>,
    elapsed_s: f64,
    steps_taken: u32,
    /// wasm-v1.4: merges and substep statistics of the most recent `step`.
    merges: Vec<MergeRecord>,
    last_substeps: u32,
    last_min_substep_s: f64,
    /// wasm-v1.10: the external step h of later `step` calls, and the trial
    /// pair evaluations (upper bound) of the most recent `step` call.
    step_s: f64,
    last_work: u64,
    /// wasm-v1.7 `lab_star_age_clamped` of the most recent committed edit or
    /// step call.
    age_outcome: u32,
}

/// One merge during a `step` call (wasm-v1.4 `lab_merge`).
#[derive(Clone, Copy, Debug, PartialEq)]
struct MergeRecord {
    survivor: &'static str,
    absorbed: &'static str,
    time_s: f64,
    /// The absorbed body's catalog slot, or its index just before the merge.
    slot: f64,
}

/// wasm-v1.4 work budget: trial-force pair evaluations per `step` call.
pub const WORK_BUDGET_PAIRS: u64 = 2_000_000;

impl Lab {
    /// Default config: the catalog at catalog masses, no added body.
    pub fn new() -> Result<Self, Status> {
        Self::from_preset(Preset::Inner)
    }

    pub fn preset(&self) -> Preset {
        self.preset
    }

    pub fn from_preset(preset: Preset) -> Result<Self, Status> {
        let count = match preset {
            Preset::Inner => INNER_ORBITS_M.len(),
            Preset::Horizons => CATALOG.len(),
            Preset::Empty => 0,
        };
        let entries = CATALOG[..count]
            .iter()
            .enumerate()
            .map(|(i, seed)| {
                let (orbit_m, initial) = match preset {
                    Preset::Inner | Preset::Empty => {
                        (INNER_ORBITS_M[i], Initial::Circular { slot: i as u32 })
                    }
                    Preset::Horizons => {
                        let (x, v) = horizons::VECTORS[i];
                        let (sun_x, sun_v) = horizons::VECTORS[0];
                        let position_m = difference(x, sun_x).map(|km| km * 1000.0);
                        let velocity_m_s = difference(v, sun_v).map(|km_s| km_s * 1000.0);
                        (
                            norm(position_m),
                            Initial::Fixed {
                                position_m,
                                velocity_m_s,
                            },
                        )
                    }
                };
                let mass_kg = seed.gm_m3_s2 / G;
                let (origin, light) = if i == 0 {
                    (
                        Origin::Star(PRESENT_SUN),
                        Some((astro_models::SOLAR_LUMINOSITY_W, SUN_TEFF_K)),
                    )
                } else {
                    (Origin::Template(i as u32 - 1), None)
                };
                Entry {
                    name: seed.name,
                    catalog_anchor: i == 0,
                    mass_kg,
                    radius_m: seed.radius_m,
                    orbit_m,
                    catalog_mass_kg: Some(mass_kg),
                    initial,
                    origin,
                    builder: false,
                    light,
                    star: None,
                    age_s: f64::NAN,
                }
            })
            .collect();
        let mut lab = Self {
            preset,
            entries: Vec::new(),
            insertions: 0,
            sim: None,
            elapsed_s: 0.0,
            steps_taken: 0,
            merges: Vec::new(),
            last_substeps: 0,
            last_min_substep_s: f64::NAN,
            step_s: STEP_S,
            last_work: 0,
            age_outcome: AGE_KEPT,
        };
        lab.rebuild(entries)?;
        Ok(lab)
    }

    /// Construct bodies from config and capture baselines. Pure: nothing is
    /// committed by the caller unless this succeeds. Fewer than two bodies
    /// give no system (staged, not runnable).
    fn build(entries: &[Entry]) -> Result<Option<Sim>, Status> {
        if entries.len() < 2 {
            return Ok(None);
        }
        let mut bodies: Vec<Body> = entries.iter().map(|e| e.body(entries)).collect();
        let (center, drift) = barycenter(&bodies);
        for b in &mut bodies {
            for i in 0..3 {
                b.position_m[i] -= center[i];
                b.velocity_m_s[i] -= drift[i];
            }
        }

        let system = compact_system(bodies, entries, STEP_S)?;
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
        // A builder scene may start at rest (zero momentum scale or angular
        // momentum); the affected drift then reads NaN instead of failing.
        if !baseline.energy_j.is_finite()
            || !momentum_scale.is_finite()
            || !norm(baseline.angular_momentum).is_finite()
        {
            return Err(Status::Numerical);
        }
        Ok(Some(Sim { system, baseline }))
    }

    /// Rebuild from t = 0 with new config; commit only on success. In the
    /// builder preset the stored states become the barycentric ones, so the
    /// coordinates a caller reads are the ones `set_state` writes. The
    /// catalog presets keep their stored frame (circular orbits are
    /// recomputed about the anchor on every mass edit); `to_stored_frame`
    /// maps caller coordinates into it instead.
    fn rebuild(&mut self, mut entries: Vec<Entry>) -> Result<(), Status> {
        let sim = Self::build(&entries)?;
        if let (Preset::Empty, Some(sim)) = (self.preset, &sim) {
            for (entry, body) in entries.iter_mut().zip(sim.system.bodies()) {
                entry.initial = Initial::Fixed {
                    position_m: body.position_m,
                    velocity_m_s: body.velocity_m_s,
                };
            }
        }
        self.entries = entries;
        self.sim = sim;
        self.elapsed_s = 0.0;
        self.steps_taken = 0;
        self.merges.clear();
        self.last_substeps = 0;
        self.last_min_substep_s = f64::NAN;
        // wasm-v1.10: every rebuild from t = 0 starts again at the default h.
        self.step_s = STEP_S;
        self.last_work = 0;
        self.age_outcome = AGE_KEPT;
        Ok(())
    }

    /// wasm-v1.10 `lab_set_step_s`: the external step h for later `step`
    /// calls, 60 s to 30 days. The run is neither rebuilt nor reset: the
    /// current state continues at the new h. The new interval must pass the
    /// substep constructor's guard at h/4096 (ENCOUNTER otherwise, h kept).
    pub fn set_step_s(&mut self, h_s: f64) -> Result<(), Status> {
        // NaN fails `contains`, so it is rejected here too.
        if !(MIN_STEP_S..=MAX_STEP_S).contains(&h_s) {
            return Err(Status::Invalid);
        }
        if let Some(sim) = self.sim.as_mut() {
            if sim.system.bodies().len() >= 2 {
                // The core system holds only bodies, compact flags and h, so
                // this keeps the state bit for bit and changes nothing else.
                let bodies = sim.system.bodies().to_vec();
                sim.system = compact_system(bodies, &self.entries, h_s)?;
            }
        }
        self.step_s = h_s;
        Ok(())
    }

    /// wasm-v1.10 `lab_step_s`.
    pub fn step_s(&self) -> f64 {
        self.step_s
    }

    /// wasm-v1.10 `lab_last_work`: trial pair evaluations (an upper bound,
    /// as budgeted) used by the most recent `step` call.
    pub fn last_work(&self) -> f64 {
        self.last_work as f64
    }

    pub fn set_mass(&mut self, index: usize, mass_kg: f64) -> Result<(), Status> {
        let entry = self.entries.get(index).ok_or(Status::Invalid)?;
        let (min, max) = entry.mass_range();
        // NaN fails `contains`, so it is rejected here too.
        if !(min..=max).contains(&mass_kg) {
            return Err(Status::Invalid);
        }
        let mut entries = self.entries.clone();
        let outcome = entries[index].set_mass(mass_kg)?;
        self.rebuild(entries)?;
        self.age_outcome = outcome;
        Ok(())
    }

    /// Contract `lab_set_star_age` (wasm-v1.7): set the age of a generated
    /// main-sequence star (kinds 0–3) and take its radius, L and T_eff from
    /// Hurley et al. (2000) at its current mass and Z = 0.02. Mass and
    /// initial state are unchanged; like every edit it rebuilds from t = 0.
    pub fn set_star_age(&mut self, index: usize, age_s: f64) -> Result<(), Status> {
        let entry = self.entries.get(index).ok_or(Status::Invalid)?;
        if !entry.origin.ages() || !age_s.is_finite() || age_s < 0.0 {
            return Err(Status::Invalid);
        }
        // Store −0 as +0.
        let age_s = age_s + 0.0;
        let (radius_m, luminosity, teff) = aged_star(entry.mass_kg, age_s)?;
        let mut entries = self.entries.clone();
        let e = &mut entries[index];
        e.age_s = age_s;
        e.radius_m = radius_m;
        e.light = Some((luminosity, teff));
        self.rebuild(entries)
    }

    /// Contract `lab_star_age_clamped`: `AGE_KEPT`, `AGE_CLAMPED` or
    /// `AGE_RESET` for the most recent committed edit or step call.
    pub fn star_age_clamped(&self) -> u32 {
        self.age_outcome
    }

    /// Contract `lab_end_state(i)`: 0 not applicable, else the
    /// `astro_models::end_state` remnant code for the star's current mass.
    pub fn end_state(&self, index: usize) -> u32 {
        match self.entries.get(index) {
            Some(e) if matches!(e.origin, Origin::Star(0..=PRESENT_SUN)) => {
                astro_models::end_state(e.mass_kg).map_or(0, |s| end_state_code(s.value.remnant))
            }
            _ => 0,
        }
    }

    pub fn add_planet(&mut self, orbit_m: f64, mass_kg: f64) -> Result<(), Status> {
        if self.preset == Preset::Empty
            || self.entries.len() >= MAX_BODIES
            || self.entries.iter().any(|e| e.catalog_mass_kg.is_none())
            || !(ADD_ORBIT_MIN_M..=ADD_ORBIT_MAX_M).contains(&orbit_m)
            || !(limit(4)..=limit(5)).contains(&mass_kg)
        {
            return Err(Status::Invalid);
        }
        let mut entries = self.entries.clone();
        // Fix the phase at insertion so later removals do not rotate Nova.
        let slot = match self.preset {
            Preset::Inner => NOVA_SLOT,
            Preset::Horizons | Preset::Empty => 1 + self.body_count() as u32,
        };
        entries.push(Entry {
            name: NOVA_NAME,
            catalog_anchor: false,
            mass_kg,
            radius_m: nova_radius_m(mass_kg),
            orbit_m,
            catalog_mass_kg: None,
            initial: Initial::Circular { slot },
            origin: Origin::Nova,
            builder: false,
            light: None,
            star: None,
            age_s: f64::NAN,
        });
        self.rebuild(entries)
    }

    pub fn remove_body(&mut self, index: usize) -> Result<(), Status> {
        let entry = self.entries.get(index).ok_or(Status::Invalid)?;
        if entry.catalog_anchor || (self.preset != Preset::Empty && self.entries.len() <= 2) {
            return Err(Status::Invalid);
        }
        let mut entries = self.entries.clone();
        entries.remove(index);
        self.rebuild(entries)
    }

    /// Contract `lab_add_star`: a star of `kind` at (x, y, 0) with (vx, vy, 0),
    /// given in the current snapshot frame (see `to_stored_frame`).
    pub fn add_star(&mut self, kind: u32, x: f64, y: f64, vx: f64, vy: f64) -> Result<(), Status> {
        if ![x, y, vx, vy].iter().all(|v| v.is_finite()) {
            return Err(Status::Invalid);
        }
        let (position_m, velocity_m_s) = self.to_stored_frame([x, y, 0.0], [vx, vy, 0.0]);
        let entry = self.star_entry(kind, position_m, velocity_m_s, 0.0)?;
        let mut entries = self.entries.clone();
        entries.push(entry);
        self.rebuild(entries)
    }

    /// Contract `lab_add_companion`: a star on a mutual circular orbit with a
    /// builder star `host`. The pair's barycenter keeps the host's prior
    /// position and velocity.
    pub fn add_companion(
        &mut self,
        kind: u32,
        host: usize,
        separation_m: f64,
    ) -> Result<(), Status> {
        let h = self.entries.get(host).ok_or(Status::Invalid)?;
        if !h.builder || !matches!(h.origin, Origin::Star(_)) {
            return Err(Status::Invalid);
        }
        let host_body = h.body(&self.entries);
        let mut companion = self.star_entry(kind, [0.0; 3], [0.0; 3], separation_m)?;
        if !(separation_m.is_finite() && separation_m > host_body.radius_m + companion.radius_m) {
            return Err(Status::Invalid);
        }
        let (m_h, m_c) = (host_body.mass_kg, companion.mass_kg);
        let total = m_h + m_c;
        let (r_hat, v_hat) = self.next_phase();
        let speed = (G * total / separation_m).sqrt();
        let at = |share: f64| -> ([f64; 3], [f64; 3]) {
            (
                std::array::from_fn(|i| host_body.position_m[i] + share * separation_m * r_hat[i]),
                std::array::from_fn(|i| host_body.velocity_m_s[i] + share * speed * v_hat[i]),
            )
        };
        let (host_x, host_v) = at(-m_c / total);
        let (comp_x, comp_v) = at(m_h / total);
        companion.initial = Initial::Fixed {
            position_m: comp_x,
            velocity_m_s: comp_v,
        };
        let mut entries = self.entries.clone();
        entries[host].initial = Initial::Fixed {
            position_m: host_x,
            velocity_m_s: host_v,
        };
        entries.push(companion);
        self.rebuild(entries)?;
        self.insertions += 1;
        Ok(())
    }

    /// Contract `lab_add_body`: a template body on a circular prograde orbit
    /// about `host` in the reference plane. NaN mass means the default.
    pub fn add_body(
        &mut self,
        template: u32,
        host: usize,
        orbit_m: f64,
        mass_kg: f64,
    ) -> Result<(), Status> {
        let (default_mass, _) = template_default(template).ok_or(Status::Invalid)?;
        let (min, max) = template_range(template).ok_or(Status::Invalid)?;
        let mass_kg = if mass_kg.is_nan() {
            default_mass
        } else {
            mass_kg
        };
        let h = self.entries.get(host).ok_or(Status::Invalid)?;
        let radius_m = template_radius(template, mass_kg);
        if self.entries.len() >= MAX_BODIES
            || !(min..=max).contains(&mass_kg)
            || !(orbit_m.is_finite() && orbit_m > h.radius_m + radius_m)
        {
            return Err(Status::Invalid);
        }
        let host_body = h.body(&self.entries);
        let (r_hat, v_hat) = self.next_phase();
        let speed = (G * (host_body.mass_kg + mass_kg) / orbit_m).sqrt();
        let position_m = std::array::from_fn(|i| host_body.position_m[i] + orbit_m * r_hat[i]);
        // Field 8: the starting distance from the host star (the host itself,
        // or the host planet's star), per the v1.3 clarification.
        let star = self.star_of(host);
        let reference_m = star.filter(|&s| s != host).map_or(orbit_m, |s| {
            norm(difference(
                position_m,
                self.entries[s].body(&self.entries).position_m,
            ))
        });
        let base = TEMPLATES[template as usize];
        let entry = Entry {
            name: label(base, |n| self.entries.iter().any(|e| e.name == n)),
            catalog_anchor: false,
            mass_kg,
            radius_m,
            orbit_m: reference_m,
            catalog_mass_kg: Some(default_mass),
            initial: Initial::Fixed {
                position_m,
                velocity_m_s: std::array::from_fn(|i| host_body.velocity_m_s[i] + speed * v_hat[i]),
            },
            origin: Origin::Template(template),
            builder: true,
            light: None,
            star: star.map(|s| self.entries[s].name),
            age_s: f64::NAN,
        };
        let mut entries = self.entries.clone();
        entries.push(entry);
        self.rebuild(entries)?;
        self.insertions += 1;
        Ok(())
    }

    /// Map a state given in the current snapshot frame (the barycentric frame
    /// every getter reports at t = 0) to the frame `Entry::initial` is stored
    /// in. Empty space stores the barycentric states themselves (`rebuild`),
    /// so there the map is the identity and its outputs stay bit for bit.
    /// Preset 0 keeps its catalog bodies on circular orbits about the
    /// heliocentric anchor, so the stored frame is offset by the current
    /// barycentre (TASK-0107). Horizons refuses `set_state`, but its
    /// sun-relative stored vectors take the same offset for `add_star`.
    fn to_stored_frame(
        &self,
        position_m: [f64; 3],
        velocity_m_s: [f64; 3],
    ) -> ([f64; 3], [f64; 3]) {
        if self.preset == Preset::Empty || self.entries.len() < 2 {
            return (position_m, velocity_m_s);
        }
        let bodies: Vec<Body> = self.entries.iter().map(|e| e.body(&self.entries)).collect();
        let (center, drift) = barycenter(&bodies);
        (
            std::array::from_fn(|k| position_m[k] + center[k]),
            std::array::from_fn(|k| velocity_m_s[k] + drift[k]),
        )
    }

    /// Contract `lab_set_state`: replace a builder body's initial state with
    /// one given in the current snapshot frame.
    pub fn set_state(
        &mut self,
        index: usize,
        position_m: [f64; 3],
        velocity_m_s: [f64; 3],
    ) -> Result<(), Status> {
        let entry = self.entries.get(index).ok_or(Status::Invalid)?;
        if self.preset == Preset::Horizons
            || !entry.builder
            || !position_m
                .iter()
                .chain(&velocity_m_s)
                .all(|v| v.is_finite())
        {
            return Err(Status::Invalid);
        }
        let (position_m, velocity_m_s) = self.to_stored_frame(position_m, velocity_m_s);
        let mut entries = self.entries.clone();
        entries[index].initial = Initial::Fixed {
            position_m,
            velocity_m_s,
        };
        self.rebuild(entries)
    }

    /// A builder star entry, validated against the body cap.
    fn star_entry(
        &self,
        kind: u32,
        position_m: [f64; 3],
        velocity_m_s: [f64; 3],
        orbit_m: f64,
    ) -> Result<Entry, Status> {
        if self.entries.len() >= MAX_BODIES {
            return Err(Status::Invalid);
        }
        let mass_kg = star_default_mass(kind)?;
        let age_s = if kind <= 3 { 0.0 } else { f64::NAN };
        let (radius_m, luminosity, teff) = star_model(kind, mass_kg, age_s)?;
        Ok(Entry {
            name: label("Star", |n| self.entries.iter().any(|e| e.name == n)),
            catalog_anchor: false,
            mass_kg,
            radius_m,
            orbit_m,
            catalog_mass_kg: Some(mass_kg),
            initial: Initial::Fixed {
                position_m,
                velocity_m_s,
            },
            origin: Origin::Star(kind),
            builder: true,
            light: luminosity.is_finite().then_some((luminosity, teff)),
            star: None,
            age_s,
        })
    }

    /// Contract `lab_replace_star` (wasm-v1.9): turn star `index` (catalog,
    /// Horizons or builder star, or a black hole) into star kind `kind` with
    /// the same mass and initial state. Radius, L, T_eff and provenance follow
    /// the new kind at that mass; the age resets (0 for kinds 0–3). The body
    /// becomes a builder body. Kind 5 renames it "<name> (black hole)". Like
    /// every edit it rebuilds from t = 0, atomically.
    pub fn replace_star(&mut self, index: usize, kind: u32) -> Result<(), Status> {
        let entry = self.entries.get(index).ok_or(Status::Invalid)?;
        if !matches!(entry.origin, Origin::Star(_)) || kind as usize >= STAR_KINDS.len() {
            return Err(Status::Invalid);
        }
        let mass_kg = entry.mass_kg;
        let (min, max) = star_range(kind);
        if !(min..=max).contains(&mass_kg) {
            return Err(Status::Invalid);
        }
        let age_s = if kind <= 3 { 0.0 } else { f64::NAN };
        let (radius_m, _, _) = star_model(kind, mass_kg, age_s)?;
        let old_name = entry.name;
        let name = if kind == BLACK_HOLE && !old_name.ends_with(BLACK_HOLE_SUFFIX) {
            let name = intern(format!("{old_name}{BLACK_HOLE_SUFFIX}"));
            // Names are identities (merge records, `Entry::star`).
            if self.entries.iter().any(|e| e.name == name) {
                return Err(Status::Invalid);
            }
            name
        } else {
            old_name
        };
        let mut entries = self.entries.clone();
        for e in &mut entries {
            if e.star == Some(old_name) {
                e.star = Some(name);
            }
        }
        let e = &mut entries[index];
        e.name = name;
        e.radius_m = radius_m;
        e.origin = Origin::Star(kind);
        // Field 9 becomes the new kind's default, as for `lab_add_star`; for
        // kind 4 this keeps observed L and T_eff only at the observed mass.
        e.catalog_mass_kg = Some(star_default_mass(kind)?);
        e.builder = true;
        e.age_s = age_s;
        e.refresh_light();
        self.rebuild(entries)
    }

    /// The star (or black hole) that `index` orbits: itself if it is one, the
    /// star recorded at its insertion, or the anchor for catalog bodies.
    fn star_of(&self, index: usize) -> Option<usize> {
        let entry = &self.entries[index];
        let is_star = |e: &Entry| matches!(e.origin, Origin::Star(_));
        if is_star(entry) {
            return Some(index);
        }
        match entry.star {
            Some(name) => self.entries.iter().position(|e| e.name == name),
            None if !entry.builder => self.entries.iter().position(|e| e.catalog_anchor),
            None => None,
        }
    }

    /// Unit radial and prograde tangential vectors for the next insertion.
    fn next_phase(&self) -> ([f64; 3], [f64; 3]) {
        let (sin, cos) = (f64::from(self.insertions + 1) * GOLDEN_ANGLE_RAD).sin_cos();
        ([cos, sin, 0.0], [-sin, cos, 0.0])
    }

    /// Advance up to `count` intervals with core `step_substepped`, keeping
    /// every committed interval on failure. Contacts merge (wasm-v1.4). Stops
    /// early, still OK, once the work budget is spent or one body remains.
    pub fn step(&mut self, count: u32) -> Result<(), Status> {
        self.steps_taken = 0;
        self.merges.clear();
        self.last_substeps = 0;
        self.last_min_substep_s = f64::NAN;
        self.last_work = 0;
        self.age_outcome = AGE_KEPT;
        if count > MAX_STEPS_PER_CALL {
            return Err(Status::Invalid);
        }
        if !self.runnable() {
            return Err(Status::NotReady);
        }
        let mut work: u64 = 0;
        for _ in 0..count {
            if work >= WORK_BUDGET_PAIRS || self.entries.len() < 2 {
                break;
            }
            let sim = self.sim.as_mut().ok_or(Status::NotReady)?;
            let n = sim.system.bodies().len() as u64;
            let (events, stats) = sim.system.step_substepped()?;
            // Upper bound on trial force evaluations: 2 per accepted substep,
            // at most 2 per rejected trial (one per bisection, s − 1 of them)
            // and per merge retry, each over n(n−1)/2 pairs.
            let trials = 4 * u64::from(stats.substeps) - 2 + 2 * events.len() as u64;
            work += n * (n - 1) / 2 * trials;
            self.last_work = work;
            self.steps_taken += 1;
            self.elapsed_s += self.step_s;
            self.last_substeps = self.last_substeps.max(stats.substeps);
            self.last_min_substep_s = self.last_min_substep_s.min(stats.min_substep_s);
            for event in events {
                self.record_merge(event.survivor, event.absorbed);
            }
            // Survivors carry the merged mass and radius into later rebuilds.
            // Core already gives a black-hole survivor r_s = 2GM/c² at the
            // merged mass (TASK-0068), so the radius is copied as is.
            let sim = self.sim.as_ref().ok_or(Status::NotReady)?;
            for (index, entry) in self.entries.iter_mut().enumerate() {
                let Some(&body) = sim.system.bodies().get(index) else {
                    break;
                };
                if entry.mass_kg != body.mass_kg {
                    entry.mass_kg = body.mass_kg;
                    // An aged survivor keeps its age, clamped (v1.7).
                    self.age_outcome = self.age_outcome.max(entry.retune_age());
                    // A surviving star's L and T_eff follow its new mass (v1.5).
                    entry.refresh_light();
                }
                entry.radius_m = body.radius_m;
            }
        }
        Ok(())
    }

    /// Replay one core merge on the config (indices just before removal).
    fn record_merge(&mut self, survivor: usize, absorbed: usize) {
        // Resolve the survivor's configured state before removing the old
        // anchor. A circular survivor must never be rebuilt around itself.
        if self.entries[absorbed].catalog_anchor {
            let body = self.entries[survivor].body(&self.entries);
            let entry = &mut self.entries[survivor];
            entry.catalog_anchor = true;
            entry.initial = Initial::Fixed {
                position_m: body.position_m,
                velocity_m_s: body.velocity_m_s,
            };
        }
        let name = self.entries[survivor].name;
        let gone = self.entries.remove(absorbed);
        let slot = match (gone.builder, gone.origin) {
            (false, Origin::Star(_)) => 0.0,
            (false, Origin::Template(t)) => f64::from(t + 1),
            _ => absorbed as f64,
        };
        for entry in &mut self.entries {
            if entry.star == Some(gone.name) {
                entry.star = Some(name);
            }
        }
        self.merges.push(MergeRecord {
            survivor: name,
            absorbed: gone.name,
            time_s: self.elapsed_s,
            slot,
        });
    }

    pub fn merge_count(&self) -> usize {
        self.merges.len()
    }

    /// Contract `lab_merge(i, field)`: 0 survivor index after the call (a
    /// survivor absorbed later in the same call resolves to its absorber),
    /// 1 simulated time at the end of the merging interval (s), 2 slot.
    pub fn merge_field(&self, i: usize, field: u32) -> f64 {
        let Some(record) = self.merges.get(i) else {
            return f64::NAN;
        };
        match field {
            0 => {
                let mut name = record.survivor;
                for later in &self.merges[i + 1..] {
                    if later.absorbed == name {
                        name = later.survivor;
                    }
                }
                self.entries
                    .iter()
                    .position(|e| e.name == name)
                    .map_or(f64::NAN, |k| k as f64)
            }
            1 => record.time_s,
            2 => record.slot,
            _ => f64::NAN,
        }
    }

    pub fn merge_name(&self, i: usize) -> Option<&'static str> {
        self.merges.get(i).map(|m| m.absorbed)
    }

    /// Maximum accepted substeps per interval in the most recent `step`.
    pub fn last_substeps(&self) -> u32 {
        self.last_substeps
    }

    /// Shortest accepted substep (s) in the most recent `step`; NaN if none.
    pub fn last_min_substep_s(&self) -> f64 {
        self.last_min_substep_s
    }

    pub fn steps_taken(&self) -> u32 {
        self.steps_taken
    }

    pub fn body_count(&self) -> usize {
        self.entries.len()
    }

    /// Contract `lab_runnable`: at least two bodies and a built system. A
    /// merge down to one body makes it 0 (wasm-v1.4).
    pub fn runnable(&self) -> bool {
        self.sim.is_some() && self.entries.len() >= 2
    }

    /// Current states: the system's, or the staged config's when not runnable.
    fn states(&self) -> Vec<Body> {
        match &self.sim {
            Some(sim) => sim.system.bodies().to_vec(),
            None => self.entries.iter().map(|e| e.body(&self.entries)).collect(),
        }
    }

    /// Contract `lab_body(index, field)`; NaN when out of range.
    pub fn body_field(&self, index: usize, field: u32) -> f64 {
        let Some(entry) = self.entries.get(index) else {
            return f64::NAN;
        };
        let body = match &self.sim {
            Some(sim) => sim.system.bodies()[index],
            None => entry.body(&self.entries),
        };
        match field {
            0 => body.mass_kg,
            1 => body.radius_m,
            2..=4 => body.position_m[(field - 2) as usize],
            5..=7 => body.velocity_m_s[(field - 5) as usize],
            8 => entry.orbit_m,
            9 => entry.catalog_mass_kg.unwrap_or(f64::NAN),
            10 => f64::from(entry.origin.kind() as u8),
            11 => entry.origin.id(),
            // wasm-v1.6: added by a builder export or as Nova.
            12 => f64::from(u8::from(entry.builder || entry.origin == Origin::Nova)),
            // wasm-v1.7: age and t_MS of generated main-sequence stars.
            13 => entry.age_s,
            14 if entry.origin.ages() => {
                main_sequence_lifetime_s(entry.mass_kg).unwrap_or(f64::NAN)
            }
            _ => f64::NAN,
        }
    }

    /// Contract `lab_derived(index, field)`: display-only diagnostics from the
    /// current state. Classifications: docs/DATA_SOURCES.md.
    pub fn derived(&self, index: usize, field: u32) -> f64 {
        let Some(entry) = self.entries.get(index) else {
            return f64::NAN;
        };
        let states = self.states();
        let body = &states[index];
        let star = matches!(entry.origin.kind(), Kind::Star | Kind::BlackHole);
        match field {
            0..=3 | 10 | 11 => {
                let host = hill_host(&states, index);
                // wasm-v1.16: a body outside a bound star pair and bound to
                // it orbits the pair; field 0 is then the sentinel −1.
                let pair = host.and_then(|h| self.pair_host(&states, index, h));
                let elements = || match pair {
                    Some((i, j)) => orbit(body, &pair_body(&states[i], &states[j])),
                    None => host.and_then(|h| orbit(body, &states[h])),
                };
                match (field, pair) {
                    (0, Some(_)) => PAIR_HOST,
                    (0, None) => host.map_or(f64::NAN, |h| h as f64),
                    (10, Some((i, _))) => i as f64,
                    (11, Some((_, j))) => j as f64,
                    (10 | 11, None) => f64::NAN,
                    _ => elements().map_or(f64::NAN, |(a, e, p)| [a, e, p][(field - 1) as usize]),
                }
            }
            4 if !star => self
                .equilibrium_temperature(&states, index)
                .unwrap_or(f64::NAN),
            5 if !star => self.habitable_status(&states, index).unwrap_or(f64::NAN),
            6 => entry.light.map_or(f64::NAN, |(l, _)| l),
            7 => entry.light.map_or(f64::NAN, |(_, t)| t),
            // Provenance of fields 6 and 7: 0 observed (IAU nominal), 1 zero-age
            // fit (Tout et al. 1996), 2 evolved (Hurley et al. 2000, v1.7).
            8 => entry.light.map_or(f64::NAN, |_| {
                if entry.age_s > 0.0 {
                    2.0
                } else {
                    f64::from(u8::from(entry.zero_age_light()))
                }
            }),
            // wasm-v1.7: the Bond albedo field 4 uses (template value or the
            // 0.3 default); NaN for stars and black holes.
            9 if !star => entry.origin.albedo(),
            _ => f64::NAN,
        }
    }

    /// wasm-v1.16 pair host. `host` is the v1.5 Hill host of `index`. The
    /// pair is `host` and its nearest other star or black hole `c` (not the
    /// body itself) when all of these hold: the two stars are bound to each
    /// other; the body is farther than their separation from both `host` and
    /// their barycentre (it is outside the pair, not on an S-type orbit); and
    /// its two-body energy about the barycentre, with μ = G(m + M₁ + M₂), is
    /// negative. Returns the two indices in ascending order.
    fn pair_host(&self, states: &[Body], index: usize, host: usize) -> Option<(usize, usize)> {
        let starlike =
            |j: usize| matches!(self.entries[j].origin.kind(), Kind::Star | Kind::BlackHole);
        if !starlike(host) {
            return None;
        }
        let distance = |a: &Body, b: &Body| norm(difference(a.position_m, b.position_m));
        let companion = (0..states.len())
            .filter(|&j| j != host && j != index && starlike(j))
            .min_by(|&a, &b| {
                distance(&states[a], &states[host]).total_cmp(&distance(&states[b], &states[host]))
            })?;
        let (h, c, body) = (&states[host], &states[companion], &states[index]);
        let separation = distance(h, c);
        let centre = pair_body(h, c);
        let outside = distance(body, h) > separation && distance(body, &centre) > separation;
        (outside && orbit(c, h).is_some() && orbit(body, &centre).is_some())
            .then(|| (host.min(companion), host.max(companion)))
    }

    /// Both total flux and the brightest star require every stellar luminosity.
    /// Black holes are a separate kind and emit no starlight in this model.
    fn lights(&self) -> Option<impl Iterator<Item = (usize, f64, f64)> + '_> {
        if self
            .entries
            .iter()
            .any(|e| e.origin.kind() == Kind::Star && e.light.is_none_or(|(l, _)| !l.is_finite()))
        {
            return None;
        }
        Some(
            self.entries
                .iter()
                .enumerate()
                .filter_map(|(j, e)| e.light.map(|(l, t)| (j, l, t))),
        )
    }

    /// T_eq from the bolometric flux of every luminous star:
    /// T⁴ = (1 − A) f Σ L_j / (4πσ d_j²), f = 1/4. It uses each star's model
    /// L, so it agrees with fields 5–7 even when the contact radius does not
    /// satisfy L = 4πR²σT_eff⁴ (mass-edited catalog Sun, merged stars).
    /// NaN inside a star's contact radius.
    fn equilibrium_temperature(&self, states: &[Body], index: usize) -> Option<f64> {
        let albedo = self.entries[index].origin.albedo();
        let mut flux = 0.0;
        let mut any = false;
        for (j, l, _) in self.lights()? {
            let d = norm(difference(states[index].position_m, states[j].position_m));
            if !(l > 0.0 && d.is_finite() && d > states[j].radius_m) {
                return None;
            }
            flux += l / (4.0 * PI * d * d);
            any = true;
        }
        let t4 = (1.0 - albedo) * REDISTRIBUTION * flux / STEFAN_BOLTZMANN;
        (any && t4.is_finite()).then(|| t4.sqrt().sqrt())
    }

    /// −1 inside, 0 within, 1 outside the Kopparapu et al. (2014) conservative
    /// habitable zone of the brightest star.
    fn habitable_status(&self, states: &[Body], index: usize) -> Option<f64> {
        let (j, l, teff) = self.lights()?.max_by(|a, b| a.1.total_cmp(&b.1))?;
        let zone = astro_models::habitable_zone(l, teff).ok()?;
        let d = norm(difference(states[index].position_m, states[j].position_m));
        Some(if d < zone.inner_m.value {
            -1.0
        } else if d > zone.outer_m.value {
            1.0
        } else {
            0.0
        })
    }

    /// Contract `lab_hz_edges(star, edge)`: Kopparapu et al. (2014)
    /// conservative edge in metres from the star (0 inner runaway greenhouse,
    /// 1 outer maximum greenhouse) at its current L and T_eff. NaN for
    /// non-luminous bodies and outside 2600–7200 K.
    pub fn hz_edge(&self, star: usize, edge: u32) -> f64 {
        let Some((l, teff)) = self.entries.get(star).and_then(|e| e.light) else {
            return f64::NAN;
        };
        let Ok(zone) = astro_models::habitable_zone(l, teff) else {
            return f64::NAN;
        };
        match edge {
            0 => zone.inner_m.value,
            1 => zone.outer_m.value,
            _ => f64::NAN,
        }
    }

    /// Contract `lab_roche_limit(primary, satellite, rigid)`: Roche limit in
    /// metres from the primary's centre, from both bodies' current bulk
    /// densities (astro-models `tides`). `rigid` 0 fluid, 1 rigid.
    pub fn roche_limit(&self, primary: usize, satellite: usize, rigid: u32) -> f64 {
        let states = self.states();
        if primary == satellite || primary >= states.len() || satellite >= states.len() {
            return f64::NAN;
        }
        let density =
            |b: &Body| astro_models::bulk_density_kg_m3(b.mass_kg, b.radius_m).map(|d| d.value);
        let (p, s) = (&states[primary], &states[satellite]);
        let (Ok(rho_p), Ok(rho_s)) = (density(p), density(s)) else {
            return f64::NAN;
        };
        let limit = match rigid {
            0 => astro_models::roche_limit_fluid_m(p.radius_m, rho_p, rho_s),
            1 => astro_models::roche_limit_rigid_m(p.radius_m, rho_p, rho_s),
            _ => return f64::NAN,
        };
        limit.map_or(f64::NAN, |d| d.value)
    }

    /// Contract `lab_lagrange(primary, secondary, point, axis)`: L1–L5 in the
    /// current snapshot frame for the pair's instantaneous separation, in the
    /// circular restricted approximation. The rotating frame's +y follows
    /// the secondary's motion relative to the primary, so L4 leads it. NaN for
    /// bad arguments, zero separation, or a pair at relative rest or moving
    /// along its line of centres (no orbital plane).
    pub fn lagrange(&self, primary: usize, secondary: usize, point: u32, axis: u32) -> f64 {
        let states = self.states();
        if primary == secondary || primary >= states.len() || secondary >= states.len() || axis > 2
        {
            return f64::NAN;
        }
        let (p, s) = (&states[primary], &states[secondary]);
        let total = p.mass_kg + s.mass_kg;
        let mu = s.mass_kg / total;
        let Some([x, y]) = overlays::lagrange_unit(mu, point) else {
            return f64::NAN;
        };
        let r = difference(s.position_m, p.position_m);
        let d = norm(r);
        let h = cross(r, difference(s.velocity_m_s, p.velocity_m_s));
        let hn = norm(h);
        if !(d > 0.0 && hn > 0.0 && hn.is_finite()) {
            return f64::NAN;
        }
        let x_hat = r.map(|c| c / d);
        // ĥ × x̂ points along the secondary's motion in the orbital plane.
        let y_hat = cross(h.map(|c| c / hn), x_hat);
        let k = axis as usize;
        let barycenter = (p.mass_kg * p.position_m[k] + s.mass_kg * s.position_m[k]) / total;
        barycenter + d * (x * x_hat[k] + y * y_hat[k])
    }

    /// Contract `lab_lagrange_stable(primary, secondary)`: 1 if L4/L5 are
    /// linearly stable by Routh's criterion (smaller mass fraction below
    /// 0.03852), else 0. Bad indices also give 0; `lagrange` then reads NaN.
    pub fn lagrange_stable(&self, primary: usize, secondary: usize) -> bool {
        let states = self.states();
        primary != secondary
            && primary < states.len()
            && secondary < states.len()
            && overlays::routh_stable(states[primary].mass_kg, states[secondary].mass_kg)
                .unwrap_or(false)
    }

    pub fn name(&self, index: usize) -> Option<&'static str> {
        self.entries.get(index).map(|e| e.name)
    }

    pub fn elapsed_s(&self) -> f64 {
        self.elapsed_s
    }

    pub fn bodies(&self) -> &[Body] {
        self.sim.as_ref().map_or(&[], |s| s.system.bodies())
    }

    /// `(E − E₀) / |E₀|`; NaN when not runnable.
    pub fn energy_drift(&self) -> f64 {
        self.sim.as_ref().map_or(f64::NAN, |s| {
            (s.system.energy_j() - s.baseline.energy_j) / s.baseline.energy_j.abs()
        })
    }

    /// `|P − P₀| / Σ mᵢ|vᵢ|₀` (P₀ ≈ 0 in the barycentric frame).
    pub fn momentum_drift(&self) -> f64 {
        self.sim.as_ref().map_or(f64::NAN, |s| {
            norm(difference(s.system.momentum(), s.baseline.momentum)) / s.baseline.momentum_scale
        })
    }

    /// `|L − L₀| / |L₀|`
    pub fn angular_drift(&self) -> f64 {
        self.sim.as_ref().map_or(f64::NAN, |s| {
            let l0 = s.baseline.angular_momentum;
            norm(difference(s.system.angular_momentum(), l0)) / norm(l0)
        })
    }
}

/// wasm-v1.5 host rule. Bodies are taken in decreasing mass (lower index
/// first on ties); the first is dominant, with no host and an unbounded Hill
/// sphere. Each other body's host is the least massive earlier body whose Hill
/// sphere r_H = d (m / 3M)^(1/3), with d its current distance from its own
/// host of mass M, contains it. The dominant body always qualifies.
fn hill_host(states: &[Body], index: usize) -> Option<usize> {
    if index >= states.len() {
        return None;
    }
    let mut order: Vec<usize> = (0..states.len()).collect();
    order.sort_by(|&a, &b| {
        states[b]
            .mass_kg
            .total_cmp(&states[a].mass_kg)
            .then(a.cmp(&b))
    });
    let distance =
        |a: usize, b: usize| norm(difference(states[a].position_m, states[b].position_m));
    let mut host = vec![None; states.len()];
    let mut hill = vec![f64::INFINITY; states.len()];
    for (rank, &i) in order.iter().enumerate().skip(1) {
        // Earlier entries are at least as massive; scanning from the latest
        // finds the least massive container first.
        let h = order[..rank]
            .iter()
            .rev()
            .copied()
            .find(|&j| distance(i, j) < hill[j])
            .unwrap_or(order[0]);
        host[i] = Some(h);
        hill[i] = distance(i, h) * (states[i].mass_kg / (3.0 * states[h].mass_kg)).cbrt();
        if i == index {
            break;
        }
    }
    host[index]
}

/// wasm-v1.16 field 0 value when the host is a star pair (fields 10, 11).
/// Outside every older consumer's valid host range [0, n), so an older UI
/// rejects the snapshot instead of naming one star as the host.
const PAIR_HOST: f64 = -1.0;

/// A point mass at the barycentre of `a` and `b` with their combined mass and
/// barycentric velocity (radius unused).
fn pair_body(a: &Body, b: &Body) -> Body {
    let m = a.mass_kg + b.mass_kg;
    let mean = |x: [f64; 3], y: [f64; 3]| {
        std::array::from_fn(|k| (a.mass_kg * x[k] + b.mass_kg * y[k]) / m)
    };
    Body {
        mass_kg: m,
        radius_m: a.radius_m.max(b.radius_m),
        position_m: mean(a.position_m, b.position_m),
        velocity_m_s: mean(a.velocity_m_s, b.velocity_m_s),
    }
}

/// Osculating two-body (a, e, P) of `body` relative to `host` with
/// μ = G(m + M). `None` when unbound or degenerate.
fn orbit(body: &Body, host: &Body) -> Option<(f64, f64, f64)> {
    let mu = G * (body.mass_kg + host.mass_kg);
    let r = difference(body.position_m, host.position_m);
    let v = difference(body.velocity_m_s, host.velocity_m_s);
    let (rn, vn) = (norm(r), norm(v));
    let energy = 0.5 * vn * vn - mu / rn;
    if !(energy.is_finite() && energy < 0.0) {
        return None;
    }
    let a = -mu / (2.0 * energy);
    let h = cross(r, v);
    // e = (v × h)/μ − r̂
    let vxh = cross(v, h);
    let e = norm(std::array::from_fn(|i| vxh[i] / mu - r[i] / rn));
    let period = std::f64::consts::TAU * (a * a * a / mu).sqrt();
    Some((a, e, period))
}

fn cross(a: [f64; 3], b: [f64; 3]) -> [f64; 3] {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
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

    /// Two 1 kg, 1 m bodies passing at 1 km with a 2e4 m/s closing speed. No
    /// contact, but at the finest substep h/4096 ≈ 0.88 s the relative travel
    /// (1.8e4 m) still exceeds 0.1 r near closest approach, so core reports
    /// CloseEncounter there, after roughly 2e10 / 2e4 / 3600 ≈ 278 intervals.
    fn flyby_lab() -> Lab {
        let body = |x: f64, y: f64, v: f64| Body {
            mass_kg: 1.0,
            radius_m: 1.0,
            position_m: [x, y, 0.0],
            velocity_m_s: [v, 0.0, 0.0],
        };
        let system = System::with_substeps(
            vec![body(-1e10, -500.0, 1e4), body(1e10, 500.0, -1e4)],
            STEP_S,
        )
        .unwrap();
        let entry = |name| Entry {
            name,
            catalog_anchor: false,
            mass_kg: 1.0,
            radius_m: 1.0,
            orbit_m: 1e10,
            catalog_mass_kg: Some(1.0),
            initial: Initial::Circular { slot: 0 },
            origin: Origin::Template(0),
            builder: false,
            light: None,
            star: None,
            age_s: f64::NAN,
        };
        let baseline = Baseline {
            energy_j: system.energy_j(),
            momentum: system.momentum(),
            angular_momentum: system.angular_momentum(),
            momentum_scale: 2e4,
        };
        Lab {
            preset: Preset::Inner,
            entries: vec![entry("A"), entry("B")],
            insertions: 0,
            sim: Some(Sim { system, baseline }),
            elapsed_s: 0.0,
            steps_taken: 0,
            merges: Vec::new(),
            last_substeps: 0,
            last_min_substep_s: f64::NAN,
            step_s: STEP_S,
            last_work: 0,
            age_outcome: AGE_KEPT,
        }
    }

    #[test]
    fn step_stops_at_first_failure_and_keeps_prior_steps() {
        let mut lab = flyby_lab();
        assert_eq!(lab.step(1000), Err(Status::Encounter));
        let k = lab.steps_taken();
        assert!(k > 200 && k < 1000, "failed after {k} steps");
        assert_eq!(lab.elapsed_s, f64::from(k) * STEP_S);
        assert_eq!(lab.merge_count(), 0);

        // The kept state is exactly k successful intervals from the start.
        let mut reference = flyby_lab();
        for _ in 0..k {
            let sim = reference.sim.as_mut().unwrap();
            sim.system.step_substepped().unwrap();
        }
        assert_eq!(lab.bodies(), reference.bodies());
        // A further step fails immediately and changes nothing.
        let kept = lab.bodies().to_vec();
        assert_eq!(lab.step(5), Err(Status::Encounter));
        assert_eq!(lab.steps_taken(), 0);
        assert_eq!(lab.bodies(), kept.as_slice());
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
