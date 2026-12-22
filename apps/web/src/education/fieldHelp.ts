export const fieldHelp = {
  mass: "A more massive body pulls harder on its neighbors at the same distance.",
  radius: "The radius sets the surface used to check for contact, even with enlarged markers.",
  distanceFromSun: "Doubling this distance cuts the Sun’s gravitational pull to a quarter.",
  speed: "Compare speeds in the same frame to see which body covers more distance per second.",
  period: "A shorter orbital period means more trips around the Sun in the same time.",
  energyDrift: "Growing drift can flag numerical error because total energy should stay constant.",
} as const;
