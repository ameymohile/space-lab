//! Thin `extern "C"` ABI over one [`Lab`], per docs/contracts/wasm-v1.md.
//! No science here: every export validates nothing beyond lab presence and
//! forwards to `lab.rs`.
//!
//! Unsafe code is denied crate-wide. The only exception is the `exports`
//! module below: `#[no_mangle]` is reported by the `unsafe_code` lint because
//! an unmangled symbol could clash with another at link time. These exports
//! use a unique `lab_` prefix, take and return only scalars, and contain no
//! `unsafe` blocks. The stateless wasm-v1.8 `rel_` exports live in `rel.rs`
//! under the same rule.
#![deny(unsafe_code)]

mod astro;
pub mod galaxy;
mod horizons;
mod kerr;
pub mod lab;
pub mod overlays;
mod rel;
mod wormhole;

pub use lab::{Lab, Preset, Status};

use std::cell::RefCell;

thread_local! {
    static LAB: RefCell<Option<Lab>> = const { RefCell::new(None) };
}

fn status(result: Result<(), Status>) -> i32 {
    match result {
        Ok(()) => Status::Ok as i32,
        Err(s) => s as i32,
    }
}

/// Run `f` on the lab, or return `missing` when there is none yet.
fn with_lab<T>(missing: T, f: impl FnOnce(&mut Lab) -> T) -> T {
    LAB.with(|cell| match cell.borrow_mut().as_mut() {
        Some(lab) => f(lab),
        None => missing,
    })
}

fn edit(f: impl FnOnce(&mut Lab) -> Result<(), Status>) -> i32 {
    with_lab(Status::NotReady as i32, |lab| status(f(lab)))
}

fn index(i: u32) -> usize {
    // u32 always fits usize on wasm32 and 64-bit hosts.
    i as usize
}

#[allow(unsafe_code)] // `#[no_mangle]` only; see the crate docs.
mod exports {
    use super::{
        edit, index,
        lab::{self, PRESETS, STAR_KINDS, TEMPLATES},
        status, with_lab, Lab, Preset, Status, LAB,
    };

    fn str_ptr(s: Option<&&'static str>) -> u32 {
        s.map_or(0, |s| s.as_ptr() as usize as u32)
    }

    fn str_len(s: Option<&&'static str>) -> u32 {
        s.map_or(0, |s| s.len() as u32)
    }

    fn load(preset: Preset) -> i32 {
        status(Lab::from_preset(preset).map(|lab| LAB.with(|cell| *cell.borrow_mut() = Some(lab))))
    }

    #[no_mangle]
    pub extern "C" fn lab_reset() -> i32 {
        load(with_lab(Preset::Inner, |lab| lab.preset()))
    }

    #[no_mangle]
    pub extern "C" fn lab_preset_count() -> u32 {
        PRESETS.len() as u32
    }

    #[no_mangle]
    pub extern "C" fn lab_preset_name_ptr(id: u32) -> u32 {
        PRESETS
            .get(index(id))
            .map_or(0, |p| p.name().as_ptr() as usize as u32)
    }

    #[no_mangle]
    pub extern "C" fn lab_preset_name_len(id: u32) -> u32 {
        PRESETS.get(index(id)).map_or(0, |p| p.name().len() as u32)
    }

    #[no_mangle]
    pub extern "C" fn lab_load_preset(id: u32) -> i32 {
        PRESETS
            .get(index(id))
            .copied()
            .map_or(Status::Invalid as i32, load)
    }

    #[no_mangle]
    pub extern "C" fn lab_epoch_jd_tdb() -> f64 {
        with_lab(f64::NAN, |lab| lab.preset().epoch_jd_tdb())
    }

    #[no_mangle]
    pub extern "C" fn lab_set_mass(i: u32, mass_kg: f64) -> i32 {
        edit(|lab| lab.set_mass(index(i), mass_kg))
    }

    #[no_mangle]
    pub extern "C" fn lab_add_planet(orbit_m: f64, mass_kg: f64) -> i32 {
        edit(|lab| lab.add_planet(orbit_m, mass_kg))
    }

    #[no_mangle]
    pub extern "C" fn lab_remove_body(i: u32) -> i32 {
        edit(|lab| lab.remove_body(index(i)))
    }

    #[no_mangle]
    pub extern "C" fn lab_step(count: u32) -> i32 {
        edit(|lab| lab.step(count))
    }

    // wasm-v1.10 fast time.

