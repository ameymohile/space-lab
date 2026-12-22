//! wasm-v1.3 builder and derived observables (TASK-0021). Every tolerance
//! states its derivation; see docs/DATA_SOURCES.md "Builder (wasm-v1.3)".

use simulation_core::G;
use simulation_wasm::lab::{self, earth_mass_kg, Lab, Preset, Status, AU_M, STEP_S};
use simulation_wasm::*;
use std::f64::consts::{PI, TAU};

const SIGMA: f64 = 5.670_374_419e-8;
const DAY_S: f64 = 86_400.0;
const SUN_LIKE: u32 = 1;
const B_TYPE: u32 = 3;
const PRESENT_SUN: u32 = 4;
const BLACK_HOLE: u32 = 5;
const EARTH_T: u32 = 2;
const MOON_T: u32 = 8;
const SUPER_EARTH: u32 = 10;
const HOT_JUPITER: u32 = 12;
const COMET: u32 = 17;

fn empty() -> Lab {
    Lab::from_preset(Preset::Empty).unwrap()
}

/// Every observable, including the v1.3 fields and diagnostics, as bits.
fn snapshot(lab: &Lab) -> Vec<u64> {
    let mut out = vec![
        lab.body_count() as u64,
        u64::from(lab.runnable()),
        lab.elapsed_s().to_bits(),
    ];
    for i in 0..lab.body_count() {
        out.extend((0..12).map(|f| lab.body_field(i, f).to_bits()));
        out.extend((0..8).map(|f| lab.derived(i, f).to_bits()));
        out.extend(lab.name(i).unwrap().bytes().map(u64::from));
    }
    out.extend(
        [
            lab.energy_drift(),
            lab.momentum_drift(),
            lab.angular_drift(),
        ]
        .map(f64::to_bits),
    );
    out
}

fn assert_rejected(
    lab: &mut Lab,
    expected: Status,
    f: impl FnOnce(&mut Lab) -> Result<(), Status>,
) {
    let before = snapshot(lab);
    assert_eq!(f(lab), Err(expected));
    assert_eq!(snapshot(lab), before, "failed edit must not change the lab");
}

fn position(lab: &Lab, i: usize) -> [f64; 3] {
    std::array::from_fn(|k| lab.body_field(i, 2 + k as u32))
}

fn velocity(lab: &Lab, i: usize) -> [f64; 3] {
    std::array::from_fn(|k| lab.body_field(i, 5 + k as u32))
}

fn distance(lab: &Lab, i: usize, j: usize) -> f64 {
    let (a, b) = (position(lab, i), position(lab, j));
    (0..3).map(|k| (a[k] - b[k]).powi(2)).sum::<f64>().sqrt()
}

fn rel(a: f64, b: f64) -> f64 {
    ((a - b) / b).abs()
}

/// Two ZAMS Sun-like stars on a 1 au mutual circular orbit.
fn binary() -> Lab {
    let mut lab = empty();
    lab.add_star(SUN_LIKE, 0.0, 0.0, 0.0, 0.0).unwrap();
    lab.add_companion(SUN_LIKE, 0, AU_M).unwrap();
    lab
}

#[test]
fn empty_preset_is_not_runnable_until_two_bodies() {
    let mut lab = empty();
    assert_eq!(Preset::Empty.name(), "Empty space");
    assert!(Preset::Empty.epoch_jd_tdb().is_nan());
    assert_eq!(lab.body_count(), 0);
    assert!(!lab.runnable());
    assert_eq!(lab.step(1), Err(Status::NotReady));
    assert_eq!(lab.steps_taken(), 0);
    assert!(lab.energy_drift().is_nan());
    assert!(lab.momentum_drift().is_nan());
    assert!(lab.angular_drift().is_nan());

    // One star: staged and readable, placed as given, still not runnable.
    lab.add_star(SUN_LIKE, 3.0e9, -2.0e9, 10.0, 20.0).unwrap();
    assert_eq!(lab.body_count(), 1);
    assert!(!lab.runnable());
    assert_eq!(lab.name(0), Some("Star 1"));
    assert_eq!(position(&lab, 0), [3.0e9, -2.0e9, 0.0]);
    assert_eq!(velocity(&lab, 0), [10.0, 20.0, 0.0]);
    assert_eq!(lab.body_field(0, 8), 0.0);
    assert_eq!(lab.step(1), Err(Status::NotReady));
    assert!(lab.energy_drift().is_nan());
    assert!(lab.derived(0, 0).is_nan(), "a lone body has no host");

    // A second star makes it runnable, built from t = 0 about the barycenter.
    lab.add_star(SUN_LIKE, -3.0e11, 2.0e11, -10.0, 15_000.0)
        .unwrap();
    assert!(lab.runnable());
    assert_eq!(lab.name(1), Some("Star 2"));
    assert_eq!(lab.elapsed_s(), 0.0);
    let m: f64 = (0..2).map(|i| lab.body_field(i, 0)).sum();
    for k in 0..3 {
        let com: f64 = (0..2)
            .map(|i| lab.body_field(i, 0) * position(&lab, i)[k])
            .sum();
        // Cancellation of two ~1.8e11 m terms: ≲ 1e-4 m of rounding.
        assert!(com.abs() / m < 1e-4, "barycenter at the origin");
    }
    assert_eq!(lab.step(10), Ok(()));
    assert!(lab.energy_drift().is_finite());

    // Dropping back to one body stops it again.
    lab.remove_body(0).unwrap();
    assert!(!lab.runnable());
    assert_eq!(lab.step(1), Err(Status::NotReady));
    lab.remove_body(0).unwrap();
    assert_eq!(lab.body_count(), 0);
    assert_eq!(lab.remove_body(0), Err(Status::Invalid));
}

