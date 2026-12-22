import {
  barycenter,
  circular,
  elliptical,
  gravity,
  parameters,
  radii,
  relativeMotion,
} from "./sources";
import type { Entry } from "./types";

export const bodies: readonly Entry[] = [
  {
    id: "sun",
    title: "Sun",
    classification: "observed",
    beginner:
      "The Sun is our star. Its gravity bends the planets’ paths into orbits. Increase its mass and restart. How do the planets’ starting speeds change?",
    advanced:
      "At fixed separation, the circular speed of a planet relative to the Sun scales with the square root of their combined mass. A mass edit recalculates the starting speeds, so it cannot show a sudden change in gravity mid-orbit.",
    established: [
      "The Sun dominates the mass of the solar system. Each planet also pulls on the Sun.",
    ],
    limitations: [
      "The view follows the Sun. Its position can still change in the simulation frame.",
    ],
    sources: [
      { title: "Sun Facts", publisher: "NASA Science", url: "https://science.nasa.gov/sun/facts/" },
      barycenter,
      relativeMotion,
      circular,
    ],
  },
  {
    id: "mercury",
    title: "Mercury",
    classification: "observed",
    beginner:
      "Mercury is the closest planet to the Sun. Compare its starting speed with Earth’s. Mercury has a shorter path to travel and covers it faster.",
    advanced:
      "Mercury’s real orbit is noticeably elliptical. As it approaches the Sun, gravitational potential energy turns into kinetic energy. Its speed peaks at perihelion, the closest point.",
    established: ["Mercury has the shortest year of the solar system’s planets."],
    limitations: [
      "The lab starts Mercury at its reference distance with circular speed. This omits the real orbit’s large variation in speed.",
    ],
    sources: [
      {
        title: "Mercury Facts",
        publisher: "NASA Science",
        url: "https://science.nasa.gov/mercury/facts/",
      },
      elliptical,
    ],
  },
  {
    id: "venus",
    title: "Venus",
    classification: "observed",
    beginner:
      "Venus is nearly as large as Earth but travels closer to the Sun. Compare their radii and their years. Why does Venus finish an orbit sooner?",
    advanced:
      "For a circular orbit, the center-to-center distance and the sum of the masses set the period. The physical radius of Venus matters for contact checks, but it drops out of the point-mass force law.",
    established: [
      "Venus has a thick atmosphere that traps heat and makes its surface hotter than Mercury’s.",
    ],
    limitations: [
      "The lab models gravity only. Solar distance alone cannot tell you the surface temperature.",
    ],
    sources: [
      {
        title: "Venus Facts",
        publisher: "NASA Science",
        url: "https://science.nasa.gov/venus/venus-facts/",
      },
      radii,
      gravity,
      circular,
    ],
  },
  {
    id: "earth",
    title: "Earth",
    classification: "observed",
    beginner:
      "One trip around the Sun gives Earth its year. Use Earth as a clock and compare how far Mercury and Mars travel around the Sun during one Earth orbit.",
    advanced:
      "JPL lists Earth’s gravitational parameter, GM. The lab divides GM by the gravitational constant G to estimate mass in kilograms. This conversion inherits uncertainty in G.",
    established: [
      "Earth spins on its axis while it orbits. A day measures rotation and a year measures revolution.",
    ],
    limitations: [
      "Earth does not spin in the lab. The Inner System preset also leaves out the Moon, and its time starts at zero with no date. The Solar System preset includes the Moon and starts at 1 January 2026 TDB.",
    ],
    sources: [
      {
        title: "Earth Facts",
        publisher: "NASA Science",
        url: "https://science.nasa.gov/earth/facts/",
      },
      parameters,
    ],
  },
  {
    id: "mars",
    title: "Mars",
    classification: "observed",
    beginner:
      "Mars orbits farther from the Sun than Earth does. Its path is longer and its average orbital speed is lower. Both effects lengthen its year.",
    advanced:
      "Compare the starting distances of Mars and Earth. Since the Sun outweighs both planets, raising the distance ratio to the power 3/2 gives a close estimate of their period ratio in the circular model.",
    established: [
      "A Martian day is close in length to an Earth day, even though the Martian year is much longer.",
    ],
    limitations: [
      "The real orbit is elliptical. A reference circle shows only the starting distance.",
    ],
    sources: [
      {
        title: "Mars Facts",
        publisher: "NASA Science",
        url: "https://science.nasa.gov/mars/facts/",
      },
      radii,
      parameters,
      elliptical,
    ],
  },
  {
    id: "nova",
    title: "Nova",
    classification: "generated",
    beginner:
      "Nova is a planet you create. Try the same mass at two starting distances. Predict which Nova will start faster before you compare the runs.",
    advanced:
      "The lab chooses a sideways velocity for a circular Sun–Nova pair. Once time advances, every other body also pulls on Nova, and Nova pulls back. Close passes can change both paths.",
    established: ["At fixed masses, the closer circular orbit requires a higher relative speed."],
    limitations: [
      "Nova has no observed counterpart. The lab allows one added planet and can halt before a close encounter.",
    ],
    sources: [relativeMotion, circular, gravity],
  },
];
