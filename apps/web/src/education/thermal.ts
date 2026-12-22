import { earthFactSheet, factSheetNotes, habitableZone, kopparapu2014 } from "./sources";
import type { Entry } from "./types";

export const thermal: readonly Entry[] = [
  {
    id: "equilibrium-temperature",
    title: "Equilibrium temperature",
    classification: "approximation",
    beginner:
      "A planet warms until it gives off as much heat as it absorbs from starlight. The temperature where these balance is the equilibrium temperature. Move a planet twice as far out and see how much it cools.",
    advanced:
      "The estimate treats the planet as a blackbody with no internal heat and no greenhouse effect. The albedo A is the fraction of starlight reflected. The factor f is ¼ when the whole globe re-radiates the heat, as for a fast-spinning planet, and ½ if only the dayside does. The lab sums the light of every star at the current distances, with f = ¼ and the template’s albedo (0.3 by default).",
    equations: [
      {
        tex: "T_{\\mathrm{eq}} = T_\\star \\sqrt{\\frac{R_\\star}{a}}\\,\\bigl[f(1-A)\\bigr]^{1/4}",
        plain: "T_eq = T_star sqrt(R_star / a) (f (1 - A))^(1/4)",
        meaning:
          "T_star is the star’s effective temperature in kelvins, R_star its radius and a the planet’s distance, both in meters. A is the albedo and f the redistribution factor. Doubling the distance lowers T_eq by a factor of the square root of two.",
      },
    ],
    established: [
      "Earth’s black-body temperature, the temperature it would have with no atmosphere but the same albedo, is about 254 K. The observed mean surface temperature is about 288 K. The estimate leaves out the atmosphere and its greenhouse effect, which help explain the gap.",
    ],
    limitations: [
      "The equilibrium temperature is not a surface temperature. It ignores the atmosphere, clouds, oceans, internal heat and day–night or seasonal swings.",
      "The lab uses the current distance, not an average over an eccentric orbit, and a fixed albedo that does not respond to ice or clouds.",
    ],
    sources: [factSheetNotes, earthFactSheet],
  },
  {
    id: "habitable-zone",
    title: "Habitable zone",
    classification: "approximation",
    beginner:
      "The habitable zone is the range of distances from a star where a planet with a suitable atmosphere could keep liquid water on its surface. Move a planet inward and outward and watch its status change between too hot, within and too cold.",
    advanced:
      "The lab uses the conservative limits of Kopparapu et al. (2014) for an Earth-mass planet. The inner edge is the runaway greenhouse limit and the outer edge the maximum greenhouse limit of a carbon dioxide atmosphere. The edges come from the starlight flux, so a brighter star pushes them outward. For the present Sun they fall at about 0.95 and 1.68 au.",
    equations: [
      {
        tex: "d = \\sqrt{\\frac{L/L_\\odot}{S_{\\mathrm{eff}}}}\\ \\mathrm{au}",
        plain: "d = sqrt((L / L_sun) / S_eff) au",
        meaning:
          "d is the edge distance in astronomical units for a star of luminosity L. S_eff is the starlight flux at that edge relative to what Earth receives, a fitted function of the star’s effective temperature.",
      },
    ],
    established: [
      "Surface conditions depend on both incoming starlight and the atmosphere, so distance alone cannot set a planet’s climate.",
    ],
    limitations: [
      "Being in the zone does not mean a planet has water or life. The limits come from one-dimensional, cloud-free models of an Earth-like atmosphere.",
      "The fit covers stars of 2600–7200 K, so the lab gives no status outside that range or for stars themselves. In a multiple system it judges only the brightest star’s zone.",
    ],
    sources: [kopparapu2014, habitableZone],
  },
];