#[test]
fn binary_is_bound_with_the_kepler_period() {
    let mut lab = binary();
    let (m1, m2) = (lab.body_field(0, 0), lab.body_field(1, 0));
    let mu = G * (m1 + m2);
    let period = TAU * (AU_M.powi(3) / mu).sqrt();
    // Equal masses: the dominant body is the lower index, so star 1 has no host.
    assert!(lab.derived(0, 0).is_nan());
    assert_eq!(lab.derived(1, 0), 0.0);
    // The initial state is an exact circle up to a few roundings: 1e-12.
    assert!(rel(lab.derived(1, 1), AU_M) < 1e-12);
    assert!(lab.derived(1, 2) < 1e-9);
    assert!(rel(lab.derived(1, 3), period) < 1e-12);
    assert_eq!(lab.body_field(1, 8), AU_M);
    assert!(rel(distance(&lab, 0, 1), AU_M) < 1e-14);

    // Integrate one period's worth of whole steps. Verlet's phase lag is
    // 2πq²/3 per orbit with q = 2πh/P ≈ 1.0e-3, i.e. ≈ 2e-6 rad; 1e-4 rad
    // leaves room for rounding. The bound orbit keeps a to Verlet's O(q²)
    // energy oscillation ≈ 1e-6; 1e-5 gives 10× headroom.
    let angle = |lab: &Lab| {
        let (a, b) = (position(lab, 0), position(lab, 1));
        (b[1] - a[1]).atan2(b[0] - a[0])
    };
    let start = angle(&lab);
    let n = (period / STEP_S).floor() as u32;
    lab.step(n).unwrap();
    let expected = (start + TAU * f64::from(n) * STEP_S / period).rem_euclid(TAU);
    let got = angle(&lab).rem_euclid(TAU);
    assert!((got - expected).abs() < 1e-4, "phase {got} vs {expected}");
    assert!(rel(lab.derived(1, 1), AU_M) < 1e-5);
}

#[test]
fn companion_preserves_the_hosts_prior_motion() {
    let mut lab = empty();
    lab.add_star(SUN_LIKE, 1.0e11, 0.0, 0.0, 5_000.0).unwrap();
    lab.add_star(PRESENT_SUN, -1.0e13, 0.0, 0.0, 0.0).unwrap();
    // Star 1's state relative to star 2 before the companion. The global
    // barycenter shift changes when mass is added, so compare relative states.
    let relative = |lab: &Lab, x: [f64; 6]| -> Vec<f64> {
        (0..6)
            .map(|k| x[k] - lab.body_field(1, 2 + k as u32))
            .collect()
    };
    let state = |lab: &Lab, i: usize| -> [f64; 6] {
        std::array::from_fn(|k| lab.body_field(i, 2 + k as u32))
    };
    let before = relative(&lab, state(&lab, 0));
    lab.add_companion(B_TYPE - 1, 0, 0.5 * AU_M).unwrap();
    // The new pair's barycenter carries star 1's prior state, up to rounding
    // of the 1e13 m and 5e4 m/s scales.
    let (m0, m2) = (lab.body_field(0, 0), lab.body_field(2, 0));
    let (s0, s2) = (state(&lab, 0), state(&lab, 2));
    let pair = relative(
        &lab,
        std::array::from_fn(|k| (m0 * s0[k] + m2 * s2[k]) / (m0 + m2)),
    );
    for k in 0..6 {
        let scale = if k < 3 { 1.0e13 } else { 5.0e4 };
        assert!(
            (pair[k] - before[k]).abs() < 1e-12 * scale,
            "component {k}: {} vs {}",
            pair[k],
            before[k]
        );
    }
    // The F-type companion (1.4 M☉) is the most massive body, so it has no
    // host and star 1 orbits it.
    assert!(lab.derived(2, 0).is_nan());
    assert_eq!(lab.derived(0, 0), 2.0);
    assert!(rel(lab.derived(0, 1), 0.5 * AU_M) < 1e-12);
    assert_eq!(lab.body_field(2, 8), 0.5 * AU_M);
    // Only builder stars take companions.
    let mut inner = Lab::new().unwrap();
    assert_rejected(&mut inner, Status::Invalid, |l| {
        l.add_companion(SUN_LIKE, 0, AU_M)
    });
}

