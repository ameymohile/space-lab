import type { ReactNode } from "react";
import { kopparapu2014 } from "../education/sources";
import type { Body, Snapshot } from "../model";
import { Sci, Tag } from "./bits";
import { FieldHelp } from "./FieldHelp";
import {
  AU_M,
  distanceBetween,
  fixed,
  isNum,
  norm,
  SECONDS_PER_DAY,
  SYSTEM_MASS_BODIES,
  significant,
  stepText,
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
        {/* TASK-0047 (worker-v1.7): the external step the latest steps used. */}
        <div className="fact">
          <dt>Step size</dt>
          <dd>
            <span className="num">{snapshot ? stepText(snapshot.stepS) : "—"}</span>
            <span className="sub">
              {snapshot && snapshot.stepS > 3600
                ? "Larger steps: energy drift grows; see the energy drift above. Close passes are still split into smaller substeps."
                : "One hour per velocity Verlet step, split into substeps only for close passes."}
            </span>
          </dd>
        </div>
      </dl>
    </details>
  );
}

// ---------- TASK-0031: derived values (wasm-v1.3/v1.5 `lab_derived`, display only) ----------

/** IAU 2015 Resolution B3 nominal solar luminosity, the unit the engine uses (ASTRO_MODELS.md). */
const SOLAR_LUMINOSITY_W = 3.828e26;
const DAYS_PER_YEAR = 365.25;
const KELVIN_AT_0_C = 273.15;
/** Real Solar System bodies whose template carries a NASA fact-sheet Bond albedo (wasm lab.rs). */
const FACT_SHEET_ALBEDO = new Set([
  "Mercury",
  "Venus",
  "Earth",
  "Mars",
  "Jupiter",
  "Saturn",
  "Uranus",
  "Neptune",
  "Moon",
  "Pluto",
]);
/** Builder bodies are named "<Template> N" (wasm-v1.3). */
const BUILDER_SUFFIX = /\s\d+$/;

/** A classification label for derived values; text, never colour alone. */
function Label({ text }: { text: string }) {
  return <span className="tag">{text}</span>;
}

/** A value that does not exist for this body: a dash plus the visible reason. */
function Missing({ why }: { why: string }) {
  return (
    <>
      <span className="num" aria-hidden="true">
        —
      </span>
      <span className="sub">
        <span className="sr-only">Not available. </span>
        {why}
      </span>
    </>
  );
}

/** OpenStax Astronomy 2e Table 17.2 temperature bins, as astro-models `spectral_class` uses. */
export function spectralClass(teffK: number | null): string | null {
  if (!isNum(teffK) || teffK < 2400) return null;
  if (teffK >= 30000) return "O";
  if (teffK >= 10000) return "B";
  if (teffK >= 7500) return "A";
  if (teffK >= 6000) return "F";
  if (teffK >= 5200) return "G";
  if (teffK >= 3700) return "K";
  return "M";
}

function albedoText(body: Body): string {
  const base = body.name.replace(BUILDER_SUFFIX, "");
  if (FACT_SHEET_ALBEDO.has(base)) return `Bond albedo from the NASA fact sheet for ${base}`;
  return "Bond albedo 0.3, the default for generated bodies without a measured value";
}

const isStar = (b: Body) => b.kind === "star" || b.kind === "blackHole";

export const HABITABLE_TEXT: Record<-1 | 0 | 1, string> = {
  [-1]: "Too hot: closer to the star than the conservative habitable zone",
  0: "Inside the conservative habitable zone",
  1: "Too cold: farther from the star than the conservative habitable zone",
};

