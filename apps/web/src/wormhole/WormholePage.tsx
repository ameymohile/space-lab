import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getEntry } from "../education/wormholeEntries";
import { LearnMore, LogField, NumberField, QueryError } from "../relativity/parts";
import "../relativity/relativity.css";
import { fmt, fmtAngle, fmtLength, STANDARD_G } from "../relativity/units";
import { LabsNav } from "../ui/LabsNav";
import { createWhEngine, type WhEngine, WORMHOLE_TABLE } from "./engine";
import { apparentThroatRad, halfFov, lensTextures } from "./lensing";
import { createLensRenderer, type LensRenderer } from "./lensRenderer";
import { fmtDuration, HypFact, Hypothetical, HypTag, useWhQuery } from "./parts";
import "./wormhole.css";

// TASK-0059 "Wormholes" (#/wormhole). HYPOTHETICAL: the Ellis wormhole. Three sections in reading
// order; in-page links use #/wormhole/<section> so they never leave the route.
export const SECTIONS = [
  { id: "lensing", label: "Looking into the throat" },
  { id: "shape", label: "Shape" },
  { id: "trip", label: "The trip" },
] as const;

const C = 299_792_458;
const THIN = "distant-observer approximation";

function Lensing({ engine, b0M, setB0 }: Props) {
  const [distance, setDistance] = useState(8);
  const [beacon, setBeacon] = useState(true);
  const lM = distance * b0M;
  const throat = useWhQuery(engine, (e) => e.throat(b0M, lM), [b0M, lM]);
  const raw = useWhQuery(engine, (e) => e.table(WORMHOLE_TABLE.defaultSamples), []);
  const built = useMemo(() => {
    if (!raw.value) return { tx: undefined, error: "" };
    try {
      return { tx: lensTextures(raw.value), error: "" };
    } catch (err) {
      return { tx: undefined, error: err instanceof Error ? err.message : String(err) };
    }
  }, [raw.value]);
  const tx = built.tx;
  const t = throat.value;
  const rOverB0 = t ? t.observerRadiusM / t.b0M : Number.NaN;
  const throatRad = t ? apparentThroatRad(t.b0M, t.observerRadiusM) : Number.NaN;
  const fov = halfFov(throatRad);
  const beaconRad = beacon ? 0.1 : 0;

  const canvas = useRef<HTMLCanvasElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const lens = useRef<LensRenderer | null>(null);
  const [glError, setGlError] = useState("");
  useEffect(() => {
    const c = canvas.current;
    const f = frame.current;
    if (!c || !f) return;
    try {
      lens.current = createLensRenderer(c);
    } catch (err) {
      setGlError(err instanceof Error ? err.message : String(err));
      return;
    }
    const ro = new ResizeObserver(([entry]) => {
      if (entry) lens.current?.resize(entry.contentRect.width, entry.contentRect.height);
    });
    ro.observe(f);
    return () => {
      ro.disconnect();
      lens.current?.dispose();
      lens.current = null;
    };
  }, []);
  useEffect(() => {
    if (tx) lens.current?.setTable(tx);
  }, [tx]);
  useEffect(() => {
    if (!Number.isFinite(rOverB0) || !Number.isFinite(fov)) return;
    lens.current?.render({ rOverB0, halfFovRad: fov, beaconRad });
  }, [rOverB0, fov, beaconRad]);

  const ready = t !== undefined && tx !== undefined;
  const description = ready
    ? `Hypothetical view towards an Ellis wormhole throat from ${fmt(distance, 3)} throat radii. ` +
      `A disc of angular radius ${fmtAngle(throatRad)} shows a warm magenta sky from the other side ` +
      `(art)${beacon ? " with a gold beacon in its centre" : ""}, ringed by bright rings at its edge; ` +
      `around it this side's blue starfield (art) is bent outwards. The view is ${fmtAngle(2 * fov)} tall.`
    : "Wormhole view loading.";

  return (
    <section className="rel-section wh-section" aria-labelledby="wh-lensing">
      <h2 id="wh-lensing" tabIndex={-1}>
        Looking into the throat: two skies
      </h2>
      <Hypothetical />
      <p className="rel-model">
        <HypTag detail="model" /> Ellis wormhole, ds² = −c²dt² + dl² + (b₀² + l²) dΩ². A ray with
        impact parameter b = r sin θ crosses the throat if |b| &lt; b₀ and shows the other side;
        otherwise it turns back at b₀² + l² = b² and is bent by α(b). The bend comes from the
        engine’s table and is applied all at once ({THIN}: qualitative this close).
      </p>
      <div className="rel-lens">
        <div className="rel-lens-view">
          <div className="rel-canvas" ref={frame}>
            <canvas ref={canvas} role="img" aria-label={description} />
            {glError ? (
              <p className="rel-canvas-state" role="alert">
                Wormhole image unavailable: WebGL could not start ({glError}). The values beside it
                are still correct.
              </p>
            ) : !ready ? (
              <p className="rel-canvas-state">Computing the deflection table…</p>
            ) : null}
          </div>
          <p className="rel-caption">
            <span className="tag">Art: procedural skies</span> “This side” (blue) and “the other
            side” (magenta, gold beacon) are invented. <HypTag detail="physics" /> Where they appear
            follows the Ellis metric.
          </p>
        </div>
        <div className="rel-controls">
          <LogField
            label="Throat radius b₀"
            unit="m"
            min={1}
            max={1e12}
            value={b0M}
            onChange={setB0}
            hint="In units of b₀ the picture depends only on distance; b₀ sets the physical size. It also sets the trip below."
          />
          <LogField
            label="Observer distance from the throat"
            unit="b₀"
            min={3}
            max={1e4}
            value={distance}
            onChange={setDistance}
          />
          <label className="check">
            <input type="checkbox" checked={beacon} onChange={(e) => setBeacon(e.target.checked)} />
            Beacon straight through the throat on the other side (art)
          </label>
          <QueryError error={throat.error || raw.error || built.error} />
          <dl className="facts rel-facts" aria-label="Wormhole lensing values">
            <HypFact label="Throat radius b₀" detail="your setting">
              {fmtLength(b0M)}
            </HypFact>
            <HypFact label="Throat circumference 2πb₀" detail="Ellis metric">
              {t ? fmtLength(t.circumferenceM) : "…"}
            </HypFact>
            <HypFact label="Observer distance l" detail="your setting">
              {fmtLength(lM)}
            </HypFact>
            <HypFact label="Observer areal radius √(b₀² + l²)" detail="Ellis metric">
              {t ? fmtLength(t.observerRadiusM) : "…"}
            </HypFact>
            <HypFact label="Throat angular diameter" detail="Ellis metric, static observer">
              {Number.isFinite(throatRad) ? fmtAngle(2 * throatRad) : "…"}
            </HypFact>
            <HypFact label="Deflection table" detail="numerical, closed-form checked">
              {raw.value ? `${raw.value.thisQ.length} + ${raw.value.otherQ.length} rays` : "…"}
            </HypFact>
          </dl>
        </div>
      </div>
      <LearnMore entry={getEntry("wormhole-lensing")} />
    </section>
  );
}

