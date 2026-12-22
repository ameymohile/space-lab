export type Vec3 = readonly [number, number, number];
export type Body = Readonly<{
  name: string;
  massKg: number;
  radiusM: number;
  positionM: Vec3;
  velocityMS: Vec3;
  orbitM: number; // starting distance from Sun, for reference guides
}>;
export type Snapshot = Readonly<{
  bodies: readonly Body[];
  elapsedS: number;
  energyDrift: number;
  momentumDrift: number;
  angularDrift: number;
}>;
export type ViewportProps = {
  snapshot: Snapshot;
  selected: number;
  onSelect: (index: number) => void;
  trueScale: boolean;
  guides: boolean;
};
