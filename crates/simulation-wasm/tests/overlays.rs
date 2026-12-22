//! wasm-v1.6 overlays and builder metadata (TASK-0032). Each tolerance states
//! its derivation; sources are in docs/models/ASTRO_MODELS.md "Adapter
//! overlays (wasm-v1.6)" and docs/DATA_SOURCES.md.

use simulation_wasm::lab::{self, Lab, Preset, AU_M, STAR_KINDS, TEMPLATES};
use simulation_wasm::*;

const SUN: usize = 0;
const EARTH: usize = 3;
const JUPITER: usize = 5;
const MOON: usize = 9;
const SUN_LIKE: u32 = 1;
const PRESENT_SUN: u32 = 4;
const BLACK_HOLE: u32 = 5;

fn rel(a: f64, b: f64) -> f64 {
    ((a - b) / b).abs()
}

fn position(lab: &Lab, i: usize) -> [f64; 3] {
    std::array::from_fn(|k| lab.body_field(i, 2 + k as u32))
}

fn lagrange(lab: &Lab, p: usize, s: usize, point: u32) -> [f64; 3] {
    std::array::from_fn(|k| lab.lagrange(p, s, point, k as u32))
}

fn sub(a: [f64; 3], b: [f64; 3]) -> [f64; 3] {
    std::array::from_fn(|i| a[i] - b[i])
}

fn dot(a: [f64; 3], b: [f64; 3]) -> f64 {
    (0..3).map(|i| a[i] * b[i]).sum()
}

fn norm(a: [f64; 3]) -> f64 {
    dot(a, a).sqrt()
}

/// Kopparapu et al. (2014) for L☉ and T_eff = 5772 K (IAU 2015 B3). The task
/// quotes 0.9504 / 1.6760 au, which are the T_eff = 5780 K (the fit's
/// reference) values √(1/S_eff☉). At 5772 K the polynomial gives 0.950901 and
/// 1.677167 au (independent Python evaluation of eqs. 4–5), 0.05% and 0.07%
/// further out; both are checked, the latter to 1e-6.
#[test]
fn sun_habitable_zone_edges() {
    let lab = Lab::new().unwrap();
    let (inner, outer) = (lab.hz_edge(SUN, 0) / AU_M, lab.hz_edge(SUN, 1) / AU_M);
    assert!(rel(inner, 0.950_901) < 1e-6, "{inner}");
    assert!(rel(outer, 1.677_167) < 1e-6, "{outer}");
    assert!(rel(inner, 0.9504) < 1e-3 && rel(outer, 1.6760) < 1e-3);
    // Non-stars, a black hole, and bad edges give NaN.
    assert!(lab.hz_edge(EARTH, 0).is_nan());
    assert!(lab.hz_edge(SUN, 2).is_nan());
    assert!(lab.hz_edge(99, 0).is_nan());
    let mut bh = Lab::from_preset(Preset::Empty).unwrap();
    bh.add_star(BLACK_HOLE, 0.0, 0.0, 0.0, 0.0).unwrap();
    assert!(bh.hz_edge(0, 0).is_nan());
    // A B-type star (22 343 K) is outside the 2600–7200 K fit.
    let mut b = Lab::from_preset(Preset::Empty).unwrap();
    b.add_star(3, 0.0, 0.0, 0.0, 0.0).unwrap();
    assert!(b.hz_edge(0, 1).is_nan());
}

/// Earth–Moon with catalog GM and mean radii: ρ⊕ = 5513.4, ρ☾ = 3343.9 kg/m³.
/// Fluid d = 2.44 R⊕ (ρ⊕/ρ☾)^(1/3) = 18 364.9 km (Roche 1849 coefficient, as
/// in Wikipedia "Roche limit"); rigid 2^(1/3) R⊕ (ρ⊕/ρ☾)^(1/3) = 9 482.9 km.
#[test]
fn earth_moon_roche_limits() {
    let lab = Lab::from_preset(Preset::Horizons).unwrap();
    assert_eq!(lab.name(MOON), Some("Moon"));
    let fluid = lab.roche_limit(EARTH, MOON, 0);
    let rigid = lab.roche_limit(EARTH, MOON, 1);
    assert!(rel(fluid, 18_364.855e3) < 1e-6, "{fluid}");
    assert!(rel(fluid, 18_400e3) < 0.01);
    assert!(rel(rigid, 9_482.896e3) < 1e-6, "{rigid}");
    assert!(lab.roche_limit(EARTH, MOON, 2).is_nan());
    assert!(lab.roche_limit(EARTH, EARTH, 0).is_nan());
    assert!(lab.roche_limit(EARTH, 99, 0).is_nan());
}

