//! Reference values and tolerance budgets are in docs/models/ASTRO_MODELS.md.
use astro_models::Classification::{Approximation, EmpiricalFit, EstablishedTheory};
use astro_models::*;

fn close(actual: f64, reference: f64, relative: f64) {
    assert!(
        (actual / reference - 1.0).abs() <= relative,
        "got {actual}, expected {reference} within {relative} relative"
    );
}

#[test]
fn zero_age_sun_matches_standard_solar_model_at_zams() {
    let sun = zero_age_star(SOLAR_MASS_KG, 0.02).unwrap();
    let l = sun.luminosity_w.value / SOLAR_LUMINOSITY_W;
    let r = sun.radius_m.value / SOLAR_RADIUS_M;
    // The fit describes the zero-age Sun, not today's Sun, so it must not
    // reproduce today's L and R. Bahcall, Pinsonneault & Basu (2001, ApJ 555,
    // 990), Tables 1–2, age 0: L = 0.677 L☉, R = 0.869 R☉.
    // Luminosity budget 5.5% = Tout's documented fit error at Z = 0.02 (3%)
    // + the ZAMS spread between BP2000 solar models (2.5%, their section 3.1).
    // Radius budget 2.7% = Tout's fit error at Z = 0.02 (1.2%) + the BP2000
    // radius change over the first 0.2 Gyr (0.869 to 0.882, 1.5%), because the
    // ZAMS point is defined differently in the two model grids.
    // Actual differences are +3.06% in L and +2.21% in R.
    close(l, 0.677, 0.055);
    close(r, 0.869, 0.027);
    assert!(
        l < 0.8 && r < 0.95,
        "ZAMS Sun must be fainter and smaller than today"
    );
    assert_eq!(sun.luminosity_w.classification(), EmpiricalFit);
    assert_eq!(sun.radius_m.classification(), EmpiricalFit);
    assert_eq!(
        sun.effective_temperature_k.classification(),
        EstablishedTheory
    );
    assert_eq!(sun.spectral_class.value, SpectralClass::G);
    assert_eq!(sun.spectral_class.classification(), Approximation);
    assert_eq!(sun.main_sequence_lifetime_s.classification(), Approximation);
}

#[test]
fn stellar_fits_use_metallicity_and_cover_both_mass_limits() {
    // Independent Python evaluation of the Tout (1996) and Hurley (2000) formulae
    // with the coefficients read from SSE zdata.h, in solar units and Myr.
    // Same coefficients, different code path: 1e-11 allows only rounding.
    for (mass, z, luminosity, radius, lifetime) in [
        (
            0.1,
            0.0001,
            0.001509630694049,
            0.1086325288301,
            2176433.599133,
        ),
        (1.0, 0.0001, 1.586288750439, 0.8399605302645, 5918.977976402),
        (1.0, 0.02, 0.6977165691452, 0.8882494502975, 11003.13024584),
        (1.0, 0.03, 0.6301100924933, 0.8826474853763, 12346.32742217),
        (8.0, 0.02, 2682.730144892, 3.456738439715, 37.14986566641),
        (100.0, 0.03, 1300406.913935, 18.80451371453, 3.292018451705),
    ] {
        let star = zero_age_star(mass * SOLAR_MASS_KG, z).unwrap();
        close(
            star.luminosity_w.value / SOLAR_LUMINOSITY_W,
            luminosity,
            1e-11,
        );
        close(star.radius_m.value / SOLAR_RADIUS_M, radius, 1e-11);
        close(
            star.main_sequence_lifetime_s.value / 3.15576e13,
            lifetime,
            1e-11,
        );
    }
}

