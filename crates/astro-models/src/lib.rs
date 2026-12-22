//! Static SI models for generated systems. See docs/models/ASTRO_MODELS.md
//! for assumptions, sources, and the distinction between zero age and today.
#![forbid(unsafe_code)]

mod evolution;
mod planet;
mod star;
mod tides;

pub use evolution::*;
pub use planet::*;
pub use star::*;
pub use tides::*;

// Match simulation-core and the DE440 catalog without a crate dependency.
const G: f64 = 6.67430e-11;
pub const SOLAR_MASS_KG: f64 = 1.327_124_400_412_794_2e20 / G;
pub const AU_M: f64 = 149_597_870_700.0;
pub const SOLAR_RADIUS_M: f64 = 6.957e8;
pub const SOLAR_LUMINOSITY_W: f64 = 3.828e26;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Error {
    InvalidInput,
    NumericalFailure,
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(match self {
            Self::InvalidInput => "input outside the model domain",
            Self::NumericalFailure => "model output outside the representable range",
        })
    }
}

impl std::error::Error for Error {}

/// How much to trust a relation, as documented in docs/models/ASTRO_MODELS.md.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Classification {
    /// Follows from conservation laws or exact geometry.
    EstablishedTheory,
    /// Published fit to a grid of detailed models, inside its fitted domain.
    EmpiricalFit,
    /// A simplified model or coarse binning with stated assumptions.
    Approximation,
}

/// Describes the relation used, independently of the provenance of its inputs.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Output<T> {
    pub value: T,
    classification: Classification,
}

impl<T> Output<T> {
    pub fn classification(&self) -> Classification {
        self.classification
    }
}

fn positive(x: f64) -> bool {
    x.is_finite() && x > 0.0
}

fn output(value: f64, classification: Classification) -> Result<Output<f64>, Error> {
    if !positive(value) {
        return Err(Error::NumericalFailure);
    }
    Ok(Output {
        value,
        classification,
    })
}

// Coefficients in ascending order, as tabulated in the papers.
fn polynomial(x: f64, [a, b, c, d, e]: [f64; 5]) -> f64 {
    a + x * (b + x * (c + x * (d + x * e)))
}
