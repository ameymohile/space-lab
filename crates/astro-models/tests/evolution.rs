//! TASK-0029. Reference values and tolerance budgets are in
//! docs/models/ASTRO_MODELS.md.
use astro_models::Classification::{Approximation, EmpiricalFit, EstablishedTheory};
use astro_models::*;

const MYR_S: f64 = 3.15576e13;

fn close(actual: f64, reference: f64, relative: f64) {
    assert!(
        (actual / reference - 1.0).abs() <= relative,
        "got {actual}, expected {reference} within {relative} relative"
    );
}

fn star(mass: f64, z: f64, age_myr: f64) -> MainSequenceStar {
    main_sequence_star(mass * SOLAR_MASS_KG, z, age_myr * MYR_S).unwrap()
}

#[test]
fn sun_at_solar_age_is_within_the_hurley_fit_accuracy() {
    // 1 M☉, Z = 0.02 (the solar metallicity of the fitted grid), 4.57 Gyr.
    // Hurley et al. (2000) state that their formulae are accurate to within
    // 5% of the detailed models (abstract; section 4 targets RMS and maximum
    // errors under 5%), so today's Sun must come out within 5% in L and R.
    // Actual: L = 0.9560 L☉ (−4.40%), R = 0.9847 R☉ (−1.53%).
    let sun = star(1.0, 0.02, 4570.0);
    let l = sun.luminosity_w.value / SOLAR_LUMINOSITY_W;
    let r = sun.radius_m.value / SOLAR_RADIUS_M;
    close(l, 1.0, 0.05);
    close(r, 1.0, 0.05);
    // It has brightened and grown since the ZAMS (0.698 L☉, 0.888 R☉).
    let zams = zero_age_star(SOLAR_MASS_KG, 0.02).unwrap();
    assert!(sun.luminosity_w.value > zams.luminosity_w.value);
    assert!(sun.radius_m.value > zams.radius_m.value);
    close(sun.fractional_age.value, 4570.0 / 11003.13024584, 1e-10);
    assert_eq!(sun.luminosity_w.classification(), EmpiricalFit);
    assert_eq!(sun.radius_m.classification(), EmpiricalFit);
    assert_eq!(
        sun.effective_temperature_k.classification(),
        EstablishedTheory
    );
    assert_eq!(sun.main_sequence_lifetime_s.classification(), Approximation);
    assert_eq!(sun.fractional_age.classification(), Approximation);
}

#[test]
fn tracks_match_an_independent_port_of_the_sse_code() {
    // Python port of SSE zcnsts.f / zfuncs.f / hrdiag.f (MS branch) with the
    // coefficients parsed from zdata.h, run with x of eq. 6 as in the Rust
    // lifetime. Different code path, same data: 1e-10 allows only rounding
    // (τ^40 amplifies the last bits near τ = 1).
    for (mass, z, fraction, luminosity, radius) in [
        (0.1, 0.0001, 0.3, 0.001440323852164, 0.1425664808055),
        (0.5, 0.001, 0.5, 0.103157043898, 0.4968534983872),
        (1.25, 0.02, 0.995, 4.916833608057, 2.084577114831),
        (2.0, 0.0001, 0.8, 57.24243316879, 1.39321902231),
        (8.0, 0.02, 0.5, 3771.352988328, 4.588844137817),
        (30.0, 0.03, 0.9, 255378.7931739, 22.87757094793),
        (100.0, 0.02, 1.0, 3092819.700662, 135.3059835628),
    ] {
        let t_ms = star(mass, z, 0.0).main_sequence_lifetime_s.value;
        let s = main_sequence_star(mass * SOLAR_MASS_KG, z, fraction * t_ms).unwrap();
        close(s.luminosity_w.value / SOLAR_LUMINOSITY_W, luminosity, 1e-10);
        close(s.radius_m.value / SOLAR_RADIUS_M, radius, 1e-10);
    }
}

