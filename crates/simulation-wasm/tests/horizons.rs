//! Preset 1 and wasm-v1.2. Regression budgets and data in docs/DATA_SOURCES.md.
use simulation_core::{Body, System, G};
use simulation_wasm::lab::{earth_mass_kg, AU_M, GOLDEN_ANGLE_RAD, STEP_S};
use simulation_wasm::*;

#[path = "fixtures/day30.rs"]
mod day30;

const EARTH: usize = 3;
const MOON: usize = 9;

fn horizons() -> Lab {
    Lab::from_preset(Preset::Horizons).unwrap()
}

fn diff(a: [f64; 3], b: [f64; 3]) -> [f64; 3] {
    std::array::from_fn(|i| a[i] - b[i])
}

fn norm(x: [f64; 3]) -> f64 {
    x.iter().map(|v| v * v).sum::<f64>().sqrt()
}

fn heliocentric(bodies: &[Body], i: usize) -> ([f64; 3], [f64; 3]) {
    (
        diff(bodies[i].position_m, bodies[0].position_m),
        diff(bodies[i].velocity_m_s, bodies[0].velocity_m_s),
    )
}

fn assert_centered(lab: &Lab) {
    let bodies = lab.bodies();
    let fields: [fn(&Body) -> [f64; 3]; 2] = [|b| b.position_m, |b| b.velocity_m_s];
    for values in fields {
        let sum = std::array::from_fn(|i| bodies.iter().map(|b| b.mass_kg * values(b)[i]).sum());
        let scale = bodies
            .iter()
            .map(|b| b.mass_kg * norm(values(b)))
            .sum::<f64>();
        // Up to 12 rounded products and a common shift, as in tests/lab.rs.
        println!("scaled residual {:.6e}", norm(sum) / scale);
        assert!(norm(sum) / scale < 1e-13);
    }
}

#[test]
fn catalog_edits_preserve_epoch_states_in_the_solar_frame() {
    let initial = horizons();
    assert_centered(&initial);
    let names: Vec<_> = (0..initial.body_count())
        .map(|i| initial.name(i).unwrap())
        .collect();
    assert_eq!(
        names,
        [
            "Sun", "Mercury", "Venus", "Earth", "Mars", "Jupiter", "Saturn", "Uranus", "Neptune",
            "Moon", "Pluto"
        ]
    );
    let mut edited = initial.clone();
    edited.step(48).unwrap();
    edited.set_mass(0, 2.0 * initial.body_field(0, 9)).unwrap();
    assert_eq!(edited.elapsed_s(), 0.0);
    assert_eq!(edited.body_field(0, 0), 2.0 * edited.body_field(0, 9));
    assert_centered(&edited);
    for i in 0..initial.body_count() {
        let (x, v) = heliocentric(initial.bodies(), i);
        let (new_x, new_v) = heliocentric(edited.bodies(), i);
        // Allow a few ulps for subtracting the shifted Sun.
        assert!(norm(diff(x, new_x)) <= 8.0 * f64::EPSILON * norm(x));
        assert!(norm(diff(v, new_v)) <= 8.0 * f64::EPSILON * norm(v));
        assert!((edited.body_field(i, 8) - norm(x)).abs() <= 8.0 * f64::EPSILON * norm(x));
        assert_eq!(edited.body_field(i, 9), initial.body_field(i, 0));
    }
}

#[test]
fn nova_uses_current_count_and_a_circular_heliocentric_orbit() {
    let mut lab = horizons();
    lab.remove_body(1).unwrap();
    let i = lab.body_count();
    lab.add_planet(AU_M, earth_mass_kg()).unwrap();
    let (x, v) = heliocentric(lab.bodies(), i);
    let (sin, cos) = ((i + 1) as f64 * GOLDEN_ANGLE_RAD).sin_cos();
    let speed = (G * (lab.body_field(0, 0) + earth_mass_kg()) / AU_M).sqrt();
    assert!(norm(diff(x, [AU_M * cos, AU_M * sin, 0.0])) < 8.0 * f64::EPSILON * AU_M);
    assert!(norm(diff(v, [-speed * sin, speed * cos, 0.0])) < 8.0 * f64::EPSILON * speed);
    assert_eq!(lab.body_field(i, 8), AU_M);
    assert!(lab.body_field(i, 9).is_nan());
    assert_centered(&lab);
}

