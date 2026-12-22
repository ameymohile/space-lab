//! wasm-v1.11 stateless stellar exports (docs/contracts/wasm-v1.md, TASK-0048).
//! No Lab is read or written, so they work before `lab_reset`. Each forwards
//! to `astro-models`; invalid input gives NaN (or end state 0). The only
//! mappings here are ABI encodings fixed by the contract: the field numbers,
//! the classification codes and the end-state codes.
//!
//! `#[no_mangle]` is reported by the `unsafe_code` lint (see the crate docs).
//! These symbols use the unique `astro_` prefix, take and return only scalars,
//! and contain no `unsafe` blocks.
#![allow(unsafe_code)]

use astro_models::{
    self as am, Classification, EvolutionError, Remnant, NEUTRON_STAR_TO_BLACK_HOLE_SOLAR,
    WHITE_DWARF_TO_NEUTRON_STAR_SOLAR,
};

fn class_code(c: Classification) -> f64 {
    match c {
        Classification::EmpiricalFit => 0.0,
        // Contract field 5 has two codes; L and R are never EstablishedTheory.
        Classification::Approximation | Classification::EstablishedTheory => 1.0,
    }
}

/// `main_sequence_star` field `field`: 0 L (W), 1 R (m), 2 T_eff (K),
/// 3 τ = t/t_MS, 4 t_MS (s), 5 classification of L and R (0 EmpiricalFit,
/// 1 Approximation). Past t_MS fields 0–3 and 5 are NaN and field 4 is still
/// t_MS.
#[no_mangle]
pub extern "C" fn astro_ms(mass_kg: f64, z: f64, age_s: f64, field: u32) -> f64 {
    match am::main_sequence_star(mass_kg, z, age_s) {
        Ok(s) => match field {
            0 => s.luminosity_w.value,
            1 => s.radius_m.value,
            2 => s.effective_temperature_k.value,
            3 => s.fractional_age.value,
            4 => s.main_sequence_lifetime_s.value,
            5 => class_code(s.luminosity_w.classification()),
            _ => f64::NAN,
        },
        Err(EvolutionError::LeftMainSequence {
            main_sequence_lifetime_s,
        }) if field == 4 => main_sequence_lifetime_s,
        Err(_) => f64::NAN,
    }
}

/// 0 invalid, 1 white dwarf, 2 WD or NS, 3 NS, 4 NS or BH: the same codes as
/// `lab_end_state` (lab.rs `end_state_code`).
#[no_mangle]
pub extern "C" fn astro_end_state(mass_kg: f64) -> u32 {
    am::end_state(mass_kg).map_or(0, |o| match o.value.remnant {
        Remnant::WhiteDwarf => 1,
        Remnant::WhiteDwarfOrNeutronStar => 2,
        Remnant::NeutronStar => 3,
        Remnant::NeutronStarOrBlackHole => 4,
    })
}

/// Literature envelope edges in M☉: 0 WD/NS lower, 1 WD/NS upper, 2 BH lower,
/// 3 BH upper. NaN for any other edge.
#[no_mangle]
pub extern "C" fn astro_end_range(edge: u32) -> f64 {
    let [wd_low, wd_high] = WHITE_DWARF_TO_NEUTRON_STAR_SOLAR;
    let [bh_low, bh_high] = NEUTRON_STAR_TO_BLACK_HOLE_SOLAR;
    match edge {
        0 => wd_low,
        1 => wd_high,
        2 => bh_low,
        3 => bh_high,
        _ => f64::NAN,
    }
}