#[test]
fn a_planet_around_each_star_of_a_binary() {
    let mut lab = empty();
    lab.add_star(SUN_LIKE, 0.0, 0.0, 0.0, 0.0).unwrap();
    lab.add_companion(SUN_LIKE, 0, 50.0 * AU_M).unwrap();
    lab.add_body(EARTH_T, 0, AU_M, f64::NAN).unwrap();
    lab.add_body(EARTH_T, 1, AU_M, f64::NAN).unwrap();
    assert_eq!(lab.name(2), Some("Earth 1"));
    assert_eq!(lab.name(3), Some("Earth 2"));
    assert_eq!(lab.body_field(2, 0), earth_mass_kg());
    for (planet, host) in [(2, 0.0), (3, 1.0)] {
        assert_eq!(lab.derived(planet, 0), host);
        // The relative state is an exact circle about the host. 1e-12.
        assert!(rel(lab.derived(planet, 1), AU_M) < 1e-12);
        assert!(lab.derived(planet, 2) < 1e-9);
        assert_eq!(lab.body_field(planet, 8), AU_M);
        assert_eq!(lab.body_field(planet, 10), 1.0);
        assert_eq!(lab.body_field(planet, 11), f64::from(EARTH_T));
    }
    // A moon around the second planet: field 8 is its starting distance from
    // that planet's star (v1.3 clarification), not from the planet.
    lab.add_body(MOON_T, 3, 4.0e8, f64::NAN).unwrap();
    assert_eq!(lab.body_field(4, 10), 2.0);
    assert!(rel(lab.body_field(4, 8), distance(&lab, 1, 4)) < 1e-12);
    assert!((lab.body_field(4, 8) - AU_M).abs() <= 4.0e8 * (1.0 + 1e-12));

    lab.step(24 * 30).unwrap();
    // After 30 days the companion's tide, ~2(m/M)(a/D)³ ≈ 1.6e-5 of the host's
    // pull, perturbs a at that order; 1e-3 is generous.
    for planet in [2, 3] {
        assert!(rel(lab.derived(planet, 1), AU_M) < 1e-3);
    }
}

#[test]
fn template_defaults_limits_and_radius_rules() {
    assert_eq!(lab_template_count(), 18);
    assert_eq!(lab_star_kind_count(), 6);
    assert_eq!(
        lab_template_name_len(SUPER_EARTH),
        "Super-Earth".len() as u32
    );
    assert_eq!(
        (lab_template_name_ptr(18), lab_template_name_len(18)),
        (0, 0)
    );
    assert_eq!(
        (lab_star_kind_name_ptr(6), lab_star_kind_name_len(6)),
        (0, 0)
    );
    assert!(lab_template_limit(18, 0).is_nan());
    assert!(lab_template_limit(0, 2).is_nan());

    let me = earth_mass_kg();
    // Catalog templates: the catalog-mass edit range [0.1, 10] ×.
    assert_eq!(lab_template_limit(EARTH_T, 0), 0.1 * me);
    assert_eq!(lab_template_limit(EARTH_T, 1), 10.0 * me);
    // Super-Earth (Kepler-10 b, 3.24 M⊕): [0.5, 2] × clipped to the Chen &
    // Kipping Neptunian class, which starts at 2.04 M⊕.
    assert!(rel(lab_template_limit(SUPER_EARTH, 0), 2.04 * me) < 1e-15);
    assert!(rel(lab_template_limit(SUPER_EARTH, 1), 6.48 * me) < 1e-15);
    // Hot Jupiter (HD 209458 b): the Jovian class starts at 0.414 M_J.
    let jupiter = lab::template_default(4).unwrap().0;
    assert!(rel(lab_template_limit(HOT_JUPITER, 0), 0.414 * jupiter) < 1e-15);
    // Comet (Halley): constant density, [0.5, 2] × 3.2e14 kg.
    assert_eq!(lab_template_limit(COMET, 0), 1.6e14);
    assert_eq!(lab_template_limit(COMET, 1), 6.4e14);

    let mut lab = empty();
    lab.add_star(SUN_LIKE, 0.0, 0.0, 0.0, 0.0).unwrap();
    let r_earth = lab::template_default(EARTH_T).unwrap().1;
    lab.add_body(SUPER_EARTH, 0, 0.5 * AU_M, f64::NAN).unwrap();
    assert!(rel(lab.body_field(1, 0), 3.24 * me) < 1e-15);
    assert!(rel(lab.body_field(1, 1), 1.47 * r_earth) < 1e-15);
    assert_eq!(lab.body_field(1, 9), lab.body_field(1, 0));
    assert_eq!(lab.name(1), Some("Super-Earth 1"));
    // At 2 × the default mass: R = R₀ 2^0.589 (Chen & Kipping Neptunian slope).
    lab.add_body(SUPER_EARTH, 0, 0.8 * AU_M, 6.48 * me).unwrap();
    let r2 = 1.47 * r_earth * 2f64.powf(0.589);
    assert!(rel(lab.body_field(2, 1), r2) < 1e-14);
    assert_eq!(lab.name(2), Some("Super-Earth 2"));
    // A mass edit follows the same rule, so history does not matter.
    lab.set_mass(1, 6.48 * me).unwrap();
    assert_eq!(lab.body_field(1, 1), lab.body_field(2, 1));
    // Names reuse the smallest free number.
    lab.remove_body(1).unwrap();
    lab.add_body(SUPER_EARTH, 0, 1.2 * AU_M, f64::NAN).unwrap();
    assert_eq!(lab.name(2), Some("Super-Earth 1"));
    // Out-of-range masses are refused atomically.
    assert_rejected(&mut lab, Status::Invalid, |l| {
        l.add_body(SUPER_EARTH, 0, 2.0 * AU_M, 2.0 * me)
    });
    assert_rejected(&mut lab, Status::Invalid, |l| {
        l.add_body(SUPER_EARTH, 0, 2.0 * AU_M, 6.5 * me)
    });
    assert_rejected(&mut lab, Status::Invalid, |l| l.set_mass(1, 7.0 * me));
    // A comet is a small body on a circular orbit for now.
    lab.add_body(COMET, 0, 3.0 * AU_M, f64::NAN).unwrap();
    let c = lab.body_count() - 1;
    assert_eq!(lab.body_field(c, 10), 3.0);
    assert_eq!(lab.body_field(c, 1), 5.2e3);
    assert!(lab.derived(c, 2) < 1e-9);
}

