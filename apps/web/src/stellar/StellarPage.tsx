import { useCallback, useEffect, useState } from "react";
import { getEntry } from "../education";
import { Fact, LearnMore, LogField, QueryError, Tag } from "../relativity/parts";
import { fmt } from "../relativity/units";
import "../relativity/relativity.css";
import { createStellarEngine, type StellarEngine } from "./engine";
import { HrDiagram } from "./HrDiagram";
import { fmtYears, REMNANT, stagesFor, UNIVERSE_AGE_S, uncertainty } from "./stages";
import "./stellar.css";
import { useQuery } from "./useQuery";
import {
  MASS_RANGE_MSUN,
  type Overview,
  SAMPLES,
  SOLAR_LUMINOSITY_W,
  SOLAR_RADIUS_M,
} from "./worker";

// TASK-0048 "Life of a star" (#/stars-life). One stacked page in the order of a star's life:
// choose the mass, birth (descriptive), the main sequence (computed), after it (descriptive).
// Same layout and controls as the TASK-0042 relativity page. In-page links use
// #/stars-life/<section> so they never leave the route.
export const SECTIONS = [
  { id: "choose", label: "Choose a star" },
  { id: "birth", label: "Birth" },
  { id: "main", label: "Main sequence" },
  { id: "after", label: "After the main sequence" },
] as const;

const PRESETS = [0.2, 1, 3, 8, 15, 30] as const;
const MYR_S = 1e6 * 365.25 * 86_400;
/** The Sun's age, 4.57 Gyr: the value TASK-0034 and ASTRO_MODELS.md use. */
const SUN_AGE_S = 4.57e9 * 365.25 * 86_400;

const DESCRIPTIVE = "Descriptive — not computed in this lab";
const LIFETIME = "Approximation (Hurley et al. 2000)";
const END = "Approximation (literature ranges, single star)";
const KH = "Order of magnitude (GM²/RL)";
const classTag = (code: 0 | 1) =>
  code === 0
    ? "Empirical fit (Hurley et al. 2000)"
    : "Approximation (Hurley et al. 2000, outside the fitted masses)";

type State =
  | { status: "loading" }
  | { status: "ready"; engine: StellarEngine }
  | { status: "error"; message: string };

function useEngine(): [State, () => void] {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<State>({ status: "loading" });
  // biome-ignore lint/correctness/useExhaustiveDependencies: attempt restarts the engine
  useEffect(() => {
    let live = true;
    let engine: StellarEngine | null = null;
    setState({ status: "loading" });
    createStellarEngine().then(
      (e) => {
        engine = e;
        if (live) setState({ status: "ready", engine: e });
        else e.dispose();
      },
      (err: unknown) =>
        live &&
        setState({ status: "error", message: err instanceof Error ? err.message : String(err) }),
    );
    return () => {
      live = false;
      engine?.dispose();
    };
  }, [attempt]);
  return [state, useCallback(() => setAttempt((n) => n + 1), [])];
}

/** Scrolls to and focuses the section named in #/stars-life/<id>. */
function useSectionHash(ready: boolean) {
  useEffect(() => {
    const go = () => {
      const id = /^#\/stars-life\/([a-z]+)/.exec(window.location.hash)?.[1];
      const heading = id ? document.getElementById(`star-${id}`) : null;
      if (heading) {
        heading.scrollIntoView({ block: "start" });
        heading.focus({ preventScroll: true });
      }
    };
    if (ready) go();
    window.addEventListener("hashchange", go);
    return () => window.removeEventListener("hashchange", go);
  }, [ready]);
}

const lSun = (w: number) => `${fmt(w / SOLAR_LUMINOSITY_W, 4)} L☉`;
const rSun = (m: number) => `${fmt(m / SOLAR_RADIUS_M, 4)} R☉`;
const kelvin = (t: number) => `${fmt(t, 4)} K`;

