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
} as const;
