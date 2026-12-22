import {
  barycenter,
  blackHoles,
  closestFlyby,
  exoplanets,
  gravity,
  jupiterFriendOrFoe,
  parameters,
  sunFactSheet,
} from "./sources";
import type { Entry } from "./types";

/**
 * TASK-0044: one entry per "What if?" experiment (design brief, Learning). The experiment card
 * shows these after the run, next to what the simulation measured. All four are hypothetical
 * scenarios run with the lab's Newtonian point-mass model.
 */
export const experiments: readonly Entry[] = [
  {
    id: "what-if-black-hole-sun",
    title: "What if the Sun became a black hole?",
    classification: "hypothetical",
    beginner:
      "Gravity depends on mass and distance, not on what the mass is made of. A black hole with exactly the Sun’s mass pulls on Earth just as the Sun does, so every orbit stays the same. What disappears is sunlight: the lab can no longer compute an equilibrium temperature because no luminous star is left.",
    advanced:
      "Outside a spherical mass, Newtonian gravity acts as if all the mass sat at the centre (the shell theorem), so swapping the Sun for an equal point mass leaves every acceleration unchanged. The contact radius shrinks from the Sun’s 696,000 km to the Schwarzschild radius r_s = 2GM/c², about 2.95 km for one solar mass. The lab records the black hole’s luminosity as unavailable (NaN) and skips it when adding up starlight. With no other star, Earth has no equilibrium temperature estimate.",
    equations: [
      {
        tex: "r_s = \\frac{2GM}{c^2}",
        plain: "r_s = 2 G M / c^2",
        meaning:
          "The Schwarzschild radius in metres for a mass M in kilograms; G is the gravitational constant and c the speed of light. About 2.95 km for the Sun’s mass.",
      },
    ],
    established: [
      "Far from any spherical mass, its gravity depends only on the total mass, so the planets’ orbits would not change.",
      "Without sunlight, Earth would cool. Only its internal heat and the faint cosmic background would remain.",
    ],
    limitations: [
      "The Sun cannot really become a black hole: it has far too little mass and is expected to end as a white dwarf. This is a thought experiment.",
      "The lab uses Newtonian point masses. It shows no accretion glow, Hawking radiation or relativistic effects, and no gradual cooling: the equilibrium temperature simply has no value.",
    ],
    sources: [blackHoles, sunFactSheet, gravity],
  },
  {
    id: "what-if-double-jupiter",
    title: "What if Jupiter had twice its mass?",
    classification: "hypothetical",
    beginner:
      "Jupiter already holds most of the planetary mass in the Solar System. Doubling it does not fling the planets away. Jupiter’s own orbit barely changes, because its year depends mostly on the Sun’s mass. The Sun wobbles twice as far around the shared balance point, and Jupiter tugs harder on Saturn and the others, which shows up slowly as small changes in their orbits.",
    advanced:
      "Kepler’s third law gives P = 2π√(a³ / G(M☉ + m)). Jupiter is about 0.1% of the Sun’s mass, so doubling it changes μ by about 0.1% and the period by a few hundredths of a percent. The Sun–Jupiter barycentre moves about twice as far from the Sun’s centre, from just outside its surface to about two solar radii. The planets’ mutual perturbations scale with Jupiter’s mass, so long-term changes in Saturn’s eccentricity grow, but over the decades a browser run covers they stay small.",
    equations: [
      {
        tex: "P = 2\\pi \\sqrt{\\frac{a^3}{G (M_\\odot + m)}}",
        plain: "P = 2 pi sqrt(a^3 / (G (M_sun + m)))",
        meaning:
          "The orbital period in seconds for a semi-major axis a in metres. The planet’s own mass m adds only a little to the Sun’s.",
      },
    ],
    established: [
      "Newtonian gravity and Kepler’s third law describe how the period depends on the combined mass.",
      "The Sun and Jupiter orbit a common barycentre, which lies just outside the Sun’s surface today.",
    ],
    limitations: [
      "The edit keeps the observed starting positions and velocities, so Jupiter starts on a slightly different orbit rather than one rebuilt for its new mass.",
      "The lab’s Jupiter carries a system mass that includes its moons. A browser run covers decades to centuries, not the millions of years over which giant-planet changes could destabilise orbits.",
    ],
    sources: [parameters, barycenter, gravity],
  },
  {
    id: "what-if-no-jupiter",
    title: "What if Jupiter vanished?",
    classification: "hypothetical",
    beginner:
      "Removing Jupiter does not make the other planets fall into the Sun or fly away. Each planet mostly follows the Sun’s gravity, so the inner planets carry on almost unchanged. Saturn feels the biggest difference, because Jupiter was its strongest neighbour. Some say Jupiter shields Earth from impacts, but studies show its role is mixed: it can also send asteroids towards us.",
    advanced:
      "With Jupiter removed, Saturn’s orbit is no longer perturbed by the Jupiter–Saturn near 5:2 resonance (the ‘great inequality’), and the Sun’s reflex motion shrinks. The inner planets’ secular evolution changes on timescales of tens of thousands of years or more, far beyond a browser run. Horner & Jones (2008) simulated asteroid impact rates on Earth with Jupiter at different masses and found that a giant planet can enhance the rate significantly, so ‘Jupiter the shield’ is not established.",
    established: [
      "Planet orbits are dominated by the Sun’s gravity, so removing one planet leaves the others on nearly the same orbits in the short term.",
      "Whether Jupiter shields Earth from impacts depends on the population of small bodies; for asteroids it can increase the impact rate.",
    ],
    limitations: [
      "The lab has no asteroid or comet populations, so it cannot show any change in impact rates.",
      "A planet cannot actually vanish. Removing it also removes its momentum, which shifts the system’s barycentre at day 0.",
    ],
    sources: [jupiterFriendOrFoe, gravity],
  },
  {
    id: "what-if-rogue-planet",
    title: "What if a rogue planet flew through?",
    classification: "hypothetical",
    beginner:
      "Rogue planets drift between the stars without a sun of their own. This experiment sends one with Jupiter’s mass through the inner Solar System faster than the Sun’s escape speed, so it swings past once on an open, hyperbolic path and leaves. Watch whether it tugs on the inner planets as it goes by. The starting position and speed are illustrative, not a real object.",
    advanced:
      "A body is unbound when its speed relative to the Sun exceeds the local escape speed v_esc = √(2G(M + m)/r): its orbital energy is positive and its path is a hyperbola (e > 1). The lab starts the rogue 5 au out and 2 au to the side, moving at 30 km/s, about 1.65 times the escape speed there. On a two-body hyperbola that would pass about 1.4 au from the Sun, between Earth’s and Mars’s orbits. Close stellar flybys are rare: the closest known, Scholz’s star about 70,000 years ago, stayed about 52,000 au away, and passes within 0.25 pc happen roughly once per 10 million years. No rogue planet is known to have crossed the inner Solar System.",
    equations: [
      {
        tex: "v_{esc} = \\sqrt{\\frac{2 G (M + m)}{r}}",
        plain: "v_esc = sqrt(2 G (M + m) / r)",
        meaning:
          "The escape speed in metres per second at distance r in metres from a mass M. Faster than this, a body is not bound and leaves on a hyperbolic path.",
      },
    ],
    established: [
      "Free-floating planets not bound to any star have been detected.",
      "A body faster than the local escape speed follows an unbound hyperbolic path around the Sun.",
    ],
    limitations: [
      "The rogue’s mass, speed and path are illustrative choices, not a predicted or observed object.",
      "The lab measures orbits only around a host body. Once the rogue is unbound it has no semi-major axis or period, so the card computes its speed against escape speed from the snapshot instead.",
    ],
    sources: [exoplanets, closestFlyby, gravity],
  },
];