function Choose(props: {
  massMsun: number;
  setMass: (m: number) => void;
  ov: Overview | undefined;
  error: string;
}) {
  const { massMsun, ov } = props;
  return (
    <section className="rel-section" aria-labelledby="star-choose">
      <h2 id="star-choose" tabIndex={-1}>
        Choose a star
      </h2>
      <p className="rel-model">
        A star’s initial mass decides almost everything about its life. Pick one and follow it
        below. All stars here have solar metallicity (Z = 0.02), do not rotate and have no
        companion.
      </p>
      <div className="rel-split">
        <div className="rel-controls">
          <LogField
            label="Initial mass"
            unit="M☉"
            min={MASS_RANGE_MSUN.min}
            max={MASS_RANGE_MSUN.max}
            value={massMsun}
            onChange={props.setMass}
          />
          <fieldset className="rel-presets">
            <legend className="rel-field-title">Presets</legend>
            {PRESETS.map((m) => (
              <button
                key={m}
                type="button"
                className="btn"
                aria-pressed={massMsun === m}
                onClick={() => props.setMass(m)}
              >
                {m} M☉
              </button>
            ))}
          </fieldset>
        </div>
        <div className="rel-controls">
          <QueryError error={props.error} />
          <dl className="facts rel-facts" aria-label="This star">
            <Fact label="Main-sequence lifetime t_MS" tag={LIFETIME}>
              {ov ? fmtYears(ov.tMsS) : "…"}
            </Fact>
            <Fact label="Likely remnant" tag={END}>
              {ov ? REMNANT[ov.endCode] : "…"}
            </Fact>
          </dl>
          {ov && ov.tMsS > UNIVERSE_AGE_S ? (
            <p className="hint">
              That is longer than the age of the universe, 13.8 billion years (Planck 2018): no star
              this light has left the main sequence yet.
            </p>
          ) : null}
          <p className="star-build">
            <a href="#/">Build this star in the Lab</a>{" "}
            <span className="hint">
              Opens the inner solar system lab. Use its Build panel to add a star, then set its mass
              to {fmt(massMsun, 4)} M☉. The mass is not carried over automatically.
            </span>
          </p>
        </div>
      </div>
    </section>
  );
}

function Birth({ ov }: { ov: Overview | undefined }) {
  return (
    <section className="rel-section" aria-labelledby="star-birth">
      <h2 id="star-birth" tabIndex={-1}>
        Birth: from a cloud to the main sequence
      </h2>
      <p className="rel-model">
        <Tag>{DESCRIPTIVE}</Tag> Only the zero-age values and the time scale below are computed.
      </p>
      <div className="rel-split">
        <ol className="star-stages" aria-label="Stages of star formation">
          <li>
            <strong>Molecular cloud.</strong> A cold, dense clump of gas and dust becomes too heavy
            for its own pressure to hold up, and starts to collapse.
          </li>
          <li>
            <strong>Protostar.</strong> The centre heats up as it contracts, surrounded by a disk
            that feeds it and may later form planets.
          </li>
          <li>
            <strong>Pre-main-sequence contraction.</strong> The young star shines by releasing
            gravitational energy as it shrinks. Its rough duration is the Kelvin–Helmholtz time.
          </li>
          <li>
            <strong>Zero-age main sequence.</strong> The core reaches the temperature to fuse
            hydrogen steadily, and contraction stops. Here the computed part of this page begins.
          </li>
        </ol>
        <dl className="facts rel-facts" aria-label="At the zero-age main sequence">
          <Fact label="Kelvin–Helmholtz time" tag={KH}>
            {ov ? `about ${fmtYears(ov.tKhS, 1)}` : "…"}
          </Fact>
          <Fact label="Zero-age luminosity" tag={ov ? classTag(ov.classCode) : "…"}>
            {ov ? lSun(ov.zams.lW) : "…"}
          </Fact>
          <Fact label="Zero-age radius" tag={ov ? classTag(ov.classCode) : "…"}>
            {ov ? rSun(ov.zams.rM) : "…"}
          </Fact>
          <Fact label="Zero-age surface temperature" tag="From L and R (L = 4πR²σT⁴)">
            {ov ? kelvin(ov.zams.tK) : "…"}
          </Fact>
        </dl>
      </div>
      <p className="hint">
        t_KH = GM²/(RL) uses the zero-age R and L, so it is the time the star could shine on
        gravitational energy alone at that size. Real contraction times differ by a factor of a few:
        treat it as an order of magnitude.
      </p>
      <LearnMore entry={getEntry("star-formation")} />
    </section>
  );
}

