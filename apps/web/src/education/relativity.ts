import type { Entry, Source } from "./types";

// TASK-0042 "Black hole up close". Each source below was read on the date given, via the
// web-fetch agent; docs/models/RELATIVITY.md lists the Wikipedia pages verified for the crate.
const read = "2026-12-22";
const wiki = (title: string): Source => ({
  title,
  publisher: "Wikipedia",
  url: `https://en.wikipedia.org/wiki/${title.replaceAll(" ", "_")}`,
  accessed: read,
});

export const gravity2022: Source = {
  title:
    "Mass distribution in the Galactic Center based on interferometric astrometry of multiple stellar orbits (GRAVITY Collaboration 2022, A&A; DOI 10.1051/0004-6361/202142465)",
  publisher: "arXiv:2112.07478",
  url: "https://arxiv.org/abs/2112.07478",
  accessed: read,
};
const nasaAnatomy: Source = {
  title: "Black Hole Anatomy",
  publisher: "NASA Science",
  url: "https://science.nasa.gov/universe/black-holes/anatomy/",
  accessed: read,
};

export const relativity: readonly Entry[] = [
  {
    id: "gravitational-lensing",
    title: "Gravitational lensing and the shadow",
    classification: "established-theory",
    beginner:
      "Light passing a black hole bends towards it. Stars behind it appear pushed outwards, and a source exactly behind it is smeared into a ring, the Einstein ring. Light that comes too close falls in, leaving a dark disc called the shadow.",
    advanced:
      "A ray from far away with impact parameter b (its miss distance if it went straight) is deflected by α(b). Below the critical value b_c = (3√3/2) r_s ≈ 2.6 r_s it spirals in, so the shadow’s radius is b_c, larger than the horizon. Just above b_c rays loop round the photon sphere at 1.5 r_s, which piles thin rings at the shadow’s edge. Far away the deflection tends to 2 r_s / b.",
    equations: [
      {
        tex: "b_c = \\tfrac{3\\sqrt{3}}{2} r_s",
        plain: "b_c = (3 sqrt 3 / 2) r_s",
        meaning: "b_c is the critical impact parameter in meters; r_s is the Schwarzschild radius.",
      },
      {
        tex: "\\alpha \\approx \\frac{2 r_s}{b}",
        plain: "alpha ≈ 2 r_s / b",
        meaning: "Weak-field deflection in radians for impact parameter b much larger than r_s.",
      },
    ],
    established: [
      "The Sun deflects starlight grazing its edge by about 1.75 arcseconds, measured since 1919.",
      "NASA describes the shadow as roughly twice as big as the event horizon; in this model its radius is 2.6 r_s.",
    ],
    limitations: [
      "The lab’s picture assumes a non-rotating, uncharged black hole with no accretion disk, and treats the observer and the background as far away (thin-lens geometry). The background stars are art.",
      "Real black holes rotate, which flattens one side of the shadow; that (Kerr) case is not modelled.",
    ],
    sources: [
      wiki("Einstein ring"),
      wiki("Photon sphere"),
      wiki("Tests of general relativity"),
      nasaAnatomy,
    ],
  },
  {
    id: "gravitational-time-dilation",
    title: "Clocks near a black hole",
    classification: "established-theory",
    beginner:
      "A clock held close to a black hole ticks slower than one far away. At 1.5 times the horizon radius a hovering clock runs at only 58% of the distant rate. Light climbing out loses energy, so it arrives redder.",
    advanced:
      "For a static observer at radius r the proper-time rate is dτ/dt = √(1 − r_s/r), and light sent to infinity is redshifted by z = 1/√(1 − r_s/r) − 1. A clock on a circular orbit also moves, so it runs slower still: √(1 − 1.5 r_s/r). Circular orbits exist only outside the photon sphere (1.5 r_s) and are stable only outside the ISCO (3 r_s).",
    equations: [
      {
        tex: "\\frac{d\\tau}{dt} = \\sqrt{1 - \\frac{r_s}{r}}",
        plain: "dtau/dt = sqrt(1 - r_s / r)",
        meaning: "Rate of a clock hovering at radius r compared with a clock far away.",
      },
      {
        tex: "\\frac{d\\tau}{dt} = \\sqrt{1 - \\frac{3 r_s}{2r}}",
        plain: "dtau/dt = sqrt(1 - 1.5 r_s / r)",
        meaning: "Rate of a clock on a circular orbit at radius r (r above 1.5 r_s).",
      },
    ],
    established: [
      "Clocks on Earth’s surface lose about 0.0219 seconds a year against clocks far from Earth; GPS satellites must correct for this.",
    ],
    limitations: [
      "The rates depend only on r/r_s, so they are the same for every mass. A hovering observer close to the horizon would need an enormous rocket thrust; the formula ignores how it stays there.",
    ],
    sources: [
      wiki("Gravitational time dilation"),
      wiki("Innermost stable circular orbit"),
      wiki("Schwarzschild radius"),
    ],
  },
  {
    id: "spaghettification",
    title: "Tides and spaghettification",
    classification: "established-theory",
    beginner:
      "Your feet, nearer the black hole, are pulled harder than your head. That difference stretches you. Near a small black hole it tears you apart long before the horizon; near a giant one like Sgr A* you could cross the horizon without feeling it.",
    advanced:
      "Across a body of length L at radius r the radial difference in acceleration is about 2GM L / r³. Setting it equal to a tolerable limit gives the spaghettification radius, which grows as M^(1/3), while the horizon grows as M. Above a certain mass the limit is reached only inside the horizon.",
    equations: [
      {
        tex: "\\Delta a = \\frac{2 G M L}{r^3}",
        plain: "Δa = 2 G M L / r^3",
        meaning:
          "Head-to-foot acceleration difference in m/s² for mass M (kg), body length L and radius r (m).",
      },
    ],
    established: [
      "For a stellar black hole tidal forces spaghettify an object before the horizon; for a supermassive one the point lies inside the horizon.",
    ],
    limitations: [
      "The tolerable limit is an assumption you choose, not a measured injury threshold. The body is a thin rod falling straight in; rotation and the body’s own strength are ignored.",
    ],
    sources: [wiki("Spaghettification"), wiki("Schwarzschild radius")],
  },
  {
    id: "sgr-a-star",
    title: "Sagittarius A*",
    classification: "observed",
    beginner:
      "The Milky Way’s central black hole, Sgr A*, has about 4.3 million times the Sun’s mass. Astronomers weighed it by following stars that orbit it every few years.",
    advanced:
      "The GRAVITY Collaboration (2022) fitted the orbits of several stars and found M = 4.30 × 10⁶ M☉ with a precision of about 0.25%, at a distance of about 8.28 kpc. Its Schwarzschild radius is about 0.085 au.",
    established: [
      "Stellar orbits around Sgr A* agree with general relativity around a single point mass.",
    ],
    limitations: [
      "The lab uses the mass only. Sgr A* rotates and is surrounded by hot gas; neither is modelled. The earlier GRAVITY (2019) fit gave 4.15 × 10⁶ M☉ with a different distance.",
    ],
    sources: [gravity2022],
  },
  {
    id: "relativistic-aberration",
    title: "The sky near light speed",
    classification: "established-theory",
    beginner:
      "Fly fast enough and the stars seem to bunch up ahead of you, turn bluer and brighter, while the sky behind you thins out and reddens. Nothing about the stars changes; only your motion does.",
    advanced:
      "Aberration moves a star seen at angle θ in the stars’ rest frame to θ′ with cos θ′ = (cos θ + β)/(1 + β cos θ), so stars side-on at rest appear at arccos β from straight ahead. Light is Doppler shifted by D = 1/(γ(1 − β cos θ′)); a blackbody at temperature T looks like one at D·T, and a point star’s total flux grows by D².",
    equations: [
      {
        tex: "\\gamma = \\frac{1}{\\sqrt{1-\\beta^2}}",
        plain: "gamma = 1 / sqrt(1 - beta^2)",
        meaning: "Lorentz factor for speed β = v/c.",
      },
      {
        tex: "D = \\frac{1}{\\gamma (1 - \\beta \\cos\\theta')}",
        plain: "D = 1 / (gamma (1 - beta cos theta'))",
        meaning:
          "Doppler factor (received over emitted frequency) for a star seen at angle θ′ from the direction of motion.",
      },
    ],
    established: [
      "Straight ahead the Doppler factor is √((1 + β)/(1 − β)); side-on in the observer’s frame it is 1/γ, the transverse redshift.",
    ],
    limitations: [
      "The stars are procedural art at rest; their colours are approximate blackbody colours clamped to 1,000 to 40,000 K, and the view is capped at β = 0.999 because the shader uses 32-bit floats.",
      "Light-travel delays and the stars’ own motions are ignored, and the ship does not accelerate.",
    ],
    sources: [
      wiki("Relativistic aberration"),
      wiki("Relativistic Doppler effect"),
      wiki("Relativistic beaming"),
    ],
  },
];
