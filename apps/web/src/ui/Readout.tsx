import type { Body, Snapshot } from "../model";
import { Sci, Tag } from "./bits";
import { FieldHelp } from "./FieldHelp";
import {
  AU_M,
  distanceBetween,
  fixed,
  isNum,
  norm,
  SYSTEM_MASS_BODIES,
  significant,
} from "./format";

const FRAME = "Barycentric inertial frame, origin at the starting barycenter";

/** Body facts as text, so the experiment works without the 3D view. */
export function Readout({
  body,
  bodies,
  earthKg,
  sunKg,
  epoch,
}: {
  body: Body;
  bodies: readonly Body[];
  earthKg: number | null;
  sunKg: number | null;
  /** True for an epoch preset (observed initial vectors), false for idealized starts. */
  epoch: boolean;
}) {
  const systemMass = epoch && !body.generated && SYSTEM_MASS_BODIES.has(body.name);
  const sun = bodies.find((b) => b.name === "Sun");
  const isSun = body === sun;
  const fromSun = sun && !isSun ? distanceBetween(body.positionM, sun.positionM) : null;
  const edited = !body.generated && isNum(body.catalogMassKg) && body.massKg !== body.catalogMassKg;
  const relative = isSun
    ? { value: sunKg === null ? null : body.massKg / sunKg, unit: "solar masses" }
    : { value: earthKg === null ? null : body.massKg / earthKg, unit: "Earth masses" };

  return (
    <dl className="facts">
      <div className="fact">
        <dt>
          Mass{" "}
          <Tag
            kind={
              body.generated
                ? "Generated"
                : edited
                  ? "Edited starting value"
                  : "Derived from JPL GM and G"
            }
          />
          {systemMass && <Tag kind="System mass" />}
          <FieldHelp field="mass" label="mass" />
        </dt>
        <dd>
          <Sci value={body.massKg} unit="kg" />
          <span className="sub">
            <span className="num">{significant(relative.value, 4, true)}</span> {relative.unit}
          </span>
          {systemMass && (
            <span className="sub">
              System mass: the total for {body.name} and its moons, placed at {body.name}'s center.
            </span>
          )}
          {edited && (
            <span className="sub">
              Catalog: <Sci value={body.catalogMassKg} unit="kg" /> (derived from JPL GM and G)
            </span>
          )}
        </dd>
      </div>

      <div className="fact">
        <dt>
          Radius <Tag kind={body.generated ? "Generated" : "Measured (JPL/NASA)"} />
          <FieldHelp field="radius" label="radius" />
        </dt>
        <dd>
          <span className="num">{fixed(body.radiusM / 1000, 0)}</span> km
          <span className="sub">
            {body.generated
              ? "From Earth's bulk density, so it changes with Nova's mass."
              : "Fixed. Mass edits do not change it."}
          </span>
        </dd>
      </div>

      {!isSun && (
        <div className="fact">
          <dt>
            {epoch ? "Starting distance from the Sun" : "Starting orbit radius"}{" "}
            <Tag kind={epoch && !body.generated ? "Observed (JPL Horizons)" : "Idealized"} />
            <FieldHelp field="distanceFromSun" label="starting orbit radius" />
          </dt>
          <dd>
            <span className="num">{fixed(body.orbitM / AU_M, 4)}</span> AU
            <span className="sub">
              <span className="num">{fixed(body.orbitM / 1000, 0)}</span> km.{" "}
              {body.generated
                ? "Chosen when Nova was added, on an idealized circular orbit."
                : epoch
                  ? "At the epoch, from JPL Horizons state vectors."
                  : "Catalog semi-major axis, used as a circular orbit."}
            </span>
          </dd>
        </div>
      )}

      {!isSun && (
        <div className="fact">
          <dt>
            Distance from the Sun now <Tag kind="Simulated" />
            <FieldHelp field="distanceFromSun" label="distance from the Sun" />
          </dt>
          <dd>
            <span className="num">{fixed(isNum(fromSun) ? fromSun / AU_M : null, 4)}</span> AU
            <span className="sub">
              <span className="num">{fixed(isNum(fromSun) ? fromSun / 1000 : null, 0)}</span> km,
              center to center
            </span>
          </dd>
        </div>
      )}

      <div className="fact">
        <dt>
          Speed <Tag kind="Simulated" />
          <FieldHelp field="speed" label="speed" />
        </dt>
        <dd>
          <span className="num">{fixed(norm(body.velocityMS) / 1000, 3)}</span> km/s
          <span className="sub">{FRAME}</span>
        </dd>
      </div>

      <div className="fact">
        <dt>
          Position <Tag kind="Simulated" />
        </dt>
        <dd>
          <Vector values={body.positionM} scale={1 / AU_M} digits={5} unit="AU" />
          <span className="sub">
            Distance from origin{" "}
            <span className="num">{fixed(norm(body.positionM) / AU_M, 5)}</span> AU. {FRAME}.
          </span>
        </dd>
      </div>

      <div className="fact">
        <dt>
          Velocity <Tag kind="Simulated" />
        </dt>
        <dd>
          <Vector values={body.velocityMS} scale={1 / 1000} digits={3} unit="km/s" />
          <span className="sub">{FRAME}.</span>
        </dd>
      </div>
    </dl>
  );
}

function Vector({
  values,
  scale,
  digits,
  unit,
}: {
  values: readonly [number, number, number];
  scale: number;
  digits: number;
  unit: string;
}) {
  return (
    <span className="vector">
      {(["x", "y", "z"] as const).map((axis, i) => (
        <span key={axis} className="vector-row">
          <span className="axis">{axis}</span>
          <span className="num">{fixed(isNum(values[i]) ? values[i] * scale : null, digits)}</span>{" "}
          {unit}
        </span>
      ))}
    </span>
  );
}

/** Conservation diagnostics. These check the numerical method; they are not measurements. */
export function Diagnostics({ snapshot }: { snapshot: Snapshot | null }) {
  return (
    <details className="diagnostics">
      <summary>Advanced diagnostics</summary>
      <p className="hint">
        <Tag kind="Numerical check" /> Small values mean the integrator is conserving what exact
        Newtonian gravity conserves. Compared within this run only, from day 0.
      </p>
      <dl className="facts">
        <div className="fact">
          <dt>
            Energy drift <FieldHelp field="energyDrift" label="energy drift" />
          </dt>
          <dd>
            <Sci value={snapshot?.energyDrift} />
            <span className="sub">
              (E − E₀) / |E₀|. E is kinetic plus gravitational potential energy.
            </span>
          </dd>
        </div>
        <div className="fact">
          <dt>Momentum drift</dt>
          <dd>
            <Sci value={snapshot?.momentumDrift} />
            <span className="sub">
              |P − P₀| / Σ mᵢ|vᵢ|₀. P is total linear momentum, which starts near zero in this
              frame, so it is scaled by the starting sum of momentum magnitudes.
            </span>
          </dd>
        </div>
        <div className="fact">
          <dt>Angular momentum drift</dt>
          <dd>
            <Sci value={snapshot?.angularDrift} />
            <span className="sub">
              |L − L₀| / |L₀|. L is total angular momentum about the origin.
            </span>
          </dd>
        </div>
      </dl>
    </details>
  );
}