/// Sun–Earth in the idealized preset (separation ≈ 1 au). Numerical root
/// 0.0099704 d (Python bisection of the collinear quintic) and the Hill
/// series d (α − α²/3), α = (μ/3)^(1/3), agree to O(α³) ≈ 1e-5 relative.
/// "About 1.5 million kilometers from Earth in the direction of the Sun"
/// (Wikipedia "Lagrange point").
#[test]
fn sun_earth_l1_toward_sun() {
    let lab = Lab::new().unwrap();
    let (sun, earth) = (position(&lab, SUN), position(&lab, EARTH));
    let l1 = lagrange(&lab, SUN, EARTH, 1);
    let d = norm(sub(earth, sun));
    let from_earth = sub(l1, earth);
    let r = norm(from_earth);
    let toward = sub(sun, earth);
    assert!(rel(dot(from_earth, toward) / (r * norm(toward)), 1.0) < 1e-12);
    assert!(rel(r, 1.5e9) < 0.01, "{r}");
    let mu = lab.body_field(EARTH, 0) / (lab.body_field(SUN, 0) + lab.body_field(EARTH, 0));
    let alpha = (mu / 3.0).cbrt();
    assert!(rel(r, d * (alpha - alpha * alpha / 3.0)) < 1e-4);
    // L2 sits on the far side at nearly the same distance.
    let l2 = sub(lagrange(&lab, SUN, EARTH, 2), earth);
    assert!(dot(l2, toward) < 0.0 && rel(norm(l2), r) < 0.01);
    // L3 is opposite Earth, about d from the Sun.
    let l3 = sub(lagrange(&lab, SUN, EARTH, 3), sun);
    assert!(dot(l3, sub(earth, sun)) < 0.0 && rel(norm(l3), d) < 1e-5);
}

/// L4 and L5 form equilateral triangles with the pair; L4 leads (same sense
/// as the orbital angular momentum, +z for the prograde catalog).
#[test]
fn l4_leads_by_sixty_degrees() {
    let lab = Lab::new().unwrap();
    let (sun, earth) = (position(&lab, SUN), position(&lab, EARTH));
    let r = sub(earth, sun);
    let d = norm(r);
    for (point, sense) in [(4, 1.0), (5, -1.0)] {
        let l = sub(lagrange(&lab, SUN, EARTH, point), sun);
        let angle = (dot(l, r) / (norm(l) * d)).acos().to_degrees();
        assert!((angle - 60.0).abs() < 1e-9, "L{point} {angle}");
        assert!(rel(norm(l), d) < 1e-12);
        assert!(rel(norm(sub(l, r)), d) < 1e-12);
        let cross_z = r[0] * l[1] - r[1] * l[0];
        assert!(cross_z * sense > 0.0, "L{point} on the wrong side");
    }
    assert!(lab.lagrange(SUN, EARTH, 0, 0).is_nan());
    assert!(lab.lagrange(SUN, EARTH, 6, 0).is_nan());
    assert!(lab.lagrange(SUN, EARTH, 4, 3).is_nan());
    assert!(lab.lagrange(SUN, SUN, 4, 0).is_nan());
}

