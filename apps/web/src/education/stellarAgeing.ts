import { doherty2015, heger2003, hurley2000, sukhbold2016 } from "./sources";
import type { Entry } from "./types";

// Shown by the solar system lab (star age control) and by Life of a star (#/stars-life), so it
// has its own module: the Life of a star page then loads this entry and not the rest of stars.ts
// (TASK-0099). It stays first in `stars`.
export const stellarAgeing: Entry = {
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
};