#[test]
fn preset_switch_is_atomic_and_reset_restores_current_defaults() {
    // wasm-v1.3 adds preset 2, "Empty space" (TASK-0021).
    assert_eq!(lab_preset_count(), 3);
    assert_eq!((lab_preset_name_ptr(3), lab_preset_name_len(3)), (0, 0));
    assert_eq!(
        lab_preset_name_len(1) as usize,
        "Solar System (JPL Horizons)".len()
    );
    assert!(lab_epoch_jd_tdb().is_nan());
    assert_eq!(lab_load_preset(1), 0);
    assert_eq!(lab_body_count(), 11);
    let mass = lab_body(3, 0);
    assert_eq!(lab_set_mass(3, 2.0 * mass), 0);
    assert_eq!(lab_step(24), 0);
    let snapshot = || {
        (0..lab_body_count())
            .flat_map(|i| (0..10).map(move |f| lab_body(i, f).to_bits()))
            .collect::<Vec<_>>()
    };
    let before = snapshot();
    assert_eq!(lab_load_preset(u32::MAX), Status::Invalid as i32);
    assert_eq!(snapshot(), before);
    assert_eq!(lab_steps_taken(), 24);
    assert_eq!(lab_elapsed_s(), 86400.0);
    assert_eq!(lab_epoch_jd_tdb(), 2461041.5);
    assert_eq!(lab_reset(), 0);
    assert_eq!(lab_epoch_jd_tdb(), 2461041.5);
    assert_eq!(lab_body(3, 0), mass);
    assert_eq!(lab_elapsed_s(), 0.0);
    assert_eq!(lab_load_preset(0), 0);
    assert_eq!(lab_body_count(), 5);
    assert!(lab_epoch_jd_tdb().is_nan());
}

#[test]
fn earth_and_moon_stay_in_range_every_hour_for_a_julian_year() {
    let mut lab = horizons();
    let mu = G * (lab.body_field(EARTH, 0) + lab.body_field(MOON, 0));
    let phase = |r: f64| STEP_S * (mu / r.powi(3)).sqrt();
    let mut earth = (f64::INFINITY, 0.0_f64);
    let mut moon = (f64::INFINITY, 0.0_f64);
    for hour in 0..=8766 {
        if hour > 0 {
            lab.step(1).unwrap();
        }
        let b = lab.bodies();
        let au = norm(heliocentric(b, EARTH).0) / AU_M;
        let r = norm(diff(b[MOON].position_m, b[EARTH].position_m));
        if hour == 0 {
            println!("initial r {r} m, phase {}", phase(r));
        }
        assert!((0.98..=1.02).contains(&au), "hour {hour}, Earth {au} au");
        assert!((3.4e8..=4.2e8).contains(&r), "hour {hour}, Moon {r} m");
        earth = (earth.0.min(au), earth.1.max(au));
        moon = (moon.0.min(r), moon.1.max(r));
    }
    println!(
        "Earth {earth:?} au, Moon {moon:?} m, peak phase {}",
        phase(moon.0)
    );
    assert!(phase(moon.0) < 0.1);
}

#[test]
fn thirty_days_against_independent_horizons_vectors() {
    let mut lab = horizons();
    assert_eq!(lab.preset().epoch_jd_tdb() + 30.0, day30::JD_TDB);
    let mut refined = System::new(lab.bodies().to_vec(), STEP_S / 2.0).unwrap();
    lab.step(720).unwrap();
    for _ in 0..1440 {
        refined.step().unwrap();
    }
    // Fixed-epoch regression budgets in km and m/s, including unresolved moons.
    let limits = [
        (200.0, 0.2),     // Mercury
        (40.0, 0.01),     // Venus
        (16.0, 0.006),    // Earth
        (4.0, 0.00015),   // Mars
        (9000.0, 2.5),    // Jupiter
        (8000.0, 2.0),    // Saturn
        (1500.0, 0.4),    // Uranus
        (5000.0, 1.3),    // Neptune
        (170.0, 0.55),    // Moon
        (140000.0, 85.0), // Pluto
    ];
    let (sun_x, sun_v) = day30::VECTORS[0];
    assert_eq!(limits.len() + 1, lab.body_count());
    for (i, (max_km, max_m_s)) in (1..lab.body_count()).zip(limits) {
        let (x, v) = day30::VECTORS[i];
        let expected_x = diff(x, sun_x).map(|km| km * 1000.0);
        let expected_v = diff(v, sun_v).map(|km_s| km_s * 1000.0);
        let (p, u) = heliocentric(lab.bodies(), i);
        let km = norm(diff(p, expected_x)) / 1000.0;
        let m_s = norm(diff(u, expected_v));
        let half_km = norm(diff(heliocentric(refined.bodies(), i).0, expected_x)) / 1000.0;
        let name = lab.name(i).unwrap();
        println!("{name}: {km:.8} km, {m_s:.6e} m/s, half step {half_km:.8} km");
        assert!(half_km < max_km, "{name} at half step: {half_km} km");
        assert!(km < max_km && m_s < max_m_s, "{name}: {km} km, {m_s} m/s");
    }
}