function MainSequence(props: {
  engine: StellarEngine;
  massMsun: number;
  ov: Overview | undefined;
}) {
  const { engine, massMsun, ov } = props;
  // The age as a fraction of t_MS, kept when the mass changes.
  const [frac, setFrac] = useState(0);
  const tMs = ov?.massMsun === massMsun ? ov.tMsS : undefined;
  const zams = useQuery(engine, (e) => e.zams(SAMPLES.zams), []);
  const corners = useQuery(engine, (e) => e.zams(4), []);
  const track = useQuery(engine, (e) => e.track(massMsun, SAMPLES.track), [massMsun]);
  const table = useQuery(engine, (e) => e.track(massMsun, 11), [massMsun]);
  const now = useQuery(
    engine,
    (e) =>
      tMs === undefined ? Promise.resolve(undefined) : e.point(massMsun, Math.min(tMs, frac * tMs)),
    [massMsun, frac, tMs],
  );
  const p = now.value;
  const tMsMyr = tMs !== undefined ? tMs / MYR_S : 1;
  const error = zams.error || corners.error || track.error || table.error || now.error;
  const cls = ov ? classTag(ov.classCode) : "…";
  return (
    <section className="rel-section" aria-labelledby="star-main">
      <h2 id="star-main" tabIndex={-1}>
        Main sequence: computed
      </h2>
      <p className="rel-model">
        <Tag>Model</Tag> Hurley, Pols &amp; Tout (2000) main-sequence formulae, starting from the
        Tout et al. (1996) zero-age fits, at constant mass (no winds). Computed by the Rust
        astro-models crate in a background worker. The paper quotes about 5% accuracy against
        detailed stellar models.
      </p>
      <div className="rel-split">
        <div className="rel-controls">
          <LogField
            linear
            label="Age"
            unit="million years"
            min={0}
            max={tMsMyr}
            sig={6}
            value={frac * tMsMyr}
            onChange={(v) => setFrac(Math.min(1, Math.max(0, v / tMsMyr)))}
            hint="When you change the mass, the age keeps its fraction of the lifetime."
          />
          {tMs !== undefined && SUN_AGE_S <= tMs ? (
            <div className="rel-presets">
              <button type="button" className="btn" onClick={() => setFrac(SUN_AGE_S / tMs)}>
                The Sun’s age, 4.57 billion years
              </button>
            </div>
          ) : null}
          <QueryError error={error} />
          <dl className="facts rel-facts" aria-label="At the chosen age">
            <Fact label="Age" tag="Your setting">
              {p ? fmtYears(p.ageS, 4) : "…"}
            </Fact>
            <Fact label="Fraction of the main-sequence lifetime" tag={LIFETIME}>
              {p ? `${fmt(p.tau, 3)} (${fmt(100 * p.tau, 3)}%)` : "…"}
            </Fact>
            <Fact label="Luminosity" tag={cls}>
              {p ? lSun(p.lW) : "…"}
            </Fact>
            <Fact label="Radius" tag={cls}>
              {p ? rSun(p.rM) : "…"}
            </Fact>
            <Fact label="Surface temperature" tag="From L and R (L = 4πR²σT⁴)">
              {p ? kelvin(p.tK) : "…"}
            </Fact>
          </dl>
        </div>
        <HrDiagram massMsun={massMsun} zams={zams.value} track={track.value} now={p} />
      </div>
      <details className="rel-table">
        <summary>The track as a table</summary>
        <table>
          <caption className="sr-only">Main-sequence track of a {fmt(massMsun, 4)} M☉ star</caption>
          <thead>
            <tr>
              <th scope="col">Fraction of t_MS</th>
              <th scope="col">Age</th>
              <th scope="col">Luminosity</th>
              <th scope="col">Radius</th>
              <th scope="col">Surface temperature</th>
            </tr>
          </thead>
          <tbody>
            {table.value
              ? Array.from(table.value.tau, (tau, i) => (
                  <tr key={tau}>
                    <th scope="row" className="num">
                      {fmt(tau, 2)}
                    </th>
                    <td className="num">{fmtYears(table.value?.ageS[i] ?? Number.NaN, 4)}</td>
                    <td className="num">{lSun(table.value?.lW[i] ?? Number.NaN)}</td>
                    <td className="num">{rSun(table.value?.rM[i] ?? Number.NaN)}</td>
                    <td className="num">{kelvin(table.value?.tK[i] ?? Number.NaN)}</td>
                  </tr>
                ))
              : null}
          </tbody>
        </table>
      </details>
      <details className="rel-table">
        <summary>The zero-age main sequence as a table</summary>
        <table>
          <caption className="sr-only">Zero-age main sequence from 0.1 to 100 M☉</caption>
          <thead>
            <tr>
              <th scope="col">Initial mass</th>
              <th scope="col">Luminosity</th>
              <th scope="col">Surface temperature</th>
            </tr>
          </thead>
          <tbody>
            {corners.value
              ? Array.from(corners.value.massMsun, (m, i) => (
                  <tr key={m}>
                    <th scope="row" className="num">
                      {fmt(m, 3)} M☉
                    </th>
                    <td className="num">{lSun(corners.value?.lW[i] ?? Number.NaN)}</td>
                    <td className="num">{kelvin(corners.value?.tK[i] ?? Number.NaN)}</td>
                  </tr>
                ))
              : null}
          </tbody>
        </table>
      </details>
      <LearnMore entry={getEntry("stellar-ageing")} />
    </section>
  );
}

