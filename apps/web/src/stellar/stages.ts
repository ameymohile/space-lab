// Descriptive content for "Life of a star" (TASK-0048): what happens before and after the main
// sequence. None of this is computed. The remnant is chosen by astro_end_state and the uncertain
// ranges come from astro_end_range, so no mass boundary is written here. Sources are listed in
// docs/models/ASTRO_MODELS.md ("End states") and education/stellar.ts.
import { fmt } from "../relativity/units";
import type { EndCode } from "./worker";

export type Stage = { name: string; text: string };

/** The remnant in words, per contract end-state code. */
export const REMNANT: Record<EndCode, string> = {
  1: "white dwarf",
  2: "white dwarf or neutron star",
  3: "neutron star",
  4: "neutron star or black hole",
};

const SUBGIANT: Stage = {
  name: "Subgiant",
  text: "Hydrogen runs out in the core. Fusion moves to a shell around the helium core, and the star starts to swell and cool at the surface.",
};

const STAGES: Record<EndCode, readonly Stage[]> = {
  1: [
    SUBGIANT,
    {
      name: "Red giant",
      text: "The envelope expands to tens or hundreds of times its main-sequence size while the core contracts and heats.",
    },
    {
      name: "Helium burning",
      text: "The core becomes hot enough to fuse helium into carbon and oxygen. The star settles down for a shorter, calmer phase.",
    },
    {
      name: "Asymptotic giant branch (AGB)",
      text: "Helium and hydrogen burn in two shells around an inert carbon–oxygen core. Strong winds strip the outer layers.",
    },
    {
      name: "Planetary nebula and white dwarf",
      text: "The ejected envelope glows briefly as a planetary nebula. The core is left as a white dwarf, about the size of Earth, that cools for billions of years.",
    },
  ],
  2: [
    SUBGIANT,
    {
      name: "Red giant or supergiant",
      text: "The envelope swells enormously while the core contracts.",
    },
    {
      name: "Helium burning",
      text: "Helium fuses into carbon and oxygen; in these stars carbon can later ignite too, building an oxygen–neon core.",
    },
    {
      name: "Super-AGB",
      text: "A dense oxygen–neon core sits under burning shells and strong winds. Whether the core grows heavy enough to collapse is a race against mass loss.",
    },
    {
      name: "White dwarf or neutron star",
      text: "If winds win, the envelope is lost and an oxygen–neon white dwarf remains. If the core wins, it collapses in an electron-capture supernova and leaves a neutron star.",
    },
  ],
  3: [
    {
      name: "Supergiant",
      text: "Hydrogen runs out in the core after about 13 to 24 million years, depending on the mass (the main-sequence lifetime above), and the star swells into a supergiant.",
    },
    {
      name: "Helium and heavier burning",
      text: "The core fuses helium, then carbon, neon, oxygen and silicon, each stage faster than the last, building layers like an onion around iron.",
    },
    {
      name: "Core collapse",
      text: "Fusing iron releases no energy. Once the iron core passes about 1.4 solar masses, electron captures and the breakup of iron nuclei remove its pressure support, and it collapses in under a second.",
    },
    {
      name: "Supernova and neutron star",
      text: "The rebounding collapse drives a core-collapse supernova. The core is left as a neutron star about 20 km across.",
    },
  ],
  4: [
    {
      name: "Supergiant",
      text: "A short, very luminous life. Strong winds can strip much of the envelope, sometimes exposing the hot core.",
    },
    {
      name: "Helium and heavier burning",
      text: "Successive burning stages build an iron core, as in lighter massive stars.",
    },
    {
      name: "Core collapse",
      text: "The iron core collapses. Whether the explosion succeeds depends on the star's inner structure, not simply its mass.",
    },
    {
      name: "Supernova and neutron star, or a black hole",
      text: "A successful explosion leaves a neutron star. A weak or failed one lets matter fall back, or the star collapses almost quietly, and a black hole forms.",
    },
  ],
};

export const stagesFor = (code: EndCode): readonly Stage[] => STAGES[code];

/** The uncertainty sentence for a code, using the engine's literature ranges (M☉). */
export function uncertainty(code: EndCode, ranges: readonly number[]): string | null {
  const [wdLow = Number.NaN, wdHigh = Number.NaN, bhLow = Number.NaN, bhHigh = Number.NaN] = ranges;
  if (code === 2) {
    return `Uncertain: stars of ${fmt(wdLow)}–${fmt(wdHigh)} M☉ may form either a white dwarf or a neutron star. Published boundaries fall anywhere in this range.`;
  }
  if (code === 4) {
    return `Uncertain: black holes start to form somewhere between ${fmt(bhLow)} and ${fmt(bhHigh)} M☉. Above that, explosions and quiet collapses interleave, and some very massive stars that lose their envelopes still leave neutron stars.`;
  }
  return null;
}

const YEAR_S = 365.25 * 86_400;

/** A duration in readable years: "11 billion years", "37.2 million years", "51,000 years". */
export function fmtYears(s: number, sig = 3): string {
  const yr = s / YEAR_S;
  if (yr >= 1e12) return `${fmt(yr / 1e12, sig)} trillion years`;
  if (yr >= 1e9) return `${fmt(yr / 1e9, sig)} billion years`;
  if (yr >= 1e6) return `${fmt(yr / 1e6, sig)} million years`;
  return `${fmt(yr, sig)} years`;
}

/** The age of the universe in seconds, 13.787 ± 0.020 Gyr (Planck 2018 VI, Table 2, TT,TE,EE+lowE+lensing+BAO). */
export const UNIVERSE_AGE_S = 13.787e9 * YEAR_S;
