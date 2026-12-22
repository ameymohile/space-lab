import {
  asteroidFacts,
  ceresFacts,
  chenKipping2017,
  cometFacts,
  fulton2017,
  gasGiants,
  halley,
  oceanWorlds,
  pitjeva2018,
  planetTypes,
  uranusFacts,
  wong2021,
} from "./sources";
import type { Entry } from "./types";

/** Builder archetypes. The lab’s instances are generated; these entries describe the real classes. */
export const planets: readonly Entry[] = [
  {
    id: "super-earths",
    title: "Super-Earths",
    classification: "observed",
    beginner:
      "A super-Earth is more massive than Earth but smaller than Neptune. Our solar system has none, yet astronomers have found many around other stars. Add one at Earth’s distance and compare its pull on its neighbours with Earth’s.",
    advanced:
      "NASA describes super-Earths as 2 to 10 Earth masses, made of gas, rock or both. Chen and Kipping (2017) found a change in the mass–radius relation near 2 Earth masses, which they link to the divide between rocky and Neptune-like worlds. Planets between 1.5 and 2 Earth radii are comparatively rare, a dip known as the radius gap.",
    established: [
      "A planet’s mass alone does not tell you whether it is rocky or wrapped in a thick gas envelope.",
    ],
    limitations: [
      "The lab’s super-Earth is a generated archetype with a default mass and radius, not a known planet. Only its mass affects the gravity; its radius is used for contact.",
    ],
    sources: [planetTypes, chenKipping2017, fulton2017],
  },
  {
    id: "mini-neptunes",
    title: "Mini-Neptunes",
    classification: "observed",
    beginner:
      "A mini-Neptune is bigger than Earth but smaller than Neptune, with a thick atmosphere of hydrogen and helium. Compare its radius with a super-Earth of similar mass in the inspector.",
    advanced:
      "Mini-Neptunes are thought to have hydrogen- and helium-dominated envelopes around rocky cores. The gas makes them much larger than a rocky planet of the same mass, so their bulk density is lower.",
    established: ["Our solar system has no planet between the sizes of Earth and Neptune."],
    limitations: [
      "The lab’s mini-Neptune is a generated archetype. It has no atmosphere in the simulation, and its envelope cannot be lost to starlight.",
    ],
    sources: [planetTypes, fulton2017, chenKipping2017],
  },
  {
    id: "hot-jupiters",
    title: "Hot Jupiters",
    classification: "observed",
    beginner:
      "A hot Jupiter is a gas giant that orbits extremely close to its star, so it is heated to thousands of degrees. Place one close to a Sun-like star and read its period and equilibrium temperature.",
    advanced:
      "Some hot Jupiters circle their stars in less than a day; TOI-2109b takes about 16 hours. The first planet found around a Sun-like star, 51 Pegasi b in 1995, was one.",
    established: [
      "Hot Jupiters have no counterpart in our solar system, where the gas giants orbit far from the Sun.",
    ],
    limitations: [
      "The lab’s hot Jupiter is a generated archetype on a circular orbit. Tides, atmospheric escape and the planet’s own glow are not modelled.",
    ],
    sources: [gasGiants, planetTypes, wong2021],
  },
  {
    id: "ice-giants",
    title: "Ice giants",
    classification: "observed",
    beginner:
      "Uranus and Neptune are the solar system’s ice giants. Most of their mass is a hot, dense fluid of water, methane and ammonia, not solid ice. Compare an ice giant’s mass and radius with a gas giant’s.",
    advanced:
      "For Uranus, 80% or more of the mass is this fluid of “icy” materials above a small rocky core. The atmosphere is mostly hydrogen and helium with a little methane. Planets of similar size around other stars are called Neptune-like.",
    established: [
      "Astronomers call materials such as water, methane and ammonia “ices” even when they are hot fluids.",
    ],
    limitations: [
      "The lab treats an ice giant as a point mass with a contact radius. Its layers, rings and moons are not modelled.",
    ],
    sources: [uranusFacts, planetTypes],
  },
  {
    id: "ocean-worlds",
    title: "Ocean worlds",
    classification: "hypothetical",
    beginner:
      "An ocean world is a planet or moon with a large amount of liquid water. Several moons in our solar system have oceans under their ice. A planet covered by a deep global ocean has not been confirmed around another star.",
    advanced:
      "Cassini found a global ocean beneath the icy shell of Saturn’s moon Enceladus. Scientists strongly suspect one under Europa’s crust and have evidence for one inside Ganymede. For planets around other stars, water vapour has been detected in some atmospheres, but a global surface ocean remains a hypothesis.",
    established: ["Liquid water can exist beneath an icy shell, not only on a sunlit surface."],
    limitations: [
      "The lab’s ocean world is a generated archetype. The simulation has no water, ice or interior heat. Its equilibrium temperature uses an assumed albedo and cannot show whether an ocean would freeze or boil.",
    ],
    sources: [oceanWorlds, planetTypes],
  },
  {
    id: "asteroids",
    title: "Asteroids",
    classification: "observed",
    beginner:
      "Asteroids are rocky leftovers from the formation of the solar system about 4.6 billion years ago. Most orbit between Mars and Jupiter. Add one and notice that it barely tugs on the planets.",
    advanced:
      "Ceres, the largest object in the main belt, has a radius of about 476 km and holds roughly a third of the belt’s mass (estimates range from about 25% to 40%). It was classed as a dwarf planet in 2006. All asteroids together have less mass than Earth’s Moon.",
    established: [
      "The main belt contains between 1.1 and 1.9 million asteroids larger than 1 kilometer across.",
    ],
    limitations: [
      "The lab’s asteroid is a generated, Ceres-like archetype treated as a sphere. Real small asteroids are often irregular, and the gravity of the belt as a whole is not included.",
    ],
    sources: [asteroidFacts, ceresFacts, pitjeva2018],
  },
  {
    id: "comets",
    title: "Comets",
    classification: "observed",
    beginner:
      "Comets are mostly ice coated with dark organic material. Near the Sun the ice turns to gas and forms a glowing coma and two tails, one of dust and one of ionized gas. Halley’s Comet returns about every 76 years.",
    advanced:
      "Short-period comets take less than 200 years to orbit the Sun and come from the Kuiper Belt beyond Neptune. Long-period comets mostly come from the distant Oort Cloud. Halley’s nucleus is about 15 by 8 km. Its orbit is tilted 18° to Earth’s and runs backward compared with the planets, reaching from inside Venus’s orbit to beyond Neptune’s.",
    established: ["At its 1986 perihelion, Halley came within 0.5871 AU of the Sun."],
    limitations: [
      "The lab places its comet on a circular orbit for now, unlike a real comet’s long, eccentric path. It has no coma, tail or outgassing.",
    ],
    sources: [cometFacts, halley],
  },
];