    #[no_mangle]
    pub extern "C" fn lab_set_step_s(h_s: f64) -> i32 {
        edit(|lab| lab.set_step_s(h_s))
    }

    #[no_mangle]
    pub extern "C" fn lab_step_s() -> f64 {
        with_lab(f64::NAN, |lab| lab.step_s())
    }

    #[no_mangle]
    pub extern "C" fn lab_last_work() -> f64 {
        with_lab(f64::NAN, |lab| lab.last_work())
    }

    #[no_mangle]
    pub extern "C" fn lab_steps_taken() -> u32 {
        with_lab(0, |lab| lab.steps_taken())
    }

    #[no_mangle]
    pub extern "C" fn lab_body_count() -> u32 {
        // At most 16 bodies, so the cast cannot truncate.
        with_lab(0, |lab| lab.body_count() as u32)
    }

    #[no_mangle]
    pub extern "C" fn lab_body(i: u32, field: u32) -> f64 {
        with_lab(f64::NAN, |lab| lab.body_field(index(i), field))
    }

    #[no_mangle]
    pub extern "C" fn lab_name_ptr(i: u32) -> u32 {
        // Names are `&'static str`, so the address is stable in linear memory.
        // On wasm32 the pointer is 32 bits wide; the cast is exact there.
        with_lab(0, |lab| {
            lab.name(index(i)).map_or(0, |n| n.as_ptr() as usize as u32)
        })
    }

    #[no_mangle]
    pub extern "C" fn lab_name_len(i: u32) -> u32 {
        with_lab(0, |lab| lab.name(index(i)).map_or(0, |n| n.len() as u32))
    }

    #[no_mangle]
    pub extern "C" fn lab_elapsed_s() -> f64 {
        with_lab(f64::NAN, |lab| lab.elapsed_s())
    }

    #[no_mangle]
    pub extern "C" fn lab_energy_drift() -> f64 {
        with_lab(f64::NAN, |lab| lab.energy_drift())
    }

    #[no_mangle]
    pub extern "C" fn lab_momentum_drift() -> f64 {
        with_lab(f64::NAN, |lab| lab.momentum_drift())
    }

    #[no_mangle]
    pub extern "C" fn lab_angular_drift() -> f64 {
        with_lab(f64::NAN, |lab| lab.angular_drift())
    }

    #[no_mangle]
    pub extern "C" fn lab_limit(kind: u32) -> f64 {
        crate::lab::limit(kind)
    }
    // wasm-v1.3 builder and derived observables.

    #[no_mangle]
    pub extern "C" fn lab_runnable() -> u32 {
        with_lab(0, |lab| u32::from(lab.runnable()))
    }

    #[no_mangle]
    pub extern "C" fn lab_add_star(kind: u32, x_m: f64, y_m: f64, vx: f64, vy: f64) -> i32 {
        edit(|lab| lab.add_star(kind, x_m, y_m, vx, vy))
    }

    #[no_mangle]
    pub extern "C" fn lab_add_companion(kind: u32, host: u32, separation_m: f64) -> i32 {
        edit(|lab| lab.add_companion(kind, index(host), separation_m))
    }

    #[no_mangle]
    pub extern "C" fn lab_add_body(template: u32, host: u32, orbit_m: f64, mass_kg: f64) -> i32 {
        edit(|lab| lab.add_body(template, index(host), orbit_m, mass_kg))
    }

    #[no_mangle]
    pub extern "C" fn lab_set_state(
        i: u32,
        x: f64,
        y: f64,
        z: f64,
        vx: f64,
        vy: f64,
        vz: f64,
    ) -> i32 {
        edit(|lab| lab.set_state(index(i), [x, y, z], [vx, vy, vz]))
    }

    #[no_mangle]
    pub extern "C" fn lab_template_count() -> u32 {
        TEMPLATES.len() as u32
    }

    #[no_mangle]
    pub extern "C" fn lab_template_name_ptr(t: u32) -> u32 {
        str_ptr(TEMPLATES.get(index(t)))
    }

    #[no_mangle]
    pub extern "C" fn lab_template_name_len(t: u32) -> u32 {
        str_len(TEMPLATES.get(index(t)))
    }

    #[no_mangle]
    pub extern "C" fn lab_template_limit(t: u32, which: u32) -> f64 {
        lab::template_limit(t, which)
    }