#[test]
fn zero_age_matches_the_existing_zams() {
    for z in [0.0001, 0.001, 0.02, 0.03] {
        for mass in [0.13, 0.2, 0.5, 1.0, 1.4, 3.0, 8.0, 20.0, 60.0, 100.0] {
            let zams = zero_age_star(mass * SOLAR_MASS_KG, z).unwrap();
            let s = star(mass, z, 0.0);
            assert_eq!(s.luminosity_w.value, zams.luminosity_w.value);
            assert_eq!(s.radius_m.value, zams.radius_m.value);
            assert_eq!(s.main_sequence_lifetime_s, zams.main_sequence_lifetime_s);
        }
    }
    // Below about 0.12 M☉ the degenerate radius floor (eq. 24) exceeds the
    // Tout radius, so R(0) is that floor rather than R_ZAMS.
    let zams = zero_age_star(0.1 * SOLAR_MASS_KG, 0.02).unwrap();
    let s = star(0.1, 0.02, 0.0);
    assert_eq!(s.luminosity_w.value, zams.luminosity_w.value);
    let floor = 0.0258 * (1.0 + 0.76 - 0.06f64).powf(5.0 / 3.0) * 0.1f64.powf(-1.0 / 3.0);
    close(s.radius_m.value / SOLAR_RADIUS_M, floor, 1e-12);
    assert!(s.radius_m.value > zams.radius_m.value);
}

#[test]
fn luminosity_rises_monotonically_without_a_hook() {
    // Below M_hook (≈1.02 M☉ at Z = 0.02) there is no hook term. Above it the
    // fitted tracks dip briefly near t_hook, as the detailed models do.
    for z in [0.0001, 0.001, 0.02, 0.03] {
        for mass in [0.5, 0.7, 0.9] {
            let t_ms = star(mass, z, 0.0).main_sequence_lifetime_s.value;
            let mut previous = 0.0;
            for i in 0..=1000 {
                let l = main_sequence_star(mass * SOLAR_MASS_KG, z, t_ms * i as f64 / 1000.0)
                    .unwrap()
                    .luminosity_w
                    .value;
                assert!(l > previous, "L fell at M = {mass}, Z = {z}, τ = {i}/1000");
                previous = l;
            }
        }
    }
}

#[test]
fn refuse_ages_past_the_main_sequence() {
    let t_ms = star(1.0, 0.02, 0.0).main_sequence_lifetime_s.value;
    // t = t_MS exactly is the terminal main sequence and is accepted.
    let tms = main_sequence_star(SOLAR_MASS_KG, 0.02, t_ms).unwrap();
    assert_eq!(tms.fractional_age.value, 1.0);
    for age in [t_ms * (1.0 + 1e-12), 2.0 * t_ms, 1e30] {
        assert_eq!(
            main_sequence_star(SOLAR_MASS_KG, 0.02, age),
            Err(EvolutionError::LeftMainSequence {
                main_sequence_lifetime_s: t_ms
            })
        );
    }
    for (mass, z, age) in [
        (1.0, 0.02, -1.0),
        (1.0, 0.02, f64::NAN),
        (1.0, 0.02, f64::INFINITY),
        (0.09, 0.02, 0.0),
        (101.0, 0.02, 0.0),
        (1.0, 0.04, 0.0),
        (f64::NAN, 0.02, 0.0),
    ] {
        assert_eq!(
            main_sequence_star(mass * SOLAR_MASS_KG, z, age),
            Err(EvolutionError::InvalidInput)
        );
    }
}

#[test]
fn classification_follows_the_fitted_mass_range() {
    for (mass, class) in [
        (0.3, Approximation),
        (0.51, EmpiricalFit),
        (49.9, EmpiricalFit),
        (60.0, Approximation),
    ] {
        let s = star(mass, 0.02, 0.0);
        assert_eq!(s.luminosity_w.classification(), class);
        assert_eq!(s.radius_m.classification(), class);
    }
}

#[test]
fn end_states_are_literature_ranges() {
    for (mass, remnant) in [
        (0.1, Remnant::WhiteDwarf),
        (1.0, Remnant::WhiteDwarf),
        (6.99, Remnant::WhiteDwarf),
        (7.0, Remnant::WhiteDwarfOrNeutronStar),
        (10.0, Remnant::WhiteDwarfOrNeutronStar),
        (10.01, Remnant::NeutronStar),
        (14.99, Remnant::NeutronStar),
        (15.0, Remnant::NeutronStarOrBlackHole),
        (40.0, Remnant::NeutronStarOrBlackHole),
        (100.0, Remnant::NeutronStarOrBlackHole),
    ] {
        let state = end_state(mass * SOLAR_MASS_KG).unwrap();
        assert_eq!(state.classification(), Approximation);
        assert_eq!(state.value.remnant, remnant, "at {mass} M☉");
        let wd = state.value.white_dwarf_to_neutron_star;
        let bh = state.value.neutron_star_to_black_hole;
        close(wd.low_kg / SOLAR_MASS_KG, 7.0, 1e-15);
        close(wd.high_kg / SOLAR_MASS_KG, 10.0, 1e-15);
        close(bh.low_kg / SOLAR_MASS_KG, 15.0, 1e-15);
        close(bh.high_kg / SOLAR_MASS_KG, 25.0, 1e-15);
    }
    for bad in [0.0, 0.09, 101.0, f64::NAN, -1.0] {
        assert_eq!(end_state(bad * SOLAR_MASS_KG), Err(Error::InvalidInput));
    }
}

