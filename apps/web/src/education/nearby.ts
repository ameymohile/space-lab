import { spectralClasses } from "./sources";
import type { Entry, Source } from "./types";

const gaiaArchive: Source = {
  title: "Gaia Archive (Gaia DR3)",
  publisher: "ESA/Gaia/DPAC",
  url: "https://gea.esac.esa.int/archive/",
  accessed: "2026-12-22",
};

/** TASK-0046: the Nearby stars page. */
export const nearby: readonly Entry[] = [
  {
    id: "nearby-stars",
    title: "Nearby stars and parallax",
    classification: "observed",
    beginner:
      "As Earth goes round the Sun, a nearby star seems to shift a tiny amount against far more distant stars. That shift, the parallax, gives the distance. The Nearby stars page shows the star systems listed in our index within 5 parsecs, about 16 light-years (see “Sources, licences and what was checked”, the page’s provenance), and, when the build includes it, about 5,300 Gaia DR3 stars out to 25 parsecs.",
    advanced:
      "Distance in parsecs is 1000 divided by the parallax in milliarcseconds. One parsec is 648000/π astronomical units, about 3.26 light-years. The page turns right ascension, declination and parallax into a position on ICRS axes centred on the Sun, and carries the parallax error into a distance error to first order.",
    equations: [
      {
        tex: "d\\,[\\mathrm{pc}] = \\frac{1000}{\\varpi\\,[\\mathrm{mas}]},\\quad \\sigma_d = d\\,\\frac{\\sigma_\\varpi}{\\varpi}",
        plain: "d [pc] = 1000 / parallax [mas]; σ_d = d · σ_parallax / parallax",
        meaning:
          "Distance from parallax, and its one-sigma uncertainty when the parallax error is small.",
      },
    ],
    established: [
      "Proxima Centauri's Gaia DR3 parallax of 768.07 mas puts it 1.302 parsecs (4.25 light-years) away.",
      "Most stars within 5 parsecs are red dwarfs of class M; several neighbours are brown dwarfs of classes L, T and Y.",
    ],
    limitations: [
      "Positions are J2000 coordinates and do not move with time on the page, although nearby stars drift by up to about 10 arcseconds a year.",
      "Map colours are approximate, from the class letter only, and marker sizes do not show real radii.",
      "Some rows take their parallax from papers that were cited but not read; the page marks those rows unverified.",
      "Three rows (Sirius A, 61 Cygni A and GJ 1245 A) carry their companion's Gaia DR3 parallax, which the system shares; an erratum of 2026-12-22 corrected their labels after a photometric check showed the Gaia source was the companion.",
      "Distances in the 25 pc Gaia catalogue are 1000 / parallax with no bias correction; with parallax errors up to 10% that simple inverse is slightly biased, and the first-order error bar understates the spread.",
    ],
    sources: [gaiaArchive, spectralClasses],
  },
];
