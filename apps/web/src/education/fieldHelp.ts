export const fieldHelp = {
  mass: "A more massive body pulls harder on its neighbors at the same distance.",
  radius: "The radius sets the surface used to check for contact, even with enlarged markers.",
  distanceFromSun:
    "Doubling this distance cuts the pull of the body it is measured from to a quarter.",
  speed: "Compare speeds in the same frame to see which body covers more distance per second.",
  period: "A shorter orbital period means more trips around the Sun in the same time.",
  energyDrift: "Growing drift can flag numerical error because total energy should stay constant.",
  position:
    "Position is measured in the lab’s fixed frame, not from the host, so even a star’s position can change as planets pull on it.",
  velocity:
    "Velocity is measured in the lab’s fixed frame, so it can differ from the velocity relative to the host star.",
  momentumDrift:
    "Total momentum should stay at its starting value, so growing drift flags numerical error; a merge keeps it unchanged.",
  angularDrift:
    "Total angular momentum should stay constant, so growing drift flags numerical error or a merge, which drops the pair’s angular momentum about each other.",
  eccentricity:
    "Zero means a circle and values approaching one mean a long, thin ellipse; it is the instant’s two-body estimate around the host.",
  semiMajorAxis:
    "Half the longest diameter of the instant’s two-body ellipse around the host; a wider orbit takes longer to complete.",
  equilibriumTemperature:
    "The temperature a planet would reach balancing absorbed starlight against its own glow, with no atmosphere; Earth’s is about 254 K at its mean distance from the Sun.",
  habitableZone:
    "Whether the planet gets the starlight for liquid surface water under an Earth-like atmosphere; it is not a sign of life.",
  luminosity:
    "Luminosity is the star’s total power output; the present-day Sun emits about 3.8 × 10²⁶ watts.",
  effectiveTemperature:
    "The surface temperature of a blackbody of the same size and power; hotter stars look bluer and cooler stars redder.",
  // TASK-0109 (WALKTHROUGH-0100 M6): the technical label behind each plain mode-bar and legend
  // label. Each keeps the exact term a reader can look up.
  idealizedStart:
    "Technical label: idealized circular orbits with synthetic starting phases. Each planet starts on a flat circle at the semi-major axis of its real orbit (halfway between its nearest and farthest distance from the Sun), and the starting angles are spaced by the golden angle (about 137.5°), not taken from a real date, so the clock counts days from the start instead of showing a date.",
  newtonian:
    "Technical label: Newtonian point masses. Every body pulls on every other body with Newton’s law of gravity, as if all its mass sat at one point, so relativity and tides are left out.",
  builtStart:
    "Technical label: starting states (position and velocity) from the builder, tagged Generated because they are not catalogue data.",
  enhancedMarkers:
    "Technical label: enhanced markers, a visual exaggeration. Bodies are drawn far larger than their true size so you can see them; positions are to scale, and the simulation always uses the true radius.",
  trueScale:
    "Technical label: true scale. Sizes and distances share one scale, so most bodies are smaller than a pixel and get a locator dot.",
  starColour:
    "Technical label: approximate perceived colour from T_eff (effective temperature), treating the star as a blackbody and weighting its light with the CIE 1931 colour-matching functions; the glow around it is art.",
  habitableBand:
    "Computed for an Earth-mass planet: the inner edge is the runaway greenhouse limit and the outer edge the maximum greenhouse limit; it is not a sign of life, and it is only estimated for stars of 2600 to 7200 K.",
  rocheLimit:
    "Inside the Roche limit the host’s tides are stronger than the small body’s own gravity holding it together.",
  lagrangePoints:
    "At these five points a small object keeps the same place relative to the pair; linearly stable means a small nudge does not carry it away, and hollow marks points not stable for this mass ratio.",
  generatedBody:
    "Technical label: generated body. Its values come from a model or the builder, not from a measured catalogue; it is drawn with a diamond marker and a dashed reference circle.",
  frame:
    "Technical label: barycentric inertial frame, origin at the starting barycenter. Positions and speeds are measured from the system’s starting centre of mass, in a frame that does not rotate.",
  osculating:
    "Technical label: osculating elements, simulated. They describe the two-body ellipse around the host that matches this instant’s position and velocity, so they change as other bodies pull.",
} as const;