#[test]
fn presets_follow_the_same_relations() {
    for (preset, mass, class) in [
        (Preset::RedDwarf, 0.2, SpectralClass::M),
        (Preset::SunLike, 1.0, SpectralClass::G),
        (Preset::FType, 1.4, SpectralClass::F),
        (Preset::BlueB, 8.0, SpectralClass::B),
    ] {
        let star = preset.star().unwrap();
        assert_eq!(star, zero_age_star(mass * SOLAR_MASS_KG, 0.02).unwrap());
        assert_eq!(star.spectral_class.value, class);
    }
}

#[test]
fn spectral_boundaries_belong_to_the_hotter_bin() {
    for (temperature, class) in [
        (2400.0, SpectralClass::M),
        (3700.0, SpectralClass::K),
        (5200.0, SpectralClass::G),
        (6000.0, SpectralClass::F),
        (7500.0, SpectralClass::A),
        (10000.0, SpectralClass::B),
        (30000.0, SpectralClass::O),
    ] {
        assert_eq!(spectral_class(temperature).unwrap().value, class);
    }
}

#[test]
fn nominal_sun_and_earth_energy_balance() {
    let t = effective_temperature_k(SOLAR_LUMINOSITY_W, SOLAR_RADIUS_M)
        .unwrap()
        .value;
    assert!((t - 5772.0).abs() < 0.5);
    let flux = insolation(SOLAR_LUMINOSITY_W, AU_M).unwrap();
    assert_eq!(flux.value, 1.0);
    assert_eq!(flux.classification(), EstablishedTheory);
    assert_eq!(
        insolation(SOLAR_LUMINOSITY_W, 2.0 * AU_M).unwrap().value,
        0.25
    );

    let earth = equilibrium_temperature_k(t, SOLAR_RADIUS_M, AU_M, 0.306, 0.25).unwrap();
    assert!((254.0..=255.0).contains(&earth.value));
    // Same physics through the flux route, T = (S (1 - A) / 4σ)^(1/4), with
    // S = L / 4πa². Only floating-point rounding separates the two paths.
    let s = SOLAR_LUMINOSITY_W / (4.0 * std::f64::consts::PI * AU_M * AU_M);
    let flux_route = (s * (1.0 - 0.306) / (4.0 * 5.670_374_419e-8)).powf(0.25);
    close(earth.value, flux_route, 1e-12);
    // NASA Earth fact sheet: 254.0 K at 1361.0 W/m², quoted to 0.1 K.
    assert!((earth.value - 254.0).abs() < 0.1);
    assert_eq!(earth.classification(), Approximation);
    let dayside = equilibrium_temperature_k(t, SOLAR_RADIUS_M, AU_M, 0.306, 0.5).unwrap();
    close((dayside.value / earth.value).powi(4), 2.0, 1e-14);
    assert_eq!(
        equilibrium_temperature_k(t, SOLAR_RADIUS_M, AU_M, 1.0, 0.25)
            .unwrap()
            .value,
        0.0
    );
}

#[test]
fn kopparapu_fluxes_at_solar_reference_and_temperature_limits() {
    for (t, inner, outer) in [
        (2600.0, 0.91289858126544, 0.2227622194148),
        (5780.0, 1.107, 0.356),
        (7200.0, 1.29636373033424, 0.4356285302308),
    ] {
        for luminosity in [SOLAR_LUMINOSITY_W, 0.125 * SOLAR_LUMINOSITY_W] {
            let hz = habitable_zone(luminosity, t).unwrap();
            for (edge, flux) in [(hz.inner_m, inner), (hz.outer_m, outer)] {
                assert_eq!(edge.classification(), EmpiricalFit);
                close(
                    insolation(luminosity, edge.value).unwrap().value,
                    flux,
                    1e-14,
                );
            }
        }
    }
}

