import { useEffect, useMemo, useRef, useState } from "react";
import { getEntry } from "../education/relativityEntries";
import { DEFLECTION_TABLE, type RelEngine } from "./engine";
import { createLensRenderer, type LensRenderer } from "./lensRenderer";
import { Fact, LearnMore, LogField, QueryError, Tag, useQuery } from "./parts";
import {
  einsteinRadiusRad,
  fmt,
  fmtAngle,
  fmtLength,
  halfFov,
  lensTable,
  rsFromMsun,
  shadowRadiusRad,
  shadowRadiusStaticRad,
} from "./units";

const TABLE_SAMPLES = DEFLECTION_TABLE.defaultSamples;
const THIN = "Thin-lens approximation, distant observer";
const SYNGE = "Established theory: exact for a static observer (Synge 1966)";

export function Lensing({ engine }: { engine: RelEngine }) {
  const [massMsun, setMass] = useState(10);
  const [distanceRs, setDistance] = useState(50);
  const [source, setSource] = useState(true);
  const rsM = rsFromMsun(massMsun);

  const marks = useQuery(engine, (e) => e.landmarks(rsM), [rsM]);
  const raw = useQuery(engine, (e) => e.deflectionTable(rsM, TABLE_SAMPLES), [rsM]);
  // Tagged with its inputs, so a stale answer is never combined with a new distance.
  const atObserver = useQuery(
    engine,
    (e) => e.clock(rsM, distanceRs * rsM).then((c) => ({ rate: c.staticRate, rsM, distanceRs })),
    [rsM, distanceRs],
  );
  const observer = atObserver.value;
  const built = useMemo(() => {
    if (!raw.value) return { table: undefined, error: "" };
    try {
      return { table: lensTable(raw.value.bOverBc, raw.value.alphaRad), error: "" };
    } catch (err) {
      return { table: undefined, error: err instanceof Error ? err.message : String(err) };
    }
  }, [raw.value]);
  const table = built.table;

  const lm = marks.value;
  const bcOverRs = lm ? lm.criticalBM / lm.rsM : undefined;
  const geometry = bcOverRs === undefined ? undefined : { bcOverRs, distanceRs };
  // The image draws the thin-lens shadow; the readout gives the exact static-observer one.
  const shadow = geometry ? shadowRadiusRad(geometry) : Number.NaN;
  const shadowExact =
    geometry && observer && observer.rsM === rsM && observer.distanceRs === distanceRs
      ? shadowRadiusStaticRad(geometry, observer.rate)
      : Number.NaN;
  const einstein = geometry && table ? einsteinRadiusRad(table, geometry) : Number.NaN;
  const fov = halfFov(shadow, einstein);
  const sourceRad = source && Number.isFinite(einstein) ? 0.12 * einstein : 0;

  // Three.js view: created once, redrawn only when an input changes.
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
    if (table) lens.current?.setTable(table);
  }, [table]);
  useEffect(() => {
    if (bcOverRs === undefined || !Number.isFinite(fov)) return;
    lens.current?.render({ distanceRs, bcOverRs, halfFovRad: fov, sourceRad });
  }, [distanceRs, bcOverRs, fov, sourceRad]);

  const ready = lm !== undefined && table !== undefined;
  const description = ready
    ? `Lensed procedural starfield (art) around a black hole seen from ${fmt(distanceRs, 3)} r_s. ` +
      `A black shadow of angular radius ${fmtAngle(shadow)} sits in the centre` +
      (sourceRad > 0
        ? `; the disc placed behind the black hole appears as a ring of angular radius ${fmtAngle(einstein)}.`
        : ".") +
      ` The view is ${fmtAngle(2 * fov)} tall.`
    : "Lensing view loading.";

  return (
    <section className="rel-section" aria-labelledby="rel-lensing">
      <h2 id="rel-lensing" tabIndex={-1}>
        Lensing: how a black hole bends the sky
      </h2>
      <p className="rel-model">
        <Tag>Model</Tag> Schwarzschild, non-rotating; observer and sources far away; no accretion
        disk. Each pixel’s ray is bent by the deflection α(b) from the engine’s table, with b = D
        sin θ, and the whole bend is applied at once (thin-lens geometry for a distant observer:
        good when D is much larger than b, only qualitative near 10 r_s). The shadow readout uses
        the exact relation for an observer hovering at D, sin θ = (b_c/D)√(1 − r_s/D); the image’s
        thin-lens shadow is about 5% wider at 10 r_s.
      </p>
      <div className="rel-lens">
        <div className="rel-lens-view">
          <div className="rel-canvas" ref={frame}>
            <canvas ref={canvas} role="img" aria-label={description} />
            {glError ? (
              <p className="rel-canvas-state" role="alert">
                Lensing image unavailable: WebGL could not start ({glError}). The values beside it
                are still correct.
              </p>
            ) : !ready ? (
              <p className="rel-canvas-state">Computing the deflection table…</p>
            ) : null}
          </div>
          <p className="rel-caption">
            <Tag>Art: procedural background</Tag> Stars, the faint band and the disc are invented.{" "}
            <Tag>Physics</Tag> Where they appear is the Schwarzschild bending.
          </p>
        </div>
        <div className="rel-controls">
          <LogField
            label="Black hole mass"
            unit="M☉"
            min={1}
            max={1e10}
            value={massMsun}
            onChange={setMass}
            hint="In units of r_s the picture depends only on distance; mass sets the physical size."
          />
          <LogField
            label="Observer distance"
            unit="r_s"
            min={10}
            max={1e4}
            value={distanceRs}
            onChange={setDistance}
          />
          <label className="check">
            <input type="checkbox" checked={source} onChange={(e) => setSource(e.target.checked)} />
            Disc directly behind the black hole (shows the Einstein ring; art)
          </label>
          <QueryError error={marks.error || raw.error || built.error || atObserver.error} />
          <dl className="facts rel-facts" aria-label="Lensing values">
            <Fact label="Schwarzschild radius r_s" tag="Established theory">
              {lm ? fmtLength(lm.rsM) : "…"}
            </Fact>
            <Fact label="Photon sphere (1.5 r_s)" tag="Established theory">
              {lm ? fmtLength(lm.photonSphereM) : "…"}
            </Fact>
            <Fact label="ISCO, innermost stable orbit (3 r_s)" tag="Established theory">
              {lm ? fmtLength(lm.iscoM) : "…"}
            </Fact>
            <Fact label="Shadow radius b_c" tag="Established theory">
              {lm && bcOverRs !== undefined
                ? `${fmtLength(lm.criticalBM)} (${fmt(bcOverRs)} r_s)`
                : "…"}
            </Fact>
            <Fact label="Observer distance" tag="Your setting">
              {lm ? fmtLength(distanceRs * lm.rsM) : "…"}
            </Fact>
            <Fact label="Shadow angular diameter" tag={SYNGE}>
              {Number.isFinite(shadowExact) ? fmtAngle(2 * shadowExact) : "…"}
            </Fact>
            <Fact label="Einstein ring angular radius" tag={`${THIN}; numerical α table`}>
              {Number.isFinite(einstein) ? fmtAngle(einstein) : "…"}
            </Fact>
          </dl>
        </div>
      </div>
      <LearnMore entry={getEntry("gravitational-lensing")} />
    </section>
  );
}