/// Routh: μ_Jupiter ≈ 9.5e-4 < 0.03852 is stable; μ = 0.5 is not.
#[test]
fn routh_stability() {
    let lab = Lab::from_preset(Preset::Horizons).unwrap();
    assert_eq!(lab.name(JUPITER), Some("Jupiter"));
    assert!(lab.lagrange_stable(SUN, JUPITER));
    assert!(lab.lagrange_stable(JUPITER, SUN), "order does not matter");
    assert!(!lab.lagrange_stable(SUN, SUN));
    assert!(!lab.lagrange_stable(SUN, 99));

    let mut binary = Lab::from_preset(Preset::Empty).unwrap();
    binary.add_star(SUN_LIKE, 0.0, 0.0, 0.0, 0.0).unwrap();
    binary.add_companion(SUN_LIKE, 0, 0.5 * AU_M).unwrap();
    assert!(!binary.lagrange_stable(0, 1));
    // Positions are still returned, and L1 sits at the barycenter.
    let l1 = lagrange(&binary, 0, 1, 1);
    let mid: [f64; 3] =
        std::array::from_fn(|k| 0.5 * (position(&binary, 0)[k] + position(&binary, 1)[k]));
    assert!(norm(sub(l1, mid)) < 1e-6 * AU_M);
    // Just below and above the critical ratio.
    let crit = overlays::routh_critical_mu();
    assert_eq!(
        overlays::routh_stable(1.0 - crit * 0.999, crit * 0.999),
        Some(true)
    );
    assert_eq!(
        overlays::routh_stable(1.0 - crit * 1.001, crit * 1.001),
        Some(false)
    );
}

#[test]
fn builder_flag_marks_builder_bodies_and_nova() {
    let mut inner = Lab::new().unwrap();
    for i in 0..inner.body_count() {
        assert_eq!(inner.body_field(i, 12), 0.0, "catalog body {i}");
    }
    inner.add_planet(1.2 * AU_M, lab::earth_mass_kg()).unwrap();
    assert_eq!(inner.name(5), Some("Nova"));
    assert_eq!(inner.body_field(5, 12), 1.0);

    let horizons = Lab::from_preset(Preset::Horizons).unwrap();
    assert!((0..horizons.body_count()).all(|i| horizons.body_field(i, 12) == 0.0));

    let mut built = Lab::from_preset(Preset::Empty).unwrap();
    built.add_star(PRESENT_SUN, 0.0, 0.0, 0.0, 0.0).unwrap();
    built.add_body(2, 0, AU_M, f64::NAN).unwrap();
    assert!((0..2).all(|i| built.body_field(i, 12) == 1.0));
    assert!(built.body_field(2, 12).is_nan());
}

/// The default exports equal what the builder actually places.
#[test]
fn defaults_match_template_data() {
    for t in 0..TEMPLATES.len() as u32 {
        let mut lab = Lab::from_preset(Preset::Empty).unwrap();
        lab.add_star(SUN_LIKE, 0.0, 0.0, 0.0, 0.0).unwrap();
        lab.add_body(t, 0, AU_M, f64::NAN).unwrap();
        let default = lab_template_default(t);
        assert_eq!(lab.body_field(1, 0), default, "template {t}");
        assert_eq!(lab.body_field(1, 9), default, "template {t}");
        assert!(lab::template_limit(t, 0) <= default && default <= lab::template_limit(t, 1));
    }
    for k in 0..STAR_KINDS.len() as u32 {
        let mut lab = Lab::from_preset(Preset::Empty).unwrap();
        lab.add_star(k, 0.0, 0.0, 0.0, 0.0).unwrap();
        assert_eq!(lab.body_field(0, 0), lab_star_kind_default(k), "kind {k}");
    }
    assert!(lab_template_default(TEMPLATES.len() as u32).is_nan());
    assert!(lab_star_kind_default(STAR_KINDS.len() as u32).is_nan());
}

/// ABI: before `lab_reset` the overlay getters read NaN / 0 (v1.1 #4), and
/// they forward to the lab afterwards. Each test thread has its own lab.
#[test]
fn abi_overlays_before_and_after_reset() {
    assert!(lab_hz_edges(0, 0).is_nan());
    assert!(lab_roche_limit(0, 3, 0).is_nan());
    assert!(lab_lagrange(0, 3, 1, 0).is_nan());
    assert_eq!(lab_lagrange_stable(0, 3), 0);
    assert!(lab_template_default(2) > 0.0);
    assert_eq!(lab_reset(), 0);
    let lab = Lab::new().unwrap();
    assert_eq!(lab_hz_edges(0, 1), lab.hz_edge(0, 1));
    assert_eq!(lab_roche_limit(0, 3, 1), lab.roche_limit(0, 3, 1));
    assert_eq!(lab_lagrange(0, 3, 4, 1), lab.lagrange(0, 3, 4, 1));
    assert_eq!(lab_lagrange_stable(0, 3), 1);
    assert_eq!(lab_body(3, 12), 0.0);
}