#[test]
fn earth_and_venus_in_the_horizons_preset() {
    let lab = Lab::from_preset(Preset::Horizons).unwrap();
    const SUN: usize = 0;
    const VENUS: usize = 2;
    const EARTH: usize = 3;
    const JUPITER: usize = 5;
    const MOON: usize = 9;
    const PLUTO: usize = 10;
    // Catalog kinds and ids.
    assert_eq!(
        (lab.body_field(SUN, 10), lab.body_field(SUN, 11)),
        (0.0, 4.0)
    );
    assert_eq!(
        (lab.body_field(EARTH, 10), lab.body_field(EARTH, 11)),
        (1.0, 2.0)
    );
    assert_eq!(
        (lab.body_field(MOON, 10), lab.body_field(MOON, 11)),
        (2.0, 8.0)
    );
    assert_eq!(
        (lab.body_field(PLUTO, 10), lab.body_field(PLUTO, 11)),
        (3.0, 9.0)
    );
    assert_eq!(lab.derived(SUN, 6), 3.828e26);
    assert_eq!(lab.derived(SUN, 7), 5772.0);
    for f in [0, 4, 5] {
        assert!(lab.derived(SUN, f).is_nan());
    }
    assert!(lab.derived(EARTH, 6).is_nan());

    assert_eq!(lab.derived(EARTH, 0), SUN as f64);
    let a = lab.derived(EARTH, 1);
    let e = lab.derived(EARTH, 2);
    let p = lab.derived(EARTH, 3);
    // Earth alone (no Moon) orbits the Sun with a ±12.4 m/s lunar reflex on
    // 29.8 km/s, so the osculating a moves by up to 2Δv/v ≈ 8.3e-4 and e by
    // about as much around the EMB values 1.000003 au and 0.0167.
    // Tolerances: a ±0.002 au, e ±0.003, P ±1 d (1.5 Δa/a × 365 d ≈ 0.5 d).
    eprintln!(
        "Earth: a = {} au, e = {e}, P = {} d, T_eq = {} K",
        a / AU_M,
        p / DAY_S,
        lab.derived(EARTH, 4)
    );
    assert!((a / AU_M - 1.0).abs() < 0.002, "a = {} au", a / AU_M);
    assert!((e - 0.0167).abs() < 0.003, "e = {e}");
    assert!((p / DAY_S - 365.25).abs() < 1.0, "P = {} d", p / DAY_S);

    // T_eq with the NSSDCA Bond albedo 0.294, f = 1/4, at the epoch distance.
    let d = distance(&lab, SUN, EARTH);
    let t = lab.derived(EARTH, 4);
    let from_l = (3.828e26 * (1.0 - 0.294) / (16.0 * PI * SIGMA * d * d)).powf(0.25);
    // The relation uses T☉√(R☉/d); the IAU nominal L☉, R☉ and T☉ are
    // consistent to ~1e-5 in L, so 1e-4 in T.
    assert!(rel(t, from_l) < 1e-4, "{t} vs {from_l}");
    assert!((t - 255.0).abs() < 3.0, "T_eq = {t} K");
    assert_eq!(lab.derived(EARTH, 5), 0.0, "Earth is in the habitable zone");
    assert_eq!(lab.derived(VENUS, 5), -1.0, "Venus is too hot");
    assert_eq!(lab.derived(JUPITER, 5), 1.0, "Jupiter is too cold");
    assert!(lab.derived(EARTH, 8).is_nan());
    assert!(lab.derived(11, 0).is_nan());
    // wasm-v1.5 Hill rule: the Moon (3.6e8 m from Earth) lies inside Earth's
    // Hill sphere, d (m⊕ / 3M☉)^(1/3) ≈ 1.5e9 m, so its host is Earth.
    assert_eq!(lab.derived(MOON, 0), EARTH as f64);
    let (a, e, p) = (
        lab.derived(MOON, 1),
        lab.derived(MOON, 2),
        lab.derived(MOON, 3),
    );
    eprintln!("Moon: a = {} km, e = {e}, P = {} d", a / 1e3, p / DAY_S);
    // Mean a is 384 400 km and mean e 0.0549 (NSSDCA Moon fact sheet). Solar
    // perturbation makes the osculating values swing: e by about ±0.02
    // (evection, amplitude ≈ 0.0116 rad in longitude ≈ 0.022 in e), a by up
    // to ~1% (variation term ≈ 0.008). Tolerances: a ±2%, e in 0.02–0.09,
    // P within 2% × 1.5 of the 27.32 d sidereal month.
    assert!(((a - 3.844e8) / 3.844e8).abs() < 0.02, "a = {a}");
    assert!((0.02..0.09).contains(&e), "e = {e}");
    assert!(
        ((p / DAY_S - 27.32) / 27.32).abs() < 0.03,
        "P = {} d",
        p / DAY_S
    );
    // Earth itself still orbits the Sun, and the Sun has no host.
    assert_eq!(lab.derived(EARTH, 0), SUN as f64);
}