#[test]
fn solar_habitable_zone_matches_kopparapu_2014() {
    // Kopparapu et al. (2014), Table 1, 1 M⊕, at T_eff = 5780 K: S_eff = 1.107
    // (runaway greenhouse) and 0.356 (maximum greenhouse), so by Eq. 5 the
    // edges are 1/√1.107 = 0.9504 au and 1/√0.356 = 1.6760 au. The relation is
    // evaluated exactly, so 1e-14 allows only rounding.
    let hz = habitable_zone(SOLAR_LUMINOSITY_W, 5780.0).unwrap();
    close(hz.inner_m.value / AU_M, 1.107f64.sqrt().recip(), 1e-14);
    close(hz.outer_m.value / AU_M, 0.356f64.sqrt().recip(), 1e-14);
    close(hz.inner_m.value / AU_M, 0.9504, 1e-4);
    close(hz.outer_m.value / AU_M, 1.6760, 1e-4);
    // Earth sits inside it.
    assert!(hz.inner_m.value < AU_M && AU_M < hz.outer_m.value);
}

#[test]
fn earth_at_mean_radius() {
    let mass = 398600.435507e9 / 6.67430e-11;
    let radius = 6_371_008.4;
    for (result, expected) in [
        (escape_speed_m_s(mass, radius), 11186.1282287781),
        (bulk_density_kg_m3(mass, radius), 5513.39239486009),
        (surface_gravity_m_s2(mass, radius), 9.82022443657950),
    ] {
        let output = result.unwrap();
        assert_eq!(output.classification(), EstablishedTheory);
        close(output.value, expected, 1e-14);
    }
}

#[test]
fn reject_nonphysical_or_nonfinite_inputs() {
    for bad in [0.0, -1.0, f64::NAN, f64::INFINITY, f64::NEG_INFINITY] {
        for f in [
            escape_speed_m_s,
            bulk_density_kg_m3,
            surface_gravity_m_s2,
            insolation,
            effective_temperature_k,
        ] {
            assert_eq!(f(bad, 1.0), Err(Error::InvalidInput));
            assert_eq!(f(1.0, bad), Err(Error::InvalidInput));
        }
        assert!(zero_age_star(bad, 0.02).is_err());
        assert!(zero_age_star(SOLAR_MASS_KG, bad).is_err());
        assert!(spectral_class(bad).is_err());
        assert!(habitable_zone(bad, 5780.0).is_err());
        assert!(habitable_zone(SOLAR_LUMINOSITY_W, bad).is_err());
        assert!(equilibrium_temperature_k(bad, 1.0, 2.0, 0.0, 0.25).is_err());
        assert!(equilibrium_temperature_k(5772.0, bad, 2.0, 0.0, 0.25).is_err());
        assert!(equilibrium_temperature_k(5772.0, 1.0, bad, 0.0, 0.25).is_err());
        assert!(equilibrium_temperature_k(5772.0, 1.0, 2.0, 0.0, bad).is_err());
    }
}

#[test]
fn reject_extrapolation_and_numerical_failure() {
    for mass in [0.09999, 100.001] {
        assert!(zero_age_star(mass * SOLAR_MASS_KG, 0.02).is_err());
    }
    for z in [0.0000999, 0.03001] {
        assert!(zero_age_star(SOLAR_MASS_KG, z).is_err());
    }
    assert!(spectral_class(2399.0).is_err());
    for t in [2599.9, 7200.1] {
        assert!(habitable_zone(SOLAR_LUMINOSITY_W, t).is_err());
    }
    for (distance, a, f) in [
        (1.0, 0.0, 0.25),
        (0.5, 0.0, 0.25),
        (2.0, -0.01, 0.25),
        (2.0, 1.01, 0.25),
        (2.0, f64::NAN, 0.25),
        (2.0, 0.0, 0.249),
        (2.0, 0.0, 0.501),
    ] {
        assert!(equilibrium_temperature_k(5772.0, 1.0, distance, a, f).is_err());
    }
    assert_eq!(
        bulk_density_kg_m3(1.0, 1e-150),
        Err(Error::NumericalFailure)
    );
    assert_eq!(insolation(1.0, f64::MAX), Err(Error::NumericalFailure));
}