/** Orbit, climate and star facts from the worker's derived values. */
export function DerivedFacts({
  body,
  bodies,
  starAge,
}: {
  body: Body;
  bodies: readonly Body[];
  /** TASK-0038: the star age control, shown inside the Star section. */
  starAge?: ReactNode;
}) {
  const d = body.derived;
  const host = d.host === null ? null : (bodies[d.host] ?? null);
  const stars = bodies.filter((b) => b.kind === "star");
  const missingStarlight =
    stars.length === 0
      ? "No luminous star in this system."
      : stars.some((b) => !isNum(b.luminosityW))
        ? "Unknown: a star here is outside the luminosity model."
        : null;
  const brightest = stars.reduce<Body | null>(
    (best, b) => (best && (best.luminosityW ?? 0) >= (b.luminosityW ?? 0) ? best : b),
    null,
  );
  const periodDays = isNum(d.periodS) ? d.periodS / SECONDS_PER_DAY : null;
  const orbitMissing =
    host === null
      ? "No host: nothing more massive holds this body, so it has no orbit of its own here."
      : `Unbound: it is moving faster than escape speed relative to ${host.name}, so there is no ellipse.`;
  const osculating = "Osculating, simulated";

  return (
    <>
      <section className="derived" aria-labelledby="derived-orbit-h">
        <h3 id="derived-orbit-h">Orbit</h3>
        <p className="hint">
          Osculating elements: the two-body ellipse about the host that matches this instant's
          position and velocity, ignoring every other body. They change as other bodies pull, so
          they are not the averaged (mean) elements in catalogs.
        </p>
        <dl className="facts">
          <div className="fact">
            <dt>
              Host <Label text="Approximation" />
            </dt>
            <dd>
              {host ? (
                <>
                  {host.name}
                  <span className="sub">
                    The body whose Hill sphere contains this one; otherwise the most massive body.
                  </span>
                </>
              ) : (
                <Missing why="None: this is the dominant body, so the orbit values below do not apply." />
              )}
            </dd>
          </div>
          <div className="fact">
            <dt>
              Semi-major axis <Label text={osculating} />
              <FieldHelp field="semiMajorAxis" label="semi-major axis" />
            </dt>
            <dd>
              {isNum(d.semiMajorAxisM) ? (
                <>
                  <span className="num">{significant(d.semiMajorAxisM / AU_M, 4, true)}</span> au
                  <span className="sub">
                    <span className="num">{fixed(d.semiMajorAxisM / 1000, 0)}</span> km
                  </span>
                </>
              ) : (
                <Missing why={orbitMissing} />
              )}
            </dd>
          </div>
          <div className="fact">
            <dt>
              Eccentricity <Label text={osculating} />
              <FieldHelp field="eccentricity" label="eccentricity" />
            </dt>
            <dd>
              {isNum(d.eccentricity) && host ? (
                <span className="num">{fixed(d.eccentricity, 4)}</span>
              ) : (
                <Missing why={orbitMissing} />
              )}
            </dd>
          </div>
          <div className="fact">
            <dt>
              Orbital period <Label text={osculating} />
              <FieldHelp field="period" label="orbital period" />
            </dt>
            <dd>
              {isNum(periodDays) ? (
                <>
                  <span className="num">{significant(periodDays, 4, true)}</span> days
                  <span className="sub">
                    <span className="num">{significant(periodDays / DAYS_PER_YEAR, 4, true)}</span>{" "}
                    years of 365.25 days{host ? `, around ${host.name}` : ""}
                  </span>
                </>
              ) : (
                <Missing why={orbitMissing} />
              )}
            </dd>
          </div>
        </dl>
      </section>

      {isStar(body) ? (
        <StarFacts body={body} starAge={starAge} />
      ) : (
        <section className="derived" aria-labelledby="derived-climate-h">
          <h3 id="derived-climate-h">Climate</h3>
          <dl className="facts">
            <div className="fact">
              <dt>
                Equilibrium temperature <Label text="Approximation" />
                <FieldHelp field="equilibriumTemperature" label="equilibrium temperature" />
              </dt>
              <dd>
                {isNum(d.equilibriumK) ? (
                  <>
                    <span className="num">{fixed(d.equilibriumK, 0)}</span> K
                    <span className="sub">
                      <span className="num">{fixed(d.equilibriumK - KELVIN_AT_0_C, 0)}</span> °C
                    </span>
                    <span className="sub">
                      Assumes: {albedoText(body)}; f = 1/4 (heat spread over the whole globe); no
                      greenhouse effect, atmosphere or internal heat; starlight from every star at
                      the current distances. Not a surface temperature.
                    </span>
                  </>
                ) : (
                  <Missing
                    why={
                      missingStarlight ??
                      "Not computed: the body is too close to a star for the point-source estimate."
                    }
                  />
                )}
              </dd>
            </div>
            <div className="fact">
              <dt>
                Habitable zone <Label text="Empirical fit" />
                <FieldHelp field="habitableZone" label="habitable zone" />
              </dt>
              <dd>
                {d.habitable !== null ? (
                  <>
                    {HABITABLE_TEXT[d.habitable]}.
                    <span className="sub">
                      {brightest &&
                        `Judged against the brightest star, ${brightest.name === "Sun" ? "the Sun" : brightest.name}. `}
                      Conservative limits for an Earth-mass planet with an Earth-like atmosphere (
                      <a href={kopparapu2014.url} target="_blank" rel="noopener noreferrer">
                        Kopparapu et al. 2014
                        <span className="sr-only"> (external site, opens in a new tab)</span>
                      </a>
                      ), at the current distance. Not a sign of water or life. See Habitable zone
                      under Learn.
                    </span>
                  </>
                ) : (
                  <Missing
                    why={
                      missingStarlight ??
                      "Not applicable: the brightest star's effective temperature is outside 2600–7200 K, the range of the Kopparapu et al. 2014 fit."
                    }
                  />
                )}
              </dd>
            </div>
          </dl>
        </section>
      )}
    </>
  );
}

