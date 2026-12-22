import {
  elliptical,
  gravity,
  horizonsManual,
  inelastic,
  parameters,
  relativeMotion,
  symplectic,
} from "./sources";
import type { Entry } from "./types";

/** How the lab handles contact, close passes, real starting data and derived orbits. */
export const simulation: readonly Entry[] = [
  {
    id: "collisions-merging",
    title: "Collisions and merging",
    classification: "approximation",
    beginner:
      "When two bodies touch, the lab sticks them together into one body. This is called a perfectly inelastic collision. Watch the total mass and momentum before and after a merge. Both stay the same, but some energy of motion disappears.",
    advanced:
      "The merged body gets the summed mass, the mass-weighted position and the mass-weighted velocity of the pair, so linear momentum is conserved. Its radius adds the two spherical volumes, which assumes equal density and no compression. The more massive body keeps its name.",
    equations: [
      {
        tex: "M = m_1 + m_2, \\quad \\mathbf{v} = \\frac{m_1 \\mathbf{v}_1 + m_2 \\mathbf{v}_2}{M}, \\quad R = (R_1^3 + R_2^3)^{1/3}",
        plain: "M = m1 + m2, v = (m1 v1 + m2 v2) / M, R = (R1^3 + R2^3)^(1/3)",
        meaning:
          "Masses in kilograms, velocities in meters per second and radii in meters. The new velocity keeps the total momentum, and the new radius keeps the total volume.",
      },
      {
        tex: "\\Delta K = \\tfrac{1}{2}\\,\\mu\\,\\lvert \\mathbf{v}_2 - \\mathbf{v}_1 \\rvert^2, \\quad \\mu = \\frac{m_1 m_2}{M}",
        plain: "Delta K = mu |v2 - v1|^2 / 2, with mu = m1 m2 / M",
        meaning:
          "Delta K is the kinetic energy removed by the merge in joules. mu is the reduced mass of the pair. A faster impact removes more energy.",
      },
    ],
    established: [
      "When colliding objects stick together, momentum is conserved but kinetic energy is not, and the loss of kinetic energy is the largest possible.",
    ],
    limitations: [
      "In reality the lost energy becomes heat, melting and debris. The lab drops it, and it drops the pair’s orbital angular momentum about each other because it has no spin.",
      "The total energy readout can even rise at a merge, because the pair’s gravitational potential energy is removed too. Compare drift only across stretches without merges.",
      "There are no fragments, craters, partial hits or moons formed from debris.",
    ],
    sources: [inelastic, gravity],
  },
  {
    id: "close-encounters",
    title: "Close encounters and substeps",
    classification: "approximation",
    beginner:
      "During a close pass, bodies move and turn quickly. A full step (1 hour, or longer at fast playback rates) is then too coarse, so the lab splits that step into shorter substeps until the motion is resolved. Watch the substep readout climb when two bodies swing past each other.",
    advanced:
      "Each step is halved repeatedly wherever it would turn a pair too far, move it too far relative to its separation or let it touch. The finest substep is 1/4096 of the step: about 0.88 s for a 1-hour step and about 10.5 minutes for a 30-day step. Halving is exact in binary floating point, so the substeps always add up to exactly one step.",
    established: [
      "Each substep is a velocity Verlet step, which conserves momentum and angular momentum to rounding error.",
    ],
    limitations: [
      "Because the substep lengths depend on the current state, the method is not symplectic or time reversible across an encounter. The energy error can jump during a close pass and stay changed afterwards.",
      "If a pair is still unresolved at the finest substep without touching, the lab first retries with a shorter step. Only at 1-hour steps does it stop the run with a close-encounter warning. Each call also has a work budget, so in a busy encounter the lab may complete fewer steps than requested and the clock advances more slowly.",
    ],
    sources: [symplectic, gravity],
  },
  {
    id: "horizons-epoch",
    title: "The Horizons epoch and TDB",
    classification: "observed",
    beginner:
      "The Solar System preset starts every planet where NASA’s Horizons system says it was at one moment: 1 January 2026, 00:00 TDB. From there the lab computes the motion itself. Every later position is the lab’s own prediction, so compare it with a fresh Horizons query to see how far it drifts.",
    advanced:
      "The starting positions and velocities are geometric vectors relative to the solar system barycenter in the J2000 ecliptic frame, with no light-time corrections. TDB, Barycentric Dynamical Time, is the uniform relativistic timescale used as the independent variable of the planetary ephemeris. The epoch is Julian date 2461041.5 on that scale.",
    established: [
      "TDB differs from Terrestrial Time, which is tied to atomic clocks, by at most 0.002 seconds.",
    ],
    limitations: [
      "Only the starting state is observed. Every later position is a simulation that leaves out asteroids, relativity and every moon except Earth’s, so its errors grow with time.",
      "Positions are where the bodies were, not where they would appear in the sky, which also depends on light travel time.",
    ],
    sources: [horizonsManual, parameters],
  },
  {
    id: "system-masses",
    title: "System masses (planet plus moons)",
    classification: "approximation",
    beginner:
      "In the Solar System preset, Mars, the giant planets and Pluto each stand for a whole system, so their moons’ mass is folded into the planet. Pluto’s mass here includes its large moon Charon. Earth and the Moon are separate bodies.",
    advanced:
      "JPL lists the gravitational parameter GM for each planetary system, which the lab divides by G to get a mass. The lab places that total at the planet’s center. The planet’s starting velocity, however, includes its own wobble around the system’s balance point, which a single point mass cannot reproduce.",
    established: [
      "The ephemeris determines GM, the product of G and mass, far more precisely than mass itself.",
    ],
    limitations: [
      "For Jupiter that wobble is about 1.7 m/s, enough to move it about 4300 km from the reference ephemeris in 30 days. For Pluto it is about 24 m/s.",
      "A mass edit on one of these bodies scales the whole system’s mass.",
    ],
    sources: [parameters, horizonsManual],
  },
  {
    id: "osculating-orbits",
    title: "Osculating orbits",
    classification: "established-theory",
    beginner:
      "If every other body vanished right now, a planet would follow a fixed ellipse around its host. That ellipse is its osculating orbit. Watch the semi-major axis and eccentricity wobble as the planets tug on each other.",
    advanced:
      "The host is the least massive body that is heavier than the planet and whose Hill sphere (the region where its gravity dominates over its own host’s) contains the planet. If there is none, the host is the most massive body. For the Moon this is Earth, even though the Sun pulls on the Moon about twice as hard. The lab converts their current relative position and velocity into orbital elements for an isolated pair. When other bodies perturb the motion, the elements change from moment to moment.",
    equations: [
      {
        tex: "\\frac{1}{a} = \\frac{2}{r} - \\frac{v^2}{\\mu}, \\quad \\mu = G(M+m)",
        plain: "1 / a = 2 / r - v^2 / mu, with mu = G (M + m)",
        meaning:
          "a is the semi-major axis in meters, r the current separation and v the relative speed in meters per second. A negative a means the pair is unbound, and the lab then reports no orbit.",
      },
    ],
    established: [
      "Six osculating elements describe the position and velocity of a body at one specific time.",
    ],
    limitations: [
      "The elements describe the present instant only and are not a forecast. The host can switch when a body crosses a Hill-sphere boundary, for example during a close pass or in a binary star, which makes the elements jump.",
    ],
    sources: [horizonsManual, elliptical, relativeMotion],
  },
  {
    id: "reading-orbit-graphs",
    title: "Reading orbital-element graphs",
    classification: "established-theory",
    beginner:
      "The graphs show how a body's orbit changes as the run goes on. The distance from its host swings between its closest and farthest points once per orbit, while the semi-major axis, the orbit's average size, stays nearly flat. Earth's semi-major axis wobbles every month because the Moon tugs Earth around their shared center of mass. That wobble is physics, not noise.",
    advanced:
      "Semi-major axis and eccentricity are osculating elements: the ellipse an isolated pair would follow from the current relative position and velocity. Short-period wiggles come from nearby bodies, slow drifts from distant ones. The energy-drift panel is a numerical check on a logarithmic axis, so each grid line is ten times the one below it. A jump in drift after the step size grows is the integrator, not the physics.",
    established: [
      "For an unperturbed pair the semi-major axis and eccentricity are constant and the distance oscillates between a(1 − e) and a(1 + e).",
      "A symplectic integrator such as velocity Verlet keeps the energy error bounded and oscillating rather than growing steadily, as long as the step stays fixed.",
    ],
    limitations: [
      "The graphs are sampled at most four times per second of wall time, so at fast rates an orbit can fall between two samples and the distance line aliases into a false slow wave. Slow the rate to resolve each orbit.",
      "When the host switches, for example during a close pass or in a binary star, the elements and the distance jump. The graphs show that jump as it is.",
    ],
    sources: [elliptical, symplectic, horizonsManual],
  },
];
