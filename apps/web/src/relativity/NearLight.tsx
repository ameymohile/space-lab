import { useEffect, useRef, useState } from "react";
import { getEntry } from "../education/relativityEntries";
import { aberrationCos, doppler, lorentz } from "./mirror";
import { Fact, LearnMore, LogField, Tag } from "./parts";
import { createSpeedRenderer, SPEED_HALF_FOV, type SpeedRenderer } from "./speedRenderer";
import { fmt, fmtAngle } from "./units";

// Readouts use mirror.ts, the TS twins of rel_lorentz, rel_doppler and rel_aberration_cos that the
// relativity-unit gate checks against lab.wasm at 1e-6 (ADR-0003); the shader uses GLSL_SR.
const SR = "Special relativity (mirror of the Rust code, gate-checked)";
const BETA_MAX = 0.999;
const SUN_K = 5772;

export function NearLight() {
  const [beta, setBeta] = useState(0.6);
  const [behind, setBehind] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const view = useRef<SpeedRenderer | null>(null);
  const [glError, setGlError] = useState("");
  useEffect(() => {
    const c = canvas.current;
    const f = frame.current;
    if (!c || !f) return;
    try {
      view.current = createSpeedRenderer(c);
    } catch (err) {
      setGlError(err instanceof Error ? err.message : String(err));
      return;
    }
    const ro = new ResizeObserver(([entry]) => {
      if (entry) view.current?.resize(entry.contentRect.width, entry.contentRect.height);
    });
    ro.observe(f);
    return () => {
      ro.disconnect();
      view.current?.dispose();
      view.current = null;
    };
  }, []);
  useEffect(() => view.current?.render(beta, behind), [beta, behind]);

  const gamma = lorentz(beta);
  const ahead = doppler(beta, 1);
  const astern = doppler(beta, -1);
  const side = Math.acos(aberrationCos(beta, 0));
  const description =
    `Procedural starfield (art) seen looking ${behind ? "backwards" : "forwards"} at ${fmt(beta, 3)} c. ` +
    (behind
      ? `Stars thin out and redden (Doppler factor ${fmt(astern, 3)} straight behind).`
      : `Stars crowd towards the centre, brighten and turn bluer (Doppler factor ${fmt(ahead, 3)} straight ahead).`) +
    ` The view is ${fmtAngle(2 * SPEED_HALF_FOV)} tall.`;

  return (
    <section className="rel-section" aria-labelledby="rel-speed">
      <h2 id="rel-speed" tabIndex={-1}>
        Near light speed: the sky from a fast ship
      </h2>
      <p className="rel-model">
        <Tag>Model</Tag> Special relativity: an observer moving at a steady speed β = v/c through
        stars at rest. Aberration crowds the stars forward, the Doppler shift changes their colour
        (a blackbody at T looks like one at D·T) and beaming changes their brightness (D² for a
        point star). β is capped at 0.999 because the image is computed in 32-bit floats.
      </p>
      <div className="rel-lens">
        <div className="rel-lens-view">
          <div className="rel-canvas" ref={frame}>
            <canvas ref={canvas} role="img" aria-label={description} />
            {glError ? (
              <p className="rel-canvas-state" role="alert">
                Image unavailable: WebGL could not start ({glError}). The values beside it are still
                correct.
              </p>
            ) : null}
          </div>
          <p className="rel-caption">
            <Tag>Art: procedural background</Tag> Star positions and their rest colours are
            invented; colours are approximate and clamped to 1,000 to 40,000 K. <Tag>Physics</Tag>{" "}
            The crowding, colour shift and brightening are special relativity.
          </p>
        </div>
        <div className="rel-controls">
          <LogField
            linear
            label="Speed β = v/c"
            unit="c"
            min={0}
            max={BETA_MAX}
            value={beta}
            onChange={setBeta}
            hint="Capped at 0.999: the shader uses 32-bit floats."
          />
          <fieldset className="segmented-field">
            <legend>Look</legend>
            <div className="segmented">
              {[
                [false, "Ahead"],
                [true, "Behind"],
              ].map(([value, label]) => (
                <label key={String(label)} className="seg">
                  <input
                    type="radio"
                    name="rel-look"
                    checked={behind === value}
                    onChange={() => setBehind(Boolean(value))}
                  />
                  <span>{String(label)}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <dl className="facts rel-facts" aria-label="Near light speed values">
            <Fact label="Lorentz factor γ" tag={SR}>
              {fmt(gamma, 5)}
            </Fact>
            <Fact label="Doppler factor straight ahead" tag={SR}>
              {fmt(ahead, 5)}
            </Fact>
            <Fact label="Doppler factor straight behind" tag={SR}>
              {fmt(astern, 5)}
            </Fact>
            <Fact label="Stars side-on at rest appear this far from ahead" tag={SR}>
              {fmtAngle(side)}
            </Fact>
            <Fact label="A Sun-like star (5772 K) straight ahead looks like" tag={SR}>
              {`${fmt(ahead * SUN_K, 4)} K`}
            </Fact>
          </dl>
        </div>
      </div>
      <LearnMore entry={getEntry("relativistic-aberration")} />
    </section>
  );
}
