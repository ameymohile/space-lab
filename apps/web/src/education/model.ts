import { gravity, radii } from "./sources";
import type { Entry } from "./types";

export const model: readonly Entry[] = [
  {
    id: "velocity-verlet",
    title: "Velocity Verlet integrator",
    classification: "approximation",
    beginner:
      "The lab estimates an orbit one hour at a time. It uses gravity at the start to estimate each body’s motion for the hour, then uses gravity at the new positions to finish updating velocities.",
    advanced:
      "Each step applies two half kicks around a full drift. The method is second order. Over a fixed interval of smooth motion, halving a sufficiently small step typically cuts the leading error by a factor of four.",
    equations: [
      {
        tex: "u = v + \\tfrac{h}{2} a(x), \\quad x' = x + h u, \\quad v' = u + \\tfrac{h}{2} a(x')",
        plain: "u = v + h a(x) / 2, then x' = x + h u, then v' = u + h a(x') / 2",
        meaning:
          "For step h in seconds, update velocity v to half-step velocity u. Advance position x to x', recompute acceleration a from all new positions and finish with velocity v'.",
      },
    ],
    established: [
      "Playback rate changes how many steps the lab takes per real second. Each step spans the same amount of simulated time.",
    ],
    limitations: [
      "This error scaling assumes time discretization dominates roundoff. The lab can pause before a close pass that the step cannot resolve.",
    ],
    sources: [
      {
        title: "Symplectic Methods for ODEs",
        publisher: "University of Illinois Urbana-Champaign",
        url: "https://heath.cs.illinois.edu/iem/ode/symplectic/",
      },
      {
        title: "How a timestep works",
        publisher: "LAMMPS documentation",
        url: "https://docs.lammps.org/Developer_flow.html",
      },
    ],
  },
  {
    id: "conservation",
    title: "Conservation checks",
    classification: "approximation",
    beginner:
      "Planets trade energy and momentum as they pull on each other. The system totals should stay steady. Drift shows how much the calculation has changed them since the run began.",
    advanced:
      "The lab tracks mechanical energy E (kinetic plus pair potential), linear momentum P (sum of mass times velocity) and angular momentum L (sum of position crossed with momentum about the fixed origin). Each restart sets new baselines.",
    equations: [
      {
        tex: "d_E = \\frac{E-E_0}{|E_0|}",
        plain: "energy drift = (E - E_0) / abs(E_0)",
        meaning:
          "Divide the signed energy change by the magnitude of the initial energy. Positive drift means the computed total increased, even if both energies are negative.",
      },
      {
        tex: "d_P = \\frac{\\lVert P-P_0 \\rVert}{\\sum_i m_i \\lVert v_{i,0} \\rVert}",
        plain: "momentum drift = norm(P - P_0) / sum(m_i times initial speed_i)",
        meaning:
          "The initial total momentum is nearly zero. Scale the length of the change vector by the sum of each mass times its initial speed to avoid dividing by that tiny total.",
      },
      {
        tex: "d_L = \\frac{\\lVert L-L_0 \\rVert}{\\lVert L_0 \\rVert}",
        plain: "angular momentum drift = norm(L - L_0) / norm(L_0)",
        meaning:
          "Divide the length of the angular momentum change vector by the initial vector length. This detects changes in direction as well as magnitude.",
      },
    ],
    established: [
      "In exact Newtonian motion all three totals are conserved for this isolated system.",
    ],
    limitations: [
      "Small drifts can coexist with a planet arriving early or late. These dimensionless checks cannot bound position error.",
    ],
    sources: [gravity],
  },
  {
    id: "synthetic-phases",
    title: "Synthetic starting phases",
    classification: "generated",
    beginner:
      "A planet’s phase here means where it starts around its circle. The lab spaces the planets around the Sun using a repeatable rule. The clock starts at zero with no calendar date.",
    advanced:
      "Starting from the positive x-axis, the lab advances by about 2.4 radians for each successive planet in the starting order. All planets begin in the same plane moving counterclockwise as seen from the positive z-axis.",
    established: [
      "A distance alone leaves the starting direction unknown. Predicting a real alignment requires positions for a specified time.",
    ],
    limitations: [
      "The starting angles are invented. Use a dated table of positions, called an ephemeris, to study a real alignment.",
    ],
    sources: [
      {
        title: "Approximate Positions of the Planets",
        publisher: "NASA/JPL Solar System Dynamics",
        url: "https://ssd.jpl.nasa.gov/planets/approx_pos.html",
      },
    ],
  },
  {
    id: "scale",
    title: "True scale and enhanced markers",
    classification: "artistic",
    beginner:
      "At true scale, a planet can be smaller than a pixel. Pause and switch to enhanced markers to find it. Its radius and distance readings stay the same.",
    advanced:
      "True scale uses the same conversion for physical radii and distances before projection. Enhanced mode assigns display sizes separately. In both views the tilted orbital plane can make a circular guide look elliptical.",
    established: [
      "Planetary radii describe physical size. A reference circle marks a starting distance from the Sun.",
    ],
    limitations: [
      "Marker overlap cannot establish contact. Use the inspector for size comparisons and the named picker for tiny bodies.",
    ],
    sources: [radii],
  },
  {
    id: "habitable-zone",
    title: "Habitable zone (future model)",
    classification: "approximation",
    beginner:
      "The habitable zone is the range of distances from a star where a planet with a suitable atmosphere could have liquid water on its surface. The lab does not calculate this zone yet.",
    advanced:
      "A more luminous star can deliver the same power per unit area at a greater distance. Estimating the zone’s edges also requires assumptions about how much light a planet reflects and how its atmosphere retains heat.",
    established: ["Surface conditions depend on both incoming starlight and the atmosphere."],
    limitations: [
      "Being in the zone cannot establish that water or life exists. The gravity model gives no climate or habitability rating, even after a change to the Sun’s mass.",
    ],
    sources: [
      {
        title: "The Habitable Zone",
        publisher: "NASA Science",
        url: "https://science.nasa.gov/exoplanets/habitable-zone/",
      },
    ],
  },
];