const TABLE_L = [-5, -2, -1, 0, 1, 2, 5];
const PROFILE_N = 121; // l/b₀ = −5 + i/12, so every TABLE_L value is a sample

function Shape({ engine, b0M }: { engine: WhEngine; b0M: number }) {
  const prof = useWhQuery(engine, (e) => e.profile(b0M, 5 * b0M, PROFILE_N), [b0M]);
  const p = prof.value;
  const W = 320;
  const H = 260;
  const s = 26; // px per b₀
  const cx = W / 2;
  const cy = H / 2;
  const left: string[] = [];
  const right: string[] = [];
  const rungs: { y: number; rx: number; throat: boolean }[] = [];
  if (p) {
    for (let i = 0; i < p.lM.length; i += 1) {
      const r = (p.rM[i] ?? 0) / b0M;
      const z = (p.zM[i] ?? 0) / b0M;
      left.push(`${(cx - s * r).toFixed(1)},${(cy - s * z).toFixed(1)}`);
      right.push(`${(cx + s * r).toFixed(1)},${(cy - s * z).toFixed(1)}`);
      if (i % 12 === 0) rungs.push({ y: cy - s * z, rx: s * r, throat: i === 60 });
    }
  }
  return (
    <section className="rel-section wh-section" aria-labelledby="wh-shape">
      <h2 id="wh-shape" tabIndex={-1}>
        Shape: the embedding diagram
      </h2>
      <Hypothetical />
      <p className="rel-model">
        <HypTag detail="model" /> A slice through the equator of space, drawn as a surface in flat
        3-D space so that distances along it are right: a catenoid, r = b₀ cosh(z/b₀). The height z
        is only a drawing aid and has no physical meaning. Light and travellers move along the
        surface, from this side (top) through the throat to the other side (bottom).
      </p>
      <div className="rel-split">
        <figure className="wh-figure">
          <svg
            viewBox={`0 0 ${W} ${H}`}
            role="img"
            aria-label={`Embedding diagram of a hypothetical Ellis wormhole: a funnel narrowing to a throat of radius ${fmtLength(b0M)} and widening again, drawn from 5 throat radii on this side to 5 on the other. The table beside it gives the same shape.`}
          >
            <title>Embedding diagram (hypothetical)</title>
            {rungs.map((g) => (
              <ellipse
                key={g.y}
                cx={cx}
                cy={g.y}
                rx={g.rx}
                ry={g.rx * 0.16}
                className={g.throat ? "wh-throat" : "wh-rung"}
              />
            ))}
            <polyline points={left.join(" ")} className="wh-profile" />
            <polyline points={right.join(" ")} className="wh-profile" />
            <text x={8} y={18} className="wh-svg-label">
              this side (l &gt; 0)
            </text>
            <text x={8} y={H - 8} className="wh-svg-label">
              other side (l &lt; 0)
            </text>
            <text x={cx + s + 6} y={cy - 4} className="wh-svg-label">
              throat
            </text>
          </svg>
          <figcaption className="hint">
            Drawn with the throat radius as the unit. <HypTag detail="Ellis metric" />
          </figcaption>
        </figure>
        <div>
          <QueryError error={prof.error} />
          <table className="rel-compare">
            <caption>Shape of the throat (hypothetical, Ellis metric)</caption>
            <thead>
              <tr>
                <th scope="col">Distance l from the throat</th>
                <th scope="col">Areal radius r</th>
                <th scope="col">Embedding height z</th>
              </tr>
            </thead>
            <tbody>
              {TABLE_L.map((x) => {
                const i = (x + 5) * 12;
                return (
                  <tr key={x}>
                    <th scope="row" className="num">
                      {fmt(x)} b₀ {x === 0 ? "(throat)" : x > 0 ? "(this side)" : "(other side)"}
                    </th>
                    <td className="num">
                      {p ? fmtLength(p.rM[i] ?? Number.NaN) : "…"} <HypTag />
                    </td>
                    <td className="num">
                      {p ? `${fmt((p.zM[i] ?? Number.NaN) / b0M)} b₀` : "…"} <HypTag />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
      <LearnMore entry={getEntry("ellis-wormhole")} />
    </section>
  );
}

function TripSection({ engine, b0M }: { engine: WhEngine; b0M: number }) {
  const [halfL, setHalfL] = useState(10);
  const [beta, setBeta] = useState(1e-3);
  const [length, setLength] = useState(2);
  const halfLengthM = halfL * b0M;
  const v = beta * C;
  const trip = useWhQuery(engine, (e) => e.trip(b0M, halfLengthM, v, length), [
    b0M,
    halfLengthM,
    v,
    length,
  ]);
  const tr = trip.value;
  const inG = (a: number) => `${fmt(a)} m/s² (${fmt(a / STANDARD_G)} g)`;
  return (
    <section className="rel-section wh-section" aria-labelledby="wh-trip">
      <h2 id="wh-trip" tabIndex={-1}>
        The trip: travel time and tides
      </h2>
      <Hypothetical />
      <p className="rel-model">
        <HypTag detail="model" /> A radial trip at constant speed from distance L on the other side
        to L on this side: proper distance 2L. In this metric a freely moving traveller keeps a
        constant speed (nothing pulls), and static clocks all tick at the same rate.
      </p>
      <div className="rel-split">
        <div className="rel-controls">
          <LogField
            label="Start and end distance L from the throat"
            unit="b₀"
            min={1}
            max={1e4}
            value={halfL}
            onChange={setHalfL}
          />
          <LogField
            label="Speed"
            unit="c"
            min={1e-8}
            max={0.99}
            value={beta}
            onChange={setBeta}
            hint="As a fraction of the speed of light; 1e-3 c is about 300 km/s."
          />
          <NumberField
            label="Body length"
            unit="m"
            min={0.1}
            max={100}
            value={length}
            onChange={setLength}
          />
        </div>
        <div>
          <QueryError error={trip.error} />
          <dl className="facts rel-facts" aria-label="Trip values">
            <HypFact label="Trip distance 2L" detail="your setting">
              {fmtLength(2 * halfLengthM)}
            </HypFact>
            <HypFact label="Speed" detail="your setting">
              {`${fmt(v / 1e3)} km/s`}
            </HypFact>
            <HypFact label="Trip time on static clocks, 2L/v" detail="Ellis metric">
              {tr ? fmtDuration(tr.staticS, fmt) : "…"}
            </HypFact>
            <HypFact label="Trip time for the traveller, 2L/(γv)" detail="Ellis metric">
              {tr ? fmtDuration(tr.travellerS, fmt) : "…"}
            </HypFact>
            <HypFact label="Head-to-foot (radial) tide" detail="Ellis metric: exactly zero">
              {tr ? inG(tr.radialTidal) : "…"}
            </HypFact>
            <HypFact label="Side-to-side tide at the throat, γ²v²L/b₀²" detail="Ellis metric">
              {tr ? inG(tr.lateralTidalThroat) : "…"}
            </HypFact>
            <HypFact label="Side-to-side tide at the start" detail="Ellis metric">
              {tr ? inG(tr.lateralTidalStart) : "…"}
            </HypFact>
          </dl>
        </div>
      </div>
      <div className="wh-explain">
        <h3>Why zero radial tide is a convenient idealisation</h3>
        <p>
          Morris and Thorne built their wormholes backwards: choose a geometry a human could
          survive, then ask what matter would be needed. In the Ellis metric time runs at the same
          rate everywhere (there is no gravitational pull, so the redshift function is zero), and
          that makes the head-to-foot tide exactly zero for anyone standing still or moving
          radially. This was chosen, not found: no known matter produces it, and the price is the
          exotic, negative-energy matter in the warning above.
        </p>
        <p>
          It is not tide-free for travellers. Space itself is curved around the throat, so a moving
          body is stretched side to side by γ²v²b₀²L/r⁴, which grows with speed and is largest at
          the throat. Slow down, or choose a bigger throat, to keep it gentle.
        </p>
      </div>
      <LearnMore entry={getEntry("wormhole-travel")} />
    </section>
  );
}

type Props = { engine: WhEngine; b0M: number; setB0: (v: number) => void };

type State =
  | { status: "loading" }
  | { status: "ready"; engine: WhEngine }
  | { status: "error"; message: string };

function useEngine(): [State, () => void] {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<State>({ status: "loading" });
  // biome-ignore lint/correctness/useExhaustiveDependencies: attempt restarts the engine
  useEffect(() => {
    let live = true;
    let engine: WhEngine | null = null;
    setState({ status: "loading" });
    createWhEngine().then(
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

/** Scrolls to and focuses the section named in #/wormhole/<id>. */
function useSectionHash(ready: boolean) {
  useEffect(() => {
    const go = () => {
      const id = /^#\/wormhole\/([a-z]+)/.exec(window.location.hash)?.[1];
      const heading = id ? document.getElementById(`wh-${id}`) : null;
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

export default function WormholePage() {
  const [state, retry] = useEngine();
  const [b0M, setB0] = useState(1000);
  useSectionHash(state.status === "ready");
  return (
    <div className="rel-page wh-page">
      <header className="rel-masthead">
        <h1>
          Space Lab <span className="masthead-sub">Wormholes (hypothetical)</span>
        </h1>
        <LabsNav current="wormhole" />
      </header>
      <nav className="rel-toc" aria-label="On this page">
        <ul className="rel-nav">
          {SECTIONS.map((s) => (
            <li key={s.id}>
              <a href={`#/wormhole/${s.id}`}>{s.label}</a>
            </li>
          ))}
        </ul>
      </nav>
      <main className="rel-main">
        <div className="wh-banner">
          <Hypothetical />
          <p>
            Wormholes are allowed by the equations of general relativity, but only with matter
            nobody has found. This page explores one textbook example, the Ellis wormhole, as a
            thought experiment. Every number is computed by the Rust relativity crate in a
            background worker and is tagged Hypothetical; the skies are art. For a real object, see
            the black hole lab.
          </p>
        </div>
        {state.status === "loading" ? (
          <p className="rel-state" role="status">
            Starting the wormhole engine…
          </p>
        ) : state.status === "error" ? (
          <div className="rel-state" role="alert">
            <h2>The wormhole engine did not start</h2>
            <p>{state.message}</p>
            <button type="button" className="btn btn-primary" onClick={retry}>
              Try again
            </button>
          </div>
        ) : (
          <>
            <Lensing engine={state.engine} b0M={b0M} setB0={setB0} />
            <Shape engine={state.engine} b0M={b0M} />
            <TripSection engine={state.engine} b0M={b0M} />
          </>
        )}
      </main>
    </div>
  );
}