#[test]
fn unknown_merger_luminosity_invalidates_temperature_and_habitable_status() {
    // CLAUDE-0069 M1: a distant Sun-like star would give a plausible but
    // incomplete answer if the 160 M☉ remnant were treated as dark.
    let mut lab = empty();
    lab.add_star(B_TYPE, 0.0, 0.0, 0.0, 0.0).unwrap();
    lab.add_star(B_TYPE, 1e11, 0.0, 0.0, 0.0).unwrap();
    let mass = lab::star_kind_limit(B_TYPE, 1);
    lab.set_mass(0, mass).unwrap();
    lab.set_mass(1, mass).unwrap();
    lab.add_star(SUN_LIKE, 3e13, 0.0, 0.0, 0.0).unwrap();
    lab.add_body(EARTH_T, 0, 3e12, f64::NAN).unwrap();
    assert!(lab.derived(3, 4).is_finite());

    for _ in 0..500 {
        lab.step(1).unwrap();
        if lab.merge_count() > 0 {
            break;
        }
    }
    assert_eq!(lab.body_count(), 3, "expected a collision within 500 h");
    assert_eq!(lab.body_field(0, 0), 2.0 * mass);
    assert!(lab.derived(0, 6).is_nan());
    assert!(lab.derived(1, 6).is_finite());
    for i in 0..lab.body_count() {
        let temperature = lab.derived(i, 4);
        let status = lab.derived(i, 5);
        assert!(
            temperature.is_nan() && status.is_nan(),
            "body {i}: T_eq = {temperature}, HZ = {status}"
        );
    }

    lab.remove_body(0).unwrap();
    assert!(lab.derived(1, 4).is_finite());
    assert_eq!(lab.derived(1, 5), 1.0);
}

