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
      "The lab adds the flux from each star at the planet’s current distance. The Bond albedo A is the fraction reflected back to space (0.3 by default). The planet absorbs the rest and radiates heat over its whole surface, so the redistribution factor f is ¼. The estimate ignores internal heat and the greenhouse effect.",
    equations: [
      {
        tex: "T_{\\mathrm{eq}}^4 = \\frac{f(1-A)}{\\sigma}\\sum_j \\frac{L_j}{4\\pi d_j^2}",
        plain: "T_eq^4 = f (1 - A) / σ × Σ_j [L_j / (4 π d_j²)]",
        meaning:
          "Each star’s luminosity L_j in watts spreads over a sphere of radius d_j, its distance from the planet in meters. The sum gives watts per square meter. σ is the Stefan–Boltzmann constant and T_eq is in kelvins.",
      },
      {
        tex: "T_{\\mathrm{eq}} = T_\\star \\sqrt{\\frac{R_\\star}{d}}\\,\\bigl[f(1-A)\\bigr]^{1/4}",
        plain: "T_eq = T_star sqrt(R_star / d) (f (1 - A))^(1/4)",
        meaning:
          "For one star at distance d, T_star is its effective temperature and R_star is its photospheric (radiating) radius. The displayed radius sets when bodies touch. It can differ from R_star after a merger or a change to the Sun’s mass.",
      },
    ],
    established: [
      "Earth’s black-body temperature, the temperature it would have with no atmosphere but the same albedo, is about 254 K. The observed mean surface temperature is about 288 K. The estimate leaves out the atmosphere and its greenhouse effect, which help explain the gap.",
    ],
    limitations: [
      "The equilibrium temperature is not a surface temperature. It ignores the atmosphere, clouds, oceans, internal heat and day–night or seasonal swings.",
      "If any star’s luminosity is unknown, the lab cannot add up all the starlight. It shows no equilibrium temperature for any body. This can happen when two stars merge into one heavier than 100 solar masses.",
      "A black hole contributes no starlight in this model. The lab can still use the light from other stars. If no luminous star remains, the lab shows no equilibrium temperature.",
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
      "If any star’s luminosity is unknown, the lab cannot identify the brightest star and gives no zone status for any body. Black holes emit no starlight in this model and are excluded.",
    ],
    sources: [kopparapu2014, habitableZone],
  },
];
