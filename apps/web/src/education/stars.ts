import {
  blackbody,
  blackHoles,
  doherty2015,
  gravity,
  heger2003,
  hurley2000,
  relativeMotion,
  spectralClasses,
  starTypes,
  stellarLifetimes,
  stellarMasses,
  sukhbold2016,
  sunFactSheet,
  tout1996,
} from "./sources";
import type { Entry } from "./types";

export const stars: readonly Entry[] = [
  {
    id: "stellar-ageing",
    title: "Stellar ageing and end states",
    classification: "approximation",
    beginner:
      "Stars change slowly while they fuse hydrogen. Pick a star you added and set its age: an older Sun-like star is brighter and a little larger. The lab also says how such a star is likely to end, as a white dwarf, a neutron star or a black hole.",
    advanced:
      "The age control uses the Hurley, Pols & Tout (2000) formulae for main-sequence luminosity and radius as functions of mass, metallicity (fixed at Z = 0.02) and age. Ages run from 0 to the main-sequence lifetime t_MS, which shrinks steeply with mass. The likely remnant follows literature mass ranges for single stars: below about 7 solar masses a white dwarf, 7–10 either a white dwarf or a neutron star, 10–15 a neutron star, and from 15 a neutron star or a black hole (black holes begin somewhere between 15 and 25).",
    established: [
      "A star of one solar mass spends about 11 billion years on the main sequence in this model; a star of two solar masses about 1.2 billion.",
      "At 4.57 billion years the model gives a Sun-like star 0.956 of today's solar luminosity and 0.985 of its radius, within the paper's stated 5% accuracy.",
    ],
    limitations: [
      "Only the main sequence is modelled. A star never leaves it during a run, and the age does not advance as the run plays: simulated spans of years are negligible next to stellar ages.",
      "Changing a star's age rebuilds the run from day 0. Mass and starting position stay; only luminosity, temperature and radius change.",
      "The end-state boundaries depend on metallicity, rotation, binary companions and mass loss, none of which are modelled. Treat them as ranges, not thresholds.",
      "Outside 0.1–100 solar masses, for example after two massive stars merge, the formulae do not apply and the lab shows no luminosity or lifetime.",
    ],
    sources: [hurley2000, heger2003, doherty2015, sukhbold2016],
  },
  {
    id: "main-sequence",
    title: "Main-sequence stars and the mass–luminosity relation",
    classification: "approximation",
    beginner:
      "A main-sequence star fuses hydrogen into helium in its core, as the Sun does now. Add a heavier star and compare its luminosity with a lighter one. A small increase in mass makes a star much brighter.",
    advanced:
      "A textbook rule says luminosity grows roughly as the fourth power of mass, so doubling the mass gives about 16 times the power. The lab instead uses the Tout et al. (1996) fits, which give zero-age luminosity and radius from mass and metallicity. Effective temperature then follows from the Stefan–Boltzmann law.",
    equations: [
      {
        tex: "\\frac{L}{L_\\odot} \\approx \\left(\\frac{M}{M_\\odot}\\right)^4",
        plain: "L / L_sun ≈ (M / M_sun)^4",
        meaning:
          "A rough rule for luminosity L in solar luminosities from mass M in solar masses. The lab’s fit is more detailed and does not follow a single power.",
      },
    ],
    established: [
      "More massive stars use their fuel much faster. The OpenStax table gives a star of about 16 solar masses roughly 10 million years on the main sequence, against about 9 billion for one of 1.1 solar masses. This lab’s model gives 11.5 million and 7.7 billion years. Published lifetimes differ by up to a few tens of percent between stellar models.",
      "The fits describe a star at zero age, when it starts fusing hydrogen. For one solar mass they give about 0.70 of today’s solar luminosity and 0.89 of today’s radius, which is the young Sun.",
    ],
    limitations: [
      "A new star starts at zero age, so a “Sun-like” star is the young Sun, cooler and dimmer than the present-day Sun option, until you set its age (see Stellar ageing and end states).",
      "Tout et al. report errors under 3% in luminosity and 1.2% in radius at solar metallicity, larger elsewhere. The lab refuses masses outside 0.1–100 solar masses.",
    ],
    sources: [tout1996, stellarMasses, stellarLifetimes, hurley2000, starTypes],
  },
  {
    id: "present-day-sun",
    title: "Present-day Sun",
    classification: "observed",
    beginner:
      "The present-day Sun option uses measured values for today’s Sun instead of a model. Compare it with the Sun-like star from the fit. Today’s Sun is brighter and hotter than the young one.",
    advanced:
      "Its gravitational parameter comes from the JPL ephemeris. Its luminosity, 3.828 × 10²⁶ W, and effective temperature, 5772 K, match the NASA Sun fact sheet.",
    established: ["The Sun is a G2 V star: spectral class G, on the main sequence."],
    limitations: [
      "These values describe the Sun now. They do not change during a run, however long it lasts.",
    ],
    sources: [sunFactSheet, starTypes],
  },
  {
    id: "red-dwarfs",
    title: "Red dwarfs",
    classification: "observed",
    beginner:
      "Red dwarfs are the smallest and coolest main-sequence stars. They are dim, so a planet must orbit close in to receive as much starlight as Earth does. Place a planet around one and compare its equilibrium temperature with the same orbit around the Sun.",
    advanced:
      "A red dwarf is a class M star, roughly 2400–3700 K at the surface. The lab’s red dwarf has 0.2 solar masses, and the zero-age fit gives it about 3300 K. Because luminosity falls steeply with mass, its habitable zone lies much closer in than the Sun’s.",
    established: [
      "Red dwarfs make up around 75% of the stars in the Milky Way.",
      "Red dwarfs burn so slowly that every one ever formed is still on the main sequence: their lifetimes far exceed the age of the universe. In this model a red dwarf of 0.2 solar masses lasts over 900 billion years.",
    ],
    limitations: [
      "The lab treats the star as a steady source of light. Flares and other activity are not modelled.",
      "The equilibrium temperature uses full-globe heat redistribution. A planet that always shows the same face to its star could have a much hotter dayside.",
    ],
    sources: [starTypes, spectralClasses, tout1996, hurley2000],
  },
  {
    id: "f-stars",
    title: "F-type stars",
    classification: "observed",
    beginner:
      "F-type stars are a little hotter, heavier and brighter than the Sun and look yellow-white. Procyon is an example. Add one and see how far out its habitable zone sits.",
    advanced:
      "Class F covers about 6000–7500 K. The lab’s F-type star has 1.4 solar masses, and the zero-age fit gives it about 6700 K. Its higher luminosity moves the habitable zone outward compared with the Sun.",
    established: [
      "In this lab’s model the 1.4-solar-mass F-type star lasts about 3.4 billion years on the main sequence, much less than the Sun’s 11 billion. The OpenStax table gives about 2.7 billion years for a class F0 star of 1.7 solar masses, where the model gives 1.9 billion; the model’s zero-age fit makes a 1.7-solar-mass star about 7900 K, which the lab calls class A.",
    ],
    limitations: [
      "The label is a temperature bin only. The lab gives no subtype or luminosity class.",
    ],
    sources: [spectralClasses, stellarLifetimes, tout1996, hurley2000],
  },
  {
    id: "b-stars",
    title: "B-type stars",
    classification: "observed",
    beginner:
      "B-type stars are hot, massive and blue-white. Rigel and Spica are examples. They use up their core hydrogen far sooner than the Sun.",
    advanced:
      "Class B covers about 10,000–30,000 K. The lab’s B-type star has 8 solar masses, and the zero-age fit gives it about 22,000 K. That is hotter than the 2600–7200 K range of the habitable-zone fit, so the lab reports no habitable-zone status around it.",
    established: [
      "In this lab’s model the 8-solar-mass B-type star lasts about 37 million years on the main sequence. The OpenStax table gives about 10 million years for a class B0 star of 16 solar masses, where the model gives 11.5 million; the model’s zero-age fit makes a 16-solar-mass star about 31,000 K, just inside class O.",
    ],
    limitations: [
      "The lab gives the star a fixed luminosity. It does not model stellar winds, mass loss or the star’s later evolution.",
    ],
    sources: [spectralClasses, stellarLifetimes, tout1996, hurley2000],
  },
  {
    id: "stellar-colour",
    title: "Stellar colour and blackbody light",
    classification: "established-theory",
    beginner:
      "A hotter object glows bluer and a cooler one redder, like a stove ring going from dull red to orange. Stars behave nearly like this ideal glowing object, called a blackbody. Compare the colours of a red dwarf and a B-type star.",
    advanced:
      "Wien’s law says the wavelength where a blackbody emits most strongly is inversely proportional to its temperature. A star’s colour therefore indicates its surface temperature.",
    equations: [
      {
        tex: "\\lambda_{\\max} \\approx \\frac{3 \\times 10^{-3}\\,\\mathrm{m\\,K}}{T}",
        plain: "lambda_max ≈ (3 × 10^-3 m K) / T",
        meaning:
          "lambda_max is the peak wavelength in meters for a blackbody at temperature T in kelvins. Doubling the temperature halves the peak wavelength.",
      },
    ],
    established: ["Both colour and spectral class can be used to estimate a star’s temperature."],
    limitations: [
      "The colour in the view is approximate. Screens, lighting and the renderer’s tone mapping change it, so read the temperature from the inspector, not from the colour.",
      "Real stellar spectra have absorption lines and depart from a perfect blackbody.",
    ],
    sources: [blackbody, spectralClasses],
  },
  {
    id: "spectral-classes",
    title: "Spectral classes",
    classification: "observed",
    beginner:
      "Astronomers sort stars into classes O, B, A, F, G, K and M, from hottest to coolest. The Sun is class G. A memory aid is “Oh Be A Fine Girl, Kiss Me.”",
    advanced:
      "The classes were first defined by the lines in stellar spectra and later put in order of decreasing temperature. Approximate ranges are O above 30,000 K, B 10,000–30,000 K, A 7500–10,000 K, F 6000–7500 K, G 5200–6000 K, K 3700–5200 K and M 2400–3700 K.",
    established: [
      "The lines in a star’s spectrum change with surface temperature, which is what the classes trace.",
    ],
    limitations: [
      "The lab assigns a class from effective temperature alone, with no subtypes or luminosity class. Below 2400 K it gives no class, so the cooler L, T and Y types are not covered.",
    ],
    sources: [spectralClasses],
  },
  {
    id: "black-holes",
    title: "Black holes",
    classification: "approximation",
    beginner:
      "A black hole packs so much mass into so small a space that not even light escapes from inside its event horizon. Far away, its pull is the same as that of a star with the same mass. Swap a star for a black hole of the same mass and the distant orbits barely notice.",
    advanced:
      "The radius of the event horizon is the Schwarzschild radius. It is about 3 km per solar mass, so the lab’s 10-solar-mass black hole has a radius near 29.5 km. The lab uses that radius only as a contact radius and pulls with ordinary Newtonian gravity everywhere outside it.",
    equations: [
      {
        tex: "R_S = \\frac{2GM}{c^2}",
        plain: "R_S = 2 G M / c^2",
        meaning:
          "R_S is the Schwarzschild radius in meters for mass M in kilograms. G is the gravitational constant and c is the speed of light in meters per second.",
      },
    ],
    established: [
      "The gravitational attraction far from a black hole is the same as that of the star that collapsed to form it.",
    ],
    limitations: [
      "The lab treats the black hole as a Newtonian point mass. Relativistic effects such as orbital precession and time dilation near the horizon are not modelled, so close orbits are wrong.",
      "Light bending (gravitational lensing), accretion disks and jets are not simulated. A body that reaches the horizon merges as an ordinary collision.",
    ],
    sources: [blackHoles, gravity],
  },
  {
    id: "binary-stars",
    title: "Binary stars and the barycenter",
    classification: "established-theory",
    beginner:
      "In a binary, two stars orbit a balance point between them, called the barycenter. It sits closer to the heavier star. Add a companion and watch both stars circle that point.",
    advanced:
      "When the lab adds a companion, it gives both stars velocities for a mutual circular orbit about their barycenter. The pair keeps the host’s earlier barycentric velocity. The period depends on the sum of the masses, which is how astronomers weigh binary stars.",
    equations: [
      {
        tex: "T^2 = \\frac{4\\pi^2 a^3}{G(M_1+M_2)}, \\quad r_1 = a\\,\\frac{M_2}{M_1+M_2}",
        plain: "T^2 = 4 pi^2 a^3 / (G (M1 + M2)), and r1 = a M2 / (M1 + M2)",
        meaning:
          "For separation a in meters and masses M1 and M2 in kilograms, T is the orbital period in seconds. r1 is the distance from star 1 to the barycenter.",
      },
    ],
    established: [
      "From a binary’s orbit size and period, astronomers can calculate the sum of the two masses.",
    ],
    limitations: [
      "Planets in a binary can follow complicated paths. The lab’s osculating orbit uses one host at a time and can switch hosts as the planet moves.",
      "Tides and mass transfer between close stars are not modelled.",
    ],
    sources: [stellarMasses, relativeMotion],
  },
];