#[test]
fn star_kinds_and_the_black_hole() {
    let mut lab = empty();
    lab.add_star(SUN_LIKE, 0.0, 0.0, 0.0, 0.0).unwrap();
    let zams = astro_models::Preset::SunLike.star().unwrap();
    assert_eq!(lab.body_field(0, 0), zams.mass_kg);
    assert_eq!(lab.body_field(0, 1), zams.radius_m.value);
    assert_eq!(lab.derived(0, 6), zams.luminosity_w.value);
    assert_eq!(lab.derived(0, 7), zams.effective_temperature_k.value);
    assert_eq!((lab.body_field(0, 10), lab.body_field(0, 11)), (0.0, 1.0));

    lab.add_star(BLACK_HOLE, 1.0e13, 0.0, 0.0, 0.0).unwrap();
    let m = 10.0 * astro_models::SOLAR_MASS_KG;
    assert_eq!(lab.body_field(1, 0), m);
    assert_eq!((lab.body_field(1, 10), lab.body_field(1, 11)), (4.0, 5.0));
    let rs = 2.0 * G * m / 299_792_458f64.powi(2);
    assert_eq!(lab.body_field(1, 1), rs);
    assert!((rs - 29.5e3).abs() < 0.1e3, "r_s = {rs} m");
    for f in [4, 5, 6, 7] {
        assert!(lab.derived(1, f).is_nan(), "field {f}");
    }
    // The black hole dominates: it has no host, and the star orbits it.
    assert!(lab.derived(1, 0).is_nan());
    assert_eq!(lab.derived(0, 0), 1.0);

    // A planet around the black hole: T_eq comes only from the star 1e13 m
    // away, and HZ status is relative to that star (too cold there).
    lab.add_body(EARTH_T, 1, AU_M, f64::NAN).unwrap();
    assert_eq!(lab.derived(2, 0), 1.0);
    assert!(rel(lab.derived(2, 1), AU_M) < 1e-12);
    // T★ comes from L and R★ (Stefan–Boltzmann), so the L form agrees to
    // rounding: 1e-12.
    let d = distance(&lab, 0, 2);
    let expected =
        (zams.luminosity_w.value * (1.0 - 0.294) / (16.0 * PI * SIGMA * d * d)).powf(0.25);
    assert!(rel(lab.derived(2, 4), expected) < 1e-12);
    assert_eq!(lab.derived(2, 5), 1.0);

    // A black hole alone with a planet: no luminous star, so NaN.
    let mut dark = empty();
    dark.add_star(BLACK_HOLE, 0.0, 0.0, 0.0, 0.0).unwrap();
    dark.add_body(EARTH_T, 0, AU_M, f64::NAN).unwrap();
    assert!(dark.derived(1, 4).is_nan() && dark.derived(1, 5).is_nan());
    // B-type T_eff is outside 2600–7200 K, so HZ status is NaN there.
    let mut hot = empty();
    hot.add_star(B_TYPE, 0.0, 0.0, 0.0, 0.0).unwrap();
    hot.add_body(EARTH_T, 0, 30.0 * AU_M, f64::NAN).unwrap();
    assert!(hot.derived(1, 5).is_nan());
    assert!(hot.derived(1, 4).is_finite());
}

#[test]
fn builder_edits_are_atomic() {
    let mut lab = binary();
    lab.add_body(EARTH_T, 0, 0.1 * AU_M, f64::NAN).unwrap();
    lab.step(5).unwrap();
    let r0 = lab.body_field(0, 1);
    assert_rejected(&mut lab, Status::Invalid, |l| {
        l.add_star(6, 0.0, 0.0, 0.0, 0.0)
    });
    assert_rejected(&mut lab, Status::Invalid, |l| {
        l.add_star(1, f64::NAN, 0.0, 0.0, 0.0)
    });
    assert_rejected(&mut lab, Status::Invalid, |l| {
        l.add_star(1, 0.0, 0.0, f64::INFINITY, 0.0)
    });
    assert_rejected(&mut lab, Status::Invalid, |l| l.add_companion(1, 9, AU_M));
    assert_rejected(&mut lab, Status::Invalid, |l| l.add_companion(1, 2, AU_M));
    assert_rejected(&mut lab, Status::Invalid, |l| l.add_companion(6, 0, AU_M));
    assert_rejected(&mut lab, Status::Invalid, |l| l.add_companion(1, 0, r0));
    assert_rejected(&mut lab, Status::Invalid, |l| {
        l.add_body(18, 0, AU_M, f64::NAN)
    });
    assert_rejected(&mut lab, Status::Invalid, |l| {
        l.add_body(EARTH_T, 9, AU_M, f64::NAN)
    });
    assert_rejected(&mut lab, Status::Invalid, |l| {
        l.add_body(EARTH_T, 0, r0, f64::NAN)
    });
    assert_rejected(&mut lab, Status::Invalid, |l| {
        l.add_body(EARTH_T, 0, f64::NAN, f64::NAN)
    });
    assert_rejected(&mut lab, Status::Invalid, |l| {
        l.add_body(EARTH_T, 0, AU_M, -1.0)
    });
    assert_rejected(&mut lab, Status::Invalid, |l| {
        l.set_state(9, [0.0; 3], [0.0; 3])
    });
    assert_rejected(&mut lab, Status::Invalid, |l| {
        l.set_state(0, [f64::NAN, 0.0, 0.0], [0.0; 3])
    });
    assert_rejected(&mut lab, Status::Invalid, |l| {
        l.add_planet(AU_M, earth_mass_kg())
    });
    // Overlapping a star is a contact at t = 0: core's CloseEncounter.
    let star = position(&lab, 1);
    assert_rejected(&mut lab, Status::Encounter, |l| {
        l.add_star(1, star[0], star[1], 0.0, 0.0)
    });
    assert_rejected(&mut lab, Status::Encounter, |l| {
        l.set_state(2, star, [0.0; 3])
    });

    // set_state edits only builder bodies, and never under the epoch preset.
    let mut inner = Lab::new().unwrap();
    assert_rejected(&mut inner, Status::Invalid, |l| {
        l.set_state(3, [AU_M, 0.0, 0.0], [0.0; 3])
    });
    let mut epoch = Lab::from_preset(Preset::Horizons).unwrap();
    epoch.add_body(MOON_T, 3, 1.0e9, f64::NAN).unwrap();
    let added = epoch.body_count() - 1;
    assert_eq!(epoch.name(added), Some("Moon 1"));
    assert_eq!(epoch.body_field(added, 10), 2.0, "Moon template is a moon");
    // Field 8: starting distance from the Sun, Earth's star.
    assert!(rel(epoch.body_field(added, 8), distance(&epoch, 0, added)) < 1e-12);
    assert_rejected(&mut epoch, Status::Invalid, |l| {
        l.set_state(added, [AU_M, 0.0, 0.0], [0.0; 3])
    });

    // In the empty preset set_state writes the barycentric state it reads back.
    let mut lab = binary();
    lab.set_state(1, [2.0 * AU_M, 0.0, 0.0], [0.0, 20_000.0, 0.0])
        .unwrap();
    let (m0, m1) = (lab.body_field(0, 0), lab.body_field(1, 0));
    let (x0, x1) = (lab.body_field(0, 2), lab.body_field(1, 2));
    assert!((m0 * x0 + m1 * x1).abs() / (m0 + m1) < 1e-4, "barycentric");
    // Writing back what was read is a no-op up to the re-shift's rounding
    // (a few ulp of 1.5e11 m and 3e4 m/s).
    let before: Vec<[f64; 6]> = (0..2)
        .map(|i| {
            let (x, v) = (position(&lab, i), velocity(&lab, i));
            [x[0], x[1], x[2], v[0], v[1], v[2]]
        })
        .collect();
    lab.set_state(1, position(&lab, 1), velocity(&lab, 1))
        .unwrap();
    for (i, b) in before.iter().enumerate() {
        let (x, v) = (position(&lab, i), velocity(&lab, i));
        for k in 0..3 {
            assert!((x[k] - b[k]).abs() <= 1e-4, "x {i} {k}");
            assert!((v[k] - b[3 + k]).abs() <= 1e-10, "v {i} {k}");
        }
    }
}

