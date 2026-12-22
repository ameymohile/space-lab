//! Special relativity and Schwarzschild, Kerr and Ellis geometries in SI units. See
//! docs/models/RELATIVITY.md for the equations, validity, sources and what is
//! not modelled. Every function validates its input and returns `Result`.
#![forbid(unsafe_code)]

pub mod kerr;
/// Kerr null geodesics for the image (TASK-0081, kerr-image-v1).
pub mod kerr_ray;
mod schwarzschild;
mod special;
/// Hypothetical Ellis wormhole (TASK-0059); every output is `Classification::Hypothetical`.
pub mod wormhole;

pub use schwarzschild::*;
pub use special::*;

/// Speed of light in vacuum, m/s (exact by definition of the metre).
pub const C_M_S: f64 = 299_792_458.0;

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

/// How much to trust a result, as documented in docs/models/RELATIVITY.md.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Classification {
    /// Exact within special relativity or the vacuum Schwarzschild or Kerr metric.
    EstablishedTheory,
    /// A leading-order (weak-field) expansion of an exact relation.
    Approximation,
    /// A numerical solution of an exact equation, with an error estimate.
    NumericalApproximation,
    /// Exact or numerically solved within a hypothetical spacetime (the Ellis
    /// wormhole) that describes no known object; see `wormhole`.
    Hypothetical,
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

pub(crate) type Vec3 = [f64; 3];

pub(crate) fn dot(a: Vec3, b: Vec3) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

pub(crate) fn finite3(a: Vec3) -> bool {
    a.iter().all(|x| x.is_finite())
}

pub(crate) fn positive(x: f64) -> bool {
    x.is_finite() && x > 0.0
}

pub(crate) fn wrap<T>(value: T, classification: Classification) -> Output<T> {
    Output {
        value,
        classification,
    }
}

/// Wraps a scalar that must be finite (any sign).
pub(crate) fn finite(value: f64, classification: Classification) -> Result<Output<f64>, Error> {
    if !value.is_finite() {
        return Err(Error::NumericalFailure);
    }
    Ok(wrap(value, classification))
}
