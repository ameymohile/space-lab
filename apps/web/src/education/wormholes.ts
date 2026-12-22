import type { Entry, Source } from "./types";

// TASK-0059 "Wormholes (hypothetical)". Bibliographic details were checked on Crossref and arXiv
// via the web-fetch agent on the date below (docs/models/RELATIVITY.md, "Wormholes").
const read = "2026-12-22";

const morrisThorne: Source = {
  title:
    "Wormholes in spacetime and their use for interstellar travel: A tool for teaching general relativity (M. S. Morris & K. S. Thorne, Am. J. Phys. 56, 395–412, 1988)",
  publisher: "American Journal of Physics (DOI 10.1119/1.15620)",
  url: "https://doi.org/10.1119/1.15620",
  accessed: read,
};
const ellis: Source = {
  title: "H. G. Ellis, J. Math. Phys. 14, 104 (1973): the Ellis “drainhole” metric",
  publisher: "Journal of Mathematical Physics (DOI 10.1063/1.1666161)",
  url: "https://doi.org/10.1063/1.1666161",
  accessed: read,
};
const nakajimaAsada: Source = {
  title:
    "Deflection angle of light in an Ellis wormhole geometry (K. Nakajima & H. Asada, Phys. Rev. D 85, 107501, 2012)",
  publisher: "arXiv:1204.3710",
  url: "https://arxiv.org/abs/1204.3710",
  accessed: read,
};
const chetouaniClement: Source = {
  title:
    "Geometrical optics in the Ellis geometry (L. Chetouani & G. Clément, Gen. Relativ. Gravit. 16, 111–119, 1984)",
  publisher: "General Relativity and Gravitation (DOI 10.1007/BF00762440)",
  url: "https://doi.org/10.1007/BF00762440",
  accessed: read,
};
const tsukamoto: Source = {
  title:
    "Can we distinguish between black holes and wormholes by their Einstein-ring systems? (N. Tsukamoto, T. Harada & K. Yajima, Phys. Rev. D 86, 104062, 2012)",
  publisher: "arXiv:1207.0047",
  url: "https://arxiv.org/abs/1207.0047",
  accessed: read,
};

const NOT_REAL =
  "No traversable wormhole has ever been observed, and none is known to exist. Keeping one open needs exotic matter with negative energy density, which has never been observed in the amounts required.";

export const wormholes: readonly Entry[] = [
  {
    id: "ellis-wormhole",
    title: "The Ellis wormhole (hypothetical)",
    classification: "hypothetical",
    beginner:
      "A wormhole is a hypothetical tunnel joining two distant places, or two universes. In the Ellis wormhole space narrows to a smallest sphere, the throat, and then widens again on the other side. It is a solution of Einstein’s equations, but only if the tunnel is filled with exotic matter that nobody has ever found.",
    advanced:
      "The metric is ds² = −c²dt² + dl² + (b₀² + l²) dΩ²: l is the proper distance from the throat (negative on the other side) and spheres at l have areal radius r = √(b₀² + l²), never less than the throat radius b₀. Ellis (1973) and Bronnikov (1973) found it independently; Morris and Thorne (1988) used it as their simplest example of a traversable wormhole. The time part is the same everywhere, so there is no gravitational pull and no time dilation for static observers.",
    equations: [
      {
        tex: "ds^2 = -c^2 dt^2 + dl^2 + (b_0^2 + l^2)\\,d\\Omega^2",
        plain: "ds² = −c² dt² + dl² + (b0² + l²) dΩ²",
        meaning: "b0 is the throat radius in metres; l is the proper distance from the throat.",
      },
      {
        tex: "r = b_0 \\cosh(z / b_0)",
        plain: "r = b0 cosh(z / b0)",
        meaning: "The embedding diagram is a catenoid; z is a drawing aid, not a real dimension.",
      },
    ],
    established: [
      NOT_REAL,
      "What is established is the mathematics: the metric solves Einstein’s equations with a stress–energy that violates the null energy condition (Morris & Thorne 1988).",
    ],
    limitations: [
      "The lab treats the wormhole as fixed and static. Whether such a wormhole is stable, and how it could form, are open questions not modelled here.",
      "The exotic matter that holds it open is not modelled; only the geometry is.",
    ],
    sources: [morrisThorne, ellis],
  },
  {
    id: "wormhole-lensing",
    title: "Light through a wormhole (hypothetical)",
    classification: "hypothetical",
    beginner:
      "Light aimed close enough to the middle of the throat passes through and shows you the sky on the other side. Light that misses by more than the throat radius is bent back towards you, so the throat looks like a disc of another sky ringed by bright, squeezed images.",
    advanced:
      "A light ray keeps its impact parameter b. If |b| < b₀ it crosses the throat; if |b| > b₀ it turns back where b₀² + l² = b². Rays that come back are bent by α = 2K(b₀/b) − π, with K the complete elliptic integral of the first kind (Nakajima & Asada 2012), which tends to (π/4)(b₀/b)² far away (Chetouani & Clément 1984 studied optics in this geometry). The lab integrates the ray numerically, checks it against this closed form, and tabulates it for the shader.",
    equations: [
      {
        tex: "\\alpha = 2K(b_0/b) - \\pi",
        plain: "alpha = 2 K(b0 / b) − pi",
        meaning:
          "Deflection in radians of light with impact parameter b > b0 that stays on this side.",
      },
      {
        tex: "\\alpha \\approx \\frac{\\pi b_0^2}{4 b^2}",
        plain: "alpha ≈ pi b0² / (4 b²)",
        meaning: "Leading term for b much larger than b0.",
      },
    ],
    established: [
      NOT_REAL,
      "Gravitational lensing itself is measured (for example by the Sun and by galaxy clusters); astronomers have proposed using lensing signatures to search for wormholes (Tsukamoto, Harada & Yajima 2012), with no detection.",
    ],
    limitations: [
      "The picture applies the whole bend at once, as for a distant observer; close to the throat it is qualitative.",
      "Both skies are procedural art. Within one millionth of the throat radius of the light ring the rays wind round many times and are drawn black.",
    ],
    sources: [nakajimaAsada, chetouaniClement, tsukamoto],
  },
  {
    id: "wormhole-travel",
    title: "Travelling through a wormhole (hypothetical)",
    classification: "hypothetical",
    beginner:
      "In this idealised wormhole nothing pulls you in, so you coast through at a steady speed, and your head and feet are not pulled apart. But space is curved at the throat, so if you move fast you are stretched from side to side.",
    advanced:
      "Proper distance between l = −L and l = +L is 2L, so the trip takes 2L/v on static clocks (which all agree, since g_tt is constant) and 2L/(γv) for the traveller. A radial geodesic keeps v constant. The radial tidal acceleration is exactly zero for static and radially moving observers. The lateral one is γ²v²b₀²L/r⁴, from the curvature −b₀²/r⁴ of space around the throat; Morris and Thorne used such tidal limits to decide how slowly a traveller must cross.",
    equations: [
      {
        tex: "\\Delta a_{\\perp} = \\gamma^2 v^2 \\frac{b_0^2}{r^4} L",
        plain: "Δa_side = γ² v² b0² L / r⁴",
        meaning: "Side-to-side tidal acceleration in m/s² across a body of length L moving at v.",
      },
    ],
    established: [NOT_REAL],
    limitations: [
      "The traveller is a point-like test body: its own gravity, and the exotic matter it would have to pass through or near, are not modelled.",
      "The speed is held constant; starting and stopping are not part of the trip.",
    ],
    sources: [morrisThorne],
  },
];