#[test]
fn sixteen_body_cap() {
    let mut lab = empty();
    lab.add_star(PRESENT_SUN, 0.0, 0.0, 0.0, 0.0).unwrap();
    for k in 0..15 {
        let orbit = (0.4 + 0.35 * f64::from(k)) * AU_M;
        lab.add_body(EARTH_T, 0, orbit, f64::NAN).unwrap();
    }
    assert_eq!(lab.body_count(), lab::MAX_BODIES);
    assert_eq!(lab.name(15), Some("Earth 15"));
    lab.step(24).unwrap();
    assert_rejected(&mut lab, Status::Invalid, |l| {
        l.add_body(EARTH_T, 0, 9.0 * AU_M, f64::NAN)
    });
    assert_rejected(&mut lab, Status::Invalid, |l| {
        l.add_star(1, 1.0e14, 0.0, 0.0, 0.0)
    });
    assert_rejected(&mut lab, Status::Invalid, |l| {
        l.add_companion(1, 0, 20.0 * AU_M)
    });
    // The catalog presets hit the same cap through add_body.
    let mut epoch = Lab::from_preset(Preset::Horizons).unwrap();
    for k in 0..5 {
        epoch
            .add_body(COMET, 0, (3.0 + f64::from(k)) * AU_M, f64::NAN)
            .unwrap();
    }
    assert_eq!(epoch.body_count(), 16);
    assert_rejected(&mut epoch, Status::Invalid, |l| {
        l.add_planet(AU_M, earth_mass_kg())
    });
}

#[test]
fn abi_builder_round_trip() {
    // Pure exports work before any lab exists; lab exports are NOT_READY.
    assert_eq!(lab_runnable(), 0);
    assert_eq!(lab_add_star(1, 0.0, 0.0, 0.0, 0.0), 4);
    assert!(lab_derived(0, 0).is_nan());
    assert_eq!(lab_template_limit(COMET, 0), 1.6e14);
    assert_eq!(lab_preset_count(), 3);
    assert_eq!(lab_preset_name_len(2), "Empty space".len() as u32);

    assert_eq!(lab_load_preset(2), 0);
    assert_eq!((lab_body_count(), lab_runnable()), (0, 0));
    assert_eq!(lab_step(1), 4);
    assert!(lab_energy_drift().is_nan());
    assert_eq!(lab_add_star(1, 0.0, 0.0, 0.0, 0.0), 0);
    assert_eq!(lab_runnable(), 0);
    assert_eq!(lab_name_len(0), "Star 1".len() as u32);
    assert_eq!(lab_add_companion(1, 0, AU_M), 0);
    assert_eq!(lab_runnable(), 1);
    assert_eq!(lab_add_body(EARTH_T, 0, 0.2 * AU_M, f64::NAN), 0);
    assert_eq!(lab_add_body(EARTH_T, 0, 0.2 * AU_M, 1e30), 1);
    assert_eq!(lab_body(2, 10), 1.0);
    assert_eq!(lab_derived(2, 0), 0.0);
    assert_eq!(lab_set_state(2, 0.3 * AU_M, 0.0, 0.0, 0.0, 0.0, 0.0), 0);
    assert_eq!(lab_step(24), 0);
    assert_eq!(lab_steps_taken(), 24);
    assert_eq!(lab_reset(), 0);
    assert_eq!((lab_body_count(), lab_runnable()), (0, 0));
    assert_eq!(lab_load_preset(0), 0);
    assert_eq!(lab_runnable(), 1);
    assert_eq!(lab_set_state(1, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0), 1);
}

