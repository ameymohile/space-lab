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
      "Real black holes rotate, which flattens one side of the shadow. The lensing image here stays non-rotating; the Spinning black hole section draws the Kerr shadow outline and a ray-traced Kerr image.",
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
      "The GRAVITY Collaboration (2022) fitted the orbits of several stars and found M = 4.30 × 10⁶ M☉ with a precision of about 0.25%. Its Schwarzschild radius is about 0.085 au.",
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
  {
    id: "kerr-black-hole",
    title: "Spinning (Kerr) black holes",
    classification: "established-theory",
    beginner:
      "Real black holes spin. A spinning black hole drags space round with it, so nothing close in can stay still relative to the distant stars. Orbits that go round with the spin can get closer before they become unstable, so a disk feeding a fast-spinning hole reaches deeper and shines more. Seen from the side, its shadow is squashed flat on one side and shifted sideways.",
    advanced:
      "Roy Kerr found the exact vacuum solution in 1963. Its size is set by GM/c² and its spin by a* = Jc/(GM²) below 1. The outer horizon shrinks from 2 to 1 GM/c² as a* goes from 0 to 1, and an inner horizon appears. Outside the horizon lies the ergosphere, out to 2 GM/c² at the equator, where everything must co-rotate. Bardeen, Press and Teukolsky (1972) showed that the prograde ISCO moves in from 6 towards 1 GM/c² while the retrograde one moves out to 9, so the ideal disk efficiency grows from 5.7% to tens of per cent. Frame dragging is measured by the angular velocity ω of observers with zero angular momentum. Prograde photons can orbit closer than retrograde ones, so the shadow edge on the prograde side is pulled in and flattened (Bardeen 1973).",
    equations: [
      {
        tex: "r_\\pm = \\frac{GM}{c^2}\\left(1 \\pm \\sqrt{1 - a_*^2}\\right)",
        plain: "r± = (GM/c²)(1 ± sqrt(1 − a*²))",
        meaning: "Outer (+) and inner (−) horizon radii in Boyer–Lindquist coordinates.",
      },
      {
        tex: "\\eta = 1 - E_{\\mathrm{ISCO}}",
        plain: "efficiency = 1 − E_ISCO",
        meaning:
          "Fraction of rest-mass energy a thin disk radiates; E_ISCO is the specific energy of the innermost stable circular orbit.",
      },
    ],
    established: [
      "The Kerr solution is an exact solution of Einstein's equations for a rotating mass in vacuum (Kerr 1963).",
      "Thorne (1974) found that a hole spun up by a thin disk stops near a* = 0.998, because it captures more of the disk's light that orbits against the spin.",
    ],
    limitations: [
      "Vacuum only for every number: no plasma, jets or charge, and the disk in the image does not change the spacetime. The radiative efficiency is the ideal thin-disk value, not a model of any real disk.",
      "The shadow is for an observer very far away, in units of GM/c². Radii are coordinate values, not proper distances.",
      "The ray-traced image uses a thin, opaque disk on the equator with gas on circular orbits; its colour and brightness law are illustrative, only which pixels hit the disk, the hole or the sky, and the redshift g, are computed. The sky behind is art. Pixels are a few tenths of GM/c², so the thinnest photon rings are not resolved.",
      "Spin stops at 0.998 on this page; the engine accepts any a* below 1.",
    ],
    sources: [
      wiki("Kerr metric"),
      wiki("Frame-dragging"),
      {
        title:
          "Rotating black holes: locally nonrotating frames, energy extraction, and scalar synchrotron radiation (Bardeen, Press & Teukolsky 1972, ApJ 178, 347)",
        publisher: "NASA ADS",
        url: "https://articles.adsabs.harvard.edu/pdf/1972ApJ...178..347B",
      },
      {
        title:
          "Calculating black hole shadows: review of analytical studies (Perlick & Tsupko 2022, Phys. Rep. 947)",
        publisher: "arXiv:2105.07101",
        url: "https://arxiv.org/abs/2105.07101",
      },
      {
        title:
          "Disk-accretion onto a black hole. II. Evolution of the hole (Thorne 1974, ApJ 191, 507)",
        publisher: "NASA ADS",
        url: "https://ui.adsabs.harvard.edu/abs/1974ApJ...191..507T",
      },
    ],
  },
];