const PROVENANCE_LABEL = {
  observed: "Observed",
  zeroAgeFit: "Zero-age fit",
  evolved: "Evolved (Hurley et al. 2000)",
} as const;

function StarFacts({ body, starAge }: { body: Body; starAge?: ReactNode }) {
  const observed = body.stellarProvenance === "observed";
  const provenance =
    body.stellarProvenance === null ? null : PROVENANCE_LABEL[body.stellarProvenance];
  const cls = spectralClass(body.teffK);
  // A generated star with no luminosity is outside the fits' 0.1-100 solar-mass domain (a merger).
  const noLight =
    body.kind === "blackHole"
      ? "A black hole emits no starlight in this model."
      : body.generated
        ? "Not available: this star is outside the model's mass range (0.1 to 100 solar masses), for example after a merger."
        : "Not available for this star.";
  return (
    <section className="derived" aria-labelledby="derived-star-h">
      <h3 id="derived-star-h">Star</h3>
      {body.kind === "blackHole" ? (
        <p className="hint">
          Newtonian point-mass approximation; relativistic effects are not modelled. Its radius is
          the Schwarzschild radius, used only as the contact radius.
        </p>
      ) : observed ? (
        <p className="hint">
          Observed: IAU 2015 nominal values for the present-day Sun, kept while its mass is
          unchanged.
        </p>
      ) : body.stellarProvenance === "evolved" ? (
        <p className="hint">
          Evolved (Hurley et al. 2000, metallicity Z = 0.02): the main-sequence star at the age set
          below, at the current mass. Approximation; an empirical fit for 0.5–50 solar masses.
        </p>
      ) : provenance ? (
        <p className="hint">
          Zero-age fit (Tout et al. 1996, metallicity Z = 0.02) at the current mass: the star as it
          was when it began fusing hydrogen, not as it is today. A Sun-mass star comes out about 30%
          dimmer than today's Sun. Set an age below to evolve it.
        </p>
      ) : null}
      <dl className="facts">
        <div className="fact">
          <dt>
            Luminosity {provenance && <Label text={provenance} />}
            <FieldHelp field="luminosity" label="luminosity" />
          </dt>
          <dd>
            {isNum(body.luminosityW) ? (
              <>
                <span className="num">
                  {significant(body.luminosityW / SOLAR_LUMINOSITY_W, 4, true)}
                </span>{" "}
                L☉
                <span className="sub">
                  <Sci value={body.luminosityW} unit="W" />. L☉ = 3.828 × 10²⁶ W (IAU nominal).
                </span>
              </>
            ) : (
              <Missing why={noLight} />
            )}
          </dd>
        </div>
        <div className="fact">
          <dt>
            Effective temperature {provenance && <Label text={provenance} />}
            <FieldHelp field="effectiveTemperature" label="effective temperature" />
          </dt>
          <dd>
            {isNum(body.teffK) ? (
              <>
                <span className="num">{fixed(body.teffK, 0)}</span> K
              </>
            ) : (
              <Missing why={noLight} />
            )}
          </dd>
        </div>
        <div className="fact">
          <dt>
            Spectral class <Label text="Approximation" />
          </dt>
          <dd>
            {cls ? (
              <>
                {cls}
                <span className="sub">
                  From the effective temperature alone (OpenStax Astronomy 2e, Table 17.2): no
                  subtype or luminosity class.
                </span>
              </>
            ) : (
              <Missing
                why={
                  isNum(body.teffK) ? "Cooler than 2400 K, outside the classes used here." : noLight
                }
              />
            )}
          </dd>
        </div>
      </dl>
      {starAge}
    </section>
  );
}
// ---------- end TASK-0031 ----------
