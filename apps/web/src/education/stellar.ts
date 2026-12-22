import {
  doherty2015,
  heger2003,
  hurley2000,
  massiveStarDeaths,
  planck2018,
  smartt2009,
  starFormation,
  stellarLifetimes,
  sukhbold2016,
  tout1996,
} from "./sources";
import type { Entry } from "./types";

// TASK-0048 "Life of a star" (#/stars-life).
export const stellar: readonly Entry[] = [
  {
    id: "star-formation",
    title: "How stars form",
    classification: "approximation",
    beginner:
      "Stars form when a cold, dense part of a gas cloud collapses under its own gravity. The centre heats up as it shrinks, and the young star shines on that gravitational energy until its core is hot enough to fuse hydrogen. From then on it is a main-sequence star.",
    advanced:
      "The Kelvin–Helmholtz time t_KH = GM²/(RL) is the time a star of mass M, radius R and luminosity L could shine on its gravitational energy alone. The page evaluates it with the zero-age R and L from the Tout et al. (1996) fits, so it is an order of magnitude for the pre-main-sequence phase: tens of millions of years for a Sun-like star and much less for massive stars.",
    equations: [
      {
        tex: "t_{KH} = \\frac{G M^2}{R L}",
        plain: "t_KH = G M² / (R L)",
        meaning:
          "Gravitational binding energy (to a factor of order one) divided by the rate the star radiates it.",
      },
    ],
    established: [
      "Stars form in cold, dense molecular clouds, and young stars are surrounded by disks of gas and dust.",
      "More massive stars reach the main sequence faster than lighter ones.",
    ],
    limitations: [
      "The collapse, the protostar and its disk are described, not simulated.",
      "t_KH uses the zero-age radius and luminosity. Real pre-main-sequence stars are larger and change as they contract, so the true time differs by a factor of a few.",
    ],
    sources: [starFormation, tout1996],
  },
  {
    id: "stellar-deaths",
    title: "How stars end: white dwarfs, neutron stars and black holes",
    classification: "approximation",
    beginner:
      "After the main sequence a star swells into a giant. Stars like the Sun shed their outer layers and leave a white dwarf. Much heavier stars collapse and explode as supernovae, leaving a neutron star or a black hole.",
    advanced:
      "The lab chooses the likely remnant of a single, non-rotating star of roughly solar metallicity from its initial mass, using literature ranges rather than sharp thresholds. Around 7–10 solar masses a star may end as either a white dwarf or a neutron star (Smartt 2009; Heger et al. 2003; Doherty et al. 2015). Black holes begin to form somewhere between about 15 and 25 solar masses, and above that explosions and quiet collapses interleave (Sukhbold et al. 2016). In this lab's main-sequence model, only stars heavier than about 0.94 solar masses have lifetimes shorter than the 13.8-billion-year age of the universe (Planck 2018), so lighter stars cannot have reached any of these stages yet.",
    established: [
      "The minimum initial mass that produces a core-collapse supernova is about 8 ± 1 solar masses (Smartt 2009).",
      "Fusing iron releases no energy, so a massive star’s iron core gets no new heat source. Once it grows past about 1.4 solar masses, electron captures and the breakup of iron nuclei remove its pressure support and it collapses in under a second.",
    ],
    limitations: [
      "Nothing after the main sequence is computed: the stages, their order and the remnant are described from the literature.",
      "Rotation, binary companions, metallicity and mass loss move every boundary, and none of them is modelled.",
      "The stage list for white dwarfs describes Sun-like stars. The lightest red dwarfs are expected to evolve differently, but none has had time to do so.",
      "The model covers 0.1–100 solar masses. Pair-instability supernovae of even heavier stars are not included.",
    ],
    sources: [
      hurley2000,
      heger2003,
      smartt2009,
      doherty2015,
      sukhbold2016,
      massiveStarDeaths,
      stellarLifetimes,
      planck2018,
    ],
  },
];