function After({ ov }: { ov: Overview | undefined }) {
  const note = ov ? uncertainty(ov.endCode, ov.ranges) : null;
  return (
    <section className="rel-section" aria-labelledby="star-after">
      <h2 id="star-after" tabIndex={-1}>
        After the main sequence
      </h2>
      <p className="star-descriptive">
        <strong>{DESCRIPTIVE}.</strong> The stages are chosen by the star’s initial mass from
        published ranges. Their durations and the star’s size and brightness during them are not
        modelled.
      </p>
      {ov ? (
        <>
          <p className="rel-verdict">
            A {fmt(ov.massMsun, 4)} M☉ star is expected to end as a {REMNANT[ov.endCode]}.{" "}
            <Tag>{END}</Tag>
          </p>
          {note ? <p className="star-uncertain">{note}</p> : null}
          <ol className="star-stages star-timeline" aria-label="Stages after the main sequence">
            {stagesFor(ov.endCode).map((s) => (
              <li key={s.name}>
                <strong>{s.name}.</strong> {s.text}
              </li>
            ))}
          </ol>
        </>
      ) : (
        <p>…</p>
      )}
      <p className="hint">
        Sources: Hurley, Pols &amp; Tout 2000; Heger et al. 2003; Smartt 2009; Doherty et al. 2015;
        Sukhbold et al. 2016. Rotation, binary companions, metallicity and mass loss all move these
        boundaries.
      </p>
      <LearnMore entry={getEntry("stellar-deaths")} />
    </section>
  );
}

export default function StellarPage() {
  const [state, retry] = useEngine();
  const [massMsun, setMass] = useState(1);
  useSectionHash(state.status === "ready");
  return (
    <div className="rel-page">
      <header className="rel-masthead">
        <h1>
          Space Lab <span className="masthead-sub">Life of a star</span>
        </h1>
        <nav aria-label="Labs">
          <ul className="rel-nav">
            <li>
              <a href="#/">Inner solar system</a>
            </li>
            <li>
              <a href="#/relativity">Relativity lab</a>
            </li>
            <li>
              <a href="#/stars">Nearby stars</a>
            </li>
            <li>
              <a href="#/stars-life" aria-current="page">
                Life of a star
              </a>
            </li>
          </ul>
        </nav>
      </header>
      <nav className="rel-toc" aria-label="On this page">
        <ul className="rel-nav">
          {SECTIONS.map((s) => (
            <li key={s.id}>
              <a href={`#/stars-life/${s.id}`}>{s.label}</a>
            </li>
          ))}
        </ul>
      </nav>
      <main className="rel-main">
        <p className="rel-intro">
          Birth, main sequence, red giant and death, by initial mass. The main sequence is computed
          by the Rust astro-models crate in a background worker, and every number carries its model
          label. What comes before and after it is described from the literature, not computed.
        </p>
        {state.status === "loading" ? (
          <p className="rel-state" role="status">
            Starting the stellar engine…
          </p>
        ) : state.status === "error" ? (
          <div className="rel-state" role="alert">
            <h2>The stellar engine did not start</h2>
            <p>{state.message}</p>
            <button type="button" className="btn btn-primary" onClick={retry}>
              Try again
            </button>
          </div>
        ) : (
          <Ready engine={state.engine} massMsun={massMsun} setMass={setMass} />
        )}
      </main>
    </div>
  );
}

function Ready(props: { engine: StellarEngine; massMsun: number; setMass: (m: number) => void }) {
  const { engine, massMsun } = props;
  const ov = useQuery(engine, (e) => e.overview(massMsun), [massMsun]);
  return (
    <>
      <Choose massMsun={massMsun} setMass={props.setMass} ov={ov.value} error={ov.error} />
      <Birth ov={ov.value} />
      <MainSequence engine={engine} massMsun={massMsun} ov={ov.value} />
      <After ov={ov.value} />
    </>
  );
}