#[test]
fn roche_limits_of_the_moon_around_earth() {
    // NSSDCA fact sheets: Earth volumetric mean radius 6371.0 km, density
    // 5513 kg/m³; Moon density 3344 kg/m³. Hand evaluation of the formulae:
    // fluid 18 364 km, rigid 9 483 km. The fluid value is the textbook
    // "≈ 18 000 km" (3% allows for the rounding of that figure).
    let fluid = roche_limit_fluid_m(6_371_000.0, 5513.0, 3344.0).unwrap();
    let rigid = roche_limit_rigid_m(6_371_000.0, 5513.0, 3344.0).unwrap();
    close(fluid.value, 18_364_171.474911034, 1e-12);
    close(rigid.value, 9_482_543.526688276, 1e-12);
    close(fluid.value, 18.0e6, 0.03);
    close(fluid.value / rigid.value, 2.44 / 2f64.cbrt(), 1e-14);
    assert_eq!(fluid.classification(), Approximation);
    assert_eq!(rigid.classification(), Approximation);
    // Both lie well inside the Moon's orbit (384 400 km).
    assert!(fluid.value < 384_400e3);
}

#[test]
fn tidal_acceleration_from_moon_and_sun_on_earth() {
    let g = 6.67430e-11;
    let earth_radius = 6.371e6;
    let moon = tidal_acceleration_m_s2(0.07346e24, earth_radius, 384_400e3).unwrap();
    let sun = tidal_acceleration_m_s2(SOLAR_MASS_KG, earth_radius, 149.598e9).unwrap();
    close(
        moon.value,
        2.0 * g * 0.07346e24 * earth_radius / 384_400e3f64.powi(3),
        1e-14,
    );
    close(moon.value, 1.0998769772e-6, 1e-9);
    // The solar tide is a little under half the lunar one (0.459 here).
    close(sun.value / moon.value, 0.4592273669, 1e-9);
    assert_eq!(moon.classification(), Approximation);
}

#[test]
fn hill_radius_of_earth() {
    // Wikipedia "Hill sphere": 5.97e24 kg, 1.99e30 kg, 149.6e6 km give
    // "about 1.5 million km (0.01 AU)". m/3M = 1e-6 exactly here.
    let hill = hill_radius_m(1.99e30, 5.97e24, 149.6e9).unwrap();
    close(hill.value, 1.496e9, 1e-12);
    assert_eq!(hill.classification(), Approximation);
}

#[test]
fn tides_reject_nonphysical_input() {
    for bad in [0.0, -1.0, f64::NAN, f64::INFINITY] {
        assert!(tidal_acceleration_m_s2(bad, 1.0, 10.0).is_err());
        assert!(tidal_acceleration_m_s2(1.0, bad, 10.0).is_err());
        assert!(tidal_acceleration_m_s2(1.0, 1.0, bad).is_err());
        assert!(roche_limit_fluid_m(bad, 1.0, 1.0).is_err());
        assert!(roche_limit_rigid_m(1.0, bad, 1.0).is_err());
        assert!(roche_limit_fluid_m(1.0, 1.0, bad).is_err());
        assert!(hill_radius_m(bad, 1.0, 1.0).is_err());
        assert!(hill_radius_m(10.0, bad, 1.0).is_err());
        assert!(hill_radius_m(10.0, 1.0, bad).is_err());
    }
    // Inside the body, or a "satellite" at least as massive as its host.
    assert!(tidal_acceleration_m_s2(1.0, 10.0, 10.0).is_err());
    assert!(hill_radius_m(1.0, 1.0, 1.0).is_err());
}
