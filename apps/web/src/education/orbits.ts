import { barycenter, circular, elliptical, gravity, relativeMotion } from "./sources";
import type { Entry } from "./types";

export const orbits: readonly Entry[] = [
  {
    id: "newtonian-gravity",
    title: "Newtonian gravity",
    classification: "established-theory",
    beginner:
      "Every body pulls on every other body. Double the distance between two bodies and the pull drops to a quarter of its original strength.",
    advanced:
      "The two forces have equal magnitude and opposite directions along the line joining the centers. Dividing by each body’s own mass gives its acceleration. The lighter body accelerates more.",
    equations: [
      {
        tex: "F = \\frac{G M m}{r^2}",
        plain: "F = G M m / r^2",
        meaning:
          "F is the force magnitude in newtons. G is the gravitational constant, M and m are masses in kilograms and r is the center separation in meters.",
      },
    ],
    established: [
      "Adding the accelerations from all other bodies gives the net gravitational acceleration.",
    ],
    limitations: [
      "The lab treats each body as a point mass in a weak gravitational field at speeds well below the speed of light. It omits tides and relativity.",
    ],
    sources: [gravity, relativeMotion],
  },
  {
    id: "circular-speed",
    title: "Circular orbital speed",
    classification: "established-theory",
    beginner:
      "A planet keeps falling toward the Sun as it moves sideways. At just the right sideways speed, the distance between them stays constant in an isolated pair.",
    advanced:
      "For circular motion the relative velocity is perpendicular to the separation vector. Equating the inward acceleration v²/r to G(M + m)/r² gives the starting speed before the lab shifts to the center-of-mass frame.",
    equations: [
      {
        tex: "v_c = \\sqrt{\\frac{G(M+m)}{r}}",
        plain: "v_c = sqrt(G (M + m) / r)",
        meaning:
          "For masses M and m separated by r meters, v_c is their relative circular speed in meters per second. G is the gravitational constant.",
      },
    ],
    established: ["At fixed separation, both masses contribute because both bodies accelerate."],
    limitations: [
      "Additional planets disturb the circle. A speed measured in the center-of-mass frame can differ from the speed relative to the Sun.",
    ],
    sources: [relativeMotion, circular],
  },
  {
    id: "keplers-third-law",
    title: "Kepler’s third law",
    classification: "established-theory",
    beginner:
      "How much longer is a year on a wider orbit? Double the diameter of a planet’s circular orbit around the same star and its year lasts nearly three times as long.",
    advanced:
      "For an isolated Newtonian pair, the square of the period scales with the cube of the semimajor axis at fixed total mass. Doubling that axis multiplies the period by the square root of eight.",
    equations: [
      {
        tex: "T^2 = \\frac{4\\pi^2 a^3}{G(M+m)}",
        plain: "T^2 = 4 pi^2 a^3 / (G (M + m))",
        meaning:
          "T is the period in seconds. The semimajor axis a is half the longest diameter of the relative orbit in meters. M and m are the two masses and G is the gravitational constant.",
      },
    ],
    established: [
      "Ellipses with the same semimajor axis and masses have the same period, even if their shapes differ.",
    ],
    limitations: [
      "On an ellipse, the current distance generally differs from the semimajor axis. Other planets can also change the orbit.",
    ],
    sources: [relativeMotion, elliptical],
  },
  {
    id: "orbital-period",
    title: "Orbital period",
    classification: "established-theory",
    beginner:
      "The orbital period is the time for one full trip around another body. Speed up playback and the trip takes less time on your clock, but the same number of simulated days.",
    advanced:
      "For a circle, divide the circumference by the constant relative speed. To compare this estimate with a run, time successive crossings of the same ray from the Sun in the same direction.",
    equations: [
      {
        tex: "T = \\frac{2\\pi r}{v_c}",
        plain: "T = 2 pi r / v_c",
        meaning:
          "A circle of radius r meters traversed at relative speed v_c in meters per second takes T seconds to complete.",
      },
    ],
    established: [
      "For a circular two-body orbit this gives the same period as Kepler’s third law.",
    ],
    limitations: [
      "The starting circle gives an estimate. Other bodies can shift crossing times, and a sampled view can miss a crossing.",
    ],
    sources: [circular, elliptical],
  },
  {
    id: "escape-speed",
    title: "Escape speed",
    classification: "established-theory",
    beginner:
      "Imagine sending a probe away from a planet and switching off its engine. Escape speed is the minimum speed it needs to get away for good if only the pair’s gravity acts.",
    advanced:
      "At the threshold, the pair’s relative orbital energy is zero when potential energy is defined to vanish at infinity. On an outward escape path, the relative speed approaches zero as the separation grows.",
    equations: [
      {
        tex: "v_{\\mathrm{esc}} = \\sqrt{\\frac{2G(M+m)}{r}}",
        plain: "v_esc = sqrt(2 G (M + m) / r)",
        meaning:
          "For masses M and m separated by r meters, v_esc is the relative escape speed in meters per second. G is the gravitational constant.",
      },
    ],
    established: [
      "At the same separation, escape speed is the circular speed times the square root of two.",
    ],
    limitations: [
      "This threshold assumes a collision-free two-body path. Other bodies can exchange energy with the pair.",
    ],
    sources: [
      relativeMotion,
      {
        title: "Parabolic Trajectories",
        publisher: "Bryan Weber, Orbital Mechanics & Astrodynamics",
        url: "https://orbital-mechanics.space/the-orbit-equation/parabolic-trajectories/",
      },
    ],
  },
  {
    id: "barycenter",
    title: "Barycenter",
    classification: "established-theory",
    beginner:
      "The barycenter is a system’s balance point. Imagine balancing the Sun and Earth on a beam. The support would have to sit much closer to the heavier Sun.",
    advanced:
      "The lab shifts all positions and velocities together so the initial center of mass is at rest at the origin. Subtracting the same velocity from every body leaves all relative velocities unchanged.",
    equations: [
      {
        tex: "\\mathbf{R} = \\frac{\\sum_i m_i \\mathbf{x}_i}{\\sum_i m_i}",
        plain: "R = sum(m_i times x_i) / sum(m_i)",
        meaning:
          "R is the balance point in meters. Weight each position vector x_i by its mass m_i, add the results and divide by the total mass.",
      },
    ],
    established: ["Without an external force, the center of mass moves at constant velocity."],
    limitations: [
      "The view centers the Sun. The simulated barycenter includes only the bodies in this run.",
    ],
    sources: [barycenter, gravity],
  },
];
