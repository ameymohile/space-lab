import { nasaMilkyWayAndromeda, sawala2025, toomre1972, vanDerMarel2012 } from "./sources";
import type { Entry } from "./types";

// TASK-0058 "Galaxy collisions" (#/galaxies).
export const galaxy: readonly Entry[] = [
  {
    id: "galaxy-encounters",
    title: "Galaxy encounters, tidal tails and bridges",
    classification: "approximation",
    beginner:
      "When two galaxies pass close to each other, each pulls harder on the near side of the other than on the far side. Stars on the near and far sides are flung out into long curved streams called tidal tails and bridges. Disks that spin the same way as the encounter (prograde) are torn apart far more than disks that spin against it (retrograde).",
    advanced:
      "This page uses the restricted three-body method of Toomre & Toomre (1972). The two galaxies are point masses that orbit each other under Newtonian gravity, softened at short range (Plummer softening ε). Each carries a disk of massless test particles that starts on circular orbits and then feels both point masses but not the other particles. In a prograde encounter the stars' orbital motion stays in step with the passing galaxy's pull for longer, a near-resonance that makes the tails. The page counts a star as tidal debris when it is more than two disk radii from its own galaxy's centre, a simple threshold chosen for this page, not a standard definition.",
    equations: [
      {
        tex: "\\ddot{\\mathbf r} = -\\sum_{g=1}^{2} \\frac{G M_g (\\mathbf r - \\mathbf R_g)}{(|\\mathbf r - \\mathbf R_g|^2 + \\varepsilon^2)^{3/2}}",
        plain: "a = −Σ G M_g (r − R_g) / (|r − R_g|² + ε²)^(3/2)",
        meaning:
          "The acceleration of a test star at r from the two galaxy centres R_g with masses M_g, softened by ε.",
      },
    ],
    established: [
      "Toomre & Toomre (1972) showed that close prograde passages of two disk galaxies produce tails and bridges like those seen in interacting pairs such as the Antennae and the Mice.",
      "Gravity alone, with no gas physics, explains the shapes of many tidal tails.",
    ],
    limitations: [
      "The stars do not attract each other and there is no gas, so there is no star formation and no bar or spiral structure from self-gravity.",
      "The galaxies are point masses with no dark-matter halos. Nothing removes orbital energy (no dynamical friction), so they never merge: they pass and separate again, or return on a bound orbit.",
      "The time of the first pericentre is a two-body (Kepler) prediction from the starting separation. Softening shifts the true pericentre slightly.",
    ],
    sources: [toomre1972],
  },
  {
    id: "milky-way-andromeda",
    title: "The Milky Way and Andromeda",
    classification: "approximation",
    beginner:
      "The Andromeda galaxy (M31), about 2.5 million light-years away, is moving towards the Milky Way at about 250,000 miles per hour. Hubble measurements from 2012 suggested a close pass in about 4 billion years and a merger about 2 billion years later. A 2025 study that also included M33 and the Large Magellanic Cloud found roughly even odds of a merger within the next 10 billion years. The outcome depends on Andromeda’s sideways motion, which is still uncertain.",
    advanced:
      "Van der Marel et al. (2012) combined Hubble proper motions with the measured approach speed and ran many orbit calculations, varying the masses within their uncertainties. They find a first pericentre 3.87 (+0.42 / −0.32) Gyr from now and a merger 5.86 (+1.61 / −0.72) Gyr from now, with a 41% chance that the first pericentre is closer than 25 kpc, a direct hit. The preset on this page is schematic: two point masses of 10¹² M☉ each on a two-body orbit with a 20 kpc pericentre and eccentricity 0.98, chosen so the first pericentre from today's separation comes out at about 4 Gyr. It shows the kind of tails a first passage makes, not the measured orbit.",
    established: [
      "M31 is approaching the Milky Way (it is one of the few galaxies with a blueshift), and Hubble proper motions show its sideways motion is small.",
      "Van der Marel et al. (2012) predict a first pericentre in about 3.9 Gyr and a merger in about 5.9 Gyr.",
      "Sawala et al. (2025) used newer Gaia and Hubble data and added M33 and the Large Magellanic Cloud. They find close to a 50% chance that the two galaxies do not merge within the next 10 Gyr: M33 makes a merger more likely, the Large Magellanic Cloud less likely.",
    ],
    limitations: [
      "The preset is schematic: its masses, pericentre and eccentricity are round values chosen to give a first passage in about 4 Gyr, not fitted to the measurements.",
      "M33, the Large Magellanic Cloud and the extended dark-matter halos, all of which matter for the real outcome, are left out.",
      "This model cannot show the merger: without halos there is no dynamical friction.",
    ],
    sources: [vanDerMarel2012, sawala2025, nasaMilkyWayAndromeda],
  },
];