    #[no_mangle]
    pub extern "C" fn lab_star_kind_limit(k: u32, which: u32) -> f64 {
        lab::star_kind_limit(k, which)
    }

    #[no_mangle]
    pub extern "C" fn lab_star_kind_count() -> u32 {
        STAR_KINDS.len() as u32
    }

    #[no_mangle]
    pub extern "C" fn lab_star_kind_name_ptr(k: u32) -> u32 {
        str_ptr(STAR_KINDS.get(index(k)))
    }

    #[no_mangle]
    pub extern "C" fn lab_star_kind_name_len(k: u32) -> u32 {
        str_len(STAR_KINDS.get(index(k)))
    }

    #[no_mangle]
    pub extern "C" fn lab_derived(i: u32, field: u32) -> f64 {
        with_lab(f64::NAN, |lab| lab.derived(index(i), field))
    }
    // wasm-v1.4 encounters.

    #[no_mangle]
    pub extern "C" fn lab_merge_count() -> u32 {
        // At most 15 merges per call (16 bodies), so the cast cannot truncate.
        with_lab(0, |lab| lab.merge_count() as u32)
    }

    #[no_mangle]
    pub extern "C" fn lab_merge(i: u32, field: u32) -> f64 {
        with_lab(f64::NAN, |lab| lab.merge_field(index(i), field))
    }

    #[no_mangle]
    pub extern "C" fn lab_merge_name_ptr(i: u32) -> u32 {
        with_lab(0, |lab| str_ptr(lab.merge_name(index(i)).as_ref()))
    }

    #[no_mangle]
    pub extern "C" fn lab_merge_name_len(i: u32) -> u32 {
        with_lab(0, |lab| str_len(lab.merge_name(index(i)).as_ref()))
    }

    #[no_mangle]
    pub extern "C" fn lab_last_substeps() -> u32 {
        with_lab(0, |lab| lab.last_substeps())
    }

    #[no_mangle]
    pub extern "C" fn lab_last_min_substep_s() -> f64 {
        with_lab(f64::NAN, |lab| lab.last_min_substep_s())
    }
    // wasm-v1.6 overlays and builder metadata.

    #[no_mangle]
    pub extern "C" fn lab_template_default(t: u32) -> f64 {
        lab::template_default_mass(t)
    }

    #[no_mangle]
    pub extern "C" fn lab_star_kind_default(k: u32) -> f64 {
        lab::star_kind_default(k)
    }

    #[no_mangle]
    pub extern "C" fn lab_hz_edges(star: u32, edge: u32) -> f64 {
        with_lab(f64::NAN, |lab| lab.hz_edge(index(star), edge))
    }

    #[no_mangle]
    pub extern "C" fn lab_roche_limit(primary: u32, satellite: u32, rigid: u32) -> f64 {
        with_lab(f64::NAN, |lab| {
            lab.roche_limit(index(primary), index(satellite), rigid)
        })
    }

    #[no_mangle]
    pub extern "C" fn lab_lagrange(primary: u32, secondary: u32, point: u32, axis: u32) -> f64 {
        with_lab(f64::NAN, |lab| {
            lab.lagrange(index(primary), index(secondary), point, axis)
        })
    }

    #[no_mangle]
    pub extern "C" fn lab_lagrange_stable(primary: u32, secondary: u32) -> u32 {
        with_lab(0, |lab| {
            u32::from(lab.lagrange_stable(index(primary), index(secondary)))
        })
    }
    // wasm-v1.7 star age and end state.

    #[no_mangle]
    pub extern "C" fn lab_set_star_age(i: u32, age_s: f64) -> i32 {
        edit(|lab| lab.set_star_age(index(i), age_s))
    }

    #[no_mangle]
    pub extern "C" fn lab_star_age_clamped() -> u32 {
        with_lab(0, |lab| lab.star_age_clamped())
    }

    #[no_mangle]
    pub extern "C" fn lab_end_state(i: u32) -> u32 {
        with_lab(0, |lab| lab.end_state(index(i)))
    }
    // wasm-v1.9 replace a star.

    #[no_mangle]
    pub extern "C" fn lab_replace_star(i: u32, kind: u32) -> i32 {
        edit(|lab| lab.replace_star(index(i), kind))
    }
}

pub use astro::*;
pub use exports::*;
pub use galaxy::{
    gal_centre, gal_count, gal_energy_drift, gal_positions_ptr, gal_reset, gal_step, gal_time_myr,
};
pub use rel::*;
pub use wormhole::*;