/// TASK-0107 (TASK-0103 open issue 1): under preset 0 the stored circular
/// orbits are heliocentric, but callers read and write the barycentric
/// snapshot frame. A placed state must land where it was placed relative to
/// the other bodies, as it already does in Empty space.
#[test]
fn preset0_placement_lands_on_target() {
    const JUPITER_T: u32 = 4;
    let mut lab = Lab::new().unwrap();
    assert_eq!(lab.preset(), Preset::Inner);
    lab.add_body(JUPITER_T, 0, 5.2 * AU_M, f64::NAN).unwrap();
    let i = lab.body_count() - 1;
    assert_eq!(lab.name(i), Some("Jupiter 1"));
    let n = lab.body_count();
    let before: Vec<([f64; 3], [f64; 3])> = (0..n)
        .map(|j| (position(&lab, j), velocity(&lab, j)))
        .collect();
    let (sun_x, sun_v) = before[0];
    let at = [sun_x[0] - 5.0 * AU_M, sun_x[1] + 2.0 * AU_M, 0.0];
    let v = [sun_v[0] + 1.0e4, sun_v[1] - 3.0e3, 0.0];
    lab.set_state(i, at, v).unwrap();
    // Relative to every other body, as placed. Positions are ~1e12 m, so a
    // few ulp of the two barycentre shifts is well under 1e-3 m; velocities
    // under 1e-9 m/s.
    for j in (0..n).filter(|&j| j != i) {
        let (x, w) = (position(&lab, j), velocity(&lab, j));
        let (x0, w0) = before[j];
        let (p, u) = (position(&lab, i), velocity(&lab, i));
        for k in 0..3 {
            let dx = (p[k] - x[k]) - (at[k] - x0[k]);
            let dv = (u[k] - w[k]) - (v[k] - w0[k]);
            assert!(dx.abs() < 1e-3, "body {j} axis {k}: off by {dx} m");
            assert!(dv.abs() < 1e-9, "body {j} axis {k}: off by {dv} m/s");
            // The other bodies keep their geometry among themselves.
            let s = position(&lab, 0);
            let dd = (x[k] - s[k]) - (x0[k] - sun_x[k]);
            assert!(dd.abs() < 1e-3, "body {j} axis {k} moved by {dd} m");
        }
    }
    // Writing back what was read is a no-op up to rounding.
    let (p, u) = (position(&lab, i), velocity(&lab, i));
    let sun = position(&lab, 0);
    lab.set_state(i, p, u).unwrap();
    for k in 0..3 {
        let rel_before = p[k] - sun[k];
        let rel_after = position(&lab, i)[k] - position(&lab, 0)[k];
        assert!((rel_after - rel_before).abs() < 1e-3, "axis {k}");
    }

    // A star placed in view under preset 0 lands on target too.
    let mut lab = Lab::new().unwrap();
    lab.add_body(JUPITER_T, 0, 5.2 * AU_M, f64::NAN).unwrap();
    let n = lab.body_count();
    let (sun_x, sun_v) = (position(&lab, 0), velocity(&lab, 0));
    let (x, y) = (sun_x[0] + 60.0 * AU_M, sun_x[1] - 10.0 * AU_M);
    let (vx, vy) = (sun_v[0] - 2.0e3, sun_v[1] + 1.0e3);
    lab.add_star(SUN_LIKE, x, y, vx, vy).unwrap();
    let (p, u) = (position(&lab, n), velocity(&lab, n));
    let (s, w) = (position(&lab, 0), velocity(&lab, 0));
    let want = [x - sun_x[0], y - sun_x[1], -sun_x[2]];
    let want_v = [vx - sun_v[0], vy - sun_v[1], -sun_v[2]];
    for k in 0..3 {
        assert!(((p[k] - s[k]) - want[k]).abs() < 1e-3, "star axis {k}");
        assert!(((u[k] - w[k]) - want_v[k]).abs() < 1e-9, "star v axis {k}");
    }
}
