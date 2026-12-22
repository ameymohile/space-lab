import { useEffect, useId, useMemo, useRef, useState } from "react";
import { KERR_IMAGE, type KerrImage, type KerrView, type RelEngine, SUPERSEDED } from "./engine";
import { describeKerrImage, paintKerrImage } from "./kerrRenderer";
import { Tag } from "./parts";
import { fmt } from "./units";

// TASK-0082 ray-traced image of the spinning black hole (docs/contracts/kerr-image-v1.md, "View").
// Rust (kerr_ray, through the relativity worker) decides every pixel's fate, disk radius and g;
// kerrRenderer.ts only colours the grid. A 64² preview comes first, then 256²; with reduced motion
// the preview is skipped so the picture changes once. A newer request supersedes an older one in
// the worker, so dragging a slider never queues stale work. The worker uses lab.wasm's own kerr_ray
// (wasm-v1.15) whenever it exists; nothing here or in the worker is a mock.

const DEG = Math.PI / 180;
/** Half-width of the view in GM/c². */
export const IMAGE_FOV_UNITS = 12;
/** Outer edge of the thin disk in GM/c²; its inner edge is the prograde ISCO. */
export const DISK_OUT_UNITS = 20;
const TRACE = "Ray traced in Rust (kerr_ray): Kerr null geodesics, established theory";
const ART = "Art: background sky";
const COLOUR = "Illustrative colour; g from established theory";

function useReducedMotion(): boolean {
  const query = "(prefers-reduced-motion: reduce)";
  const [reduced, setReduced] = useState(
    () => typeof matchMedia === "function" && matchMedia(query).matches,
  );
  useEffect(() => {
    if (typeof matchMedia !== "function") return;
    const m = matchMedia(query);
    const on = () => setReduced(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return reduced;
}

type Shown = { image: KerrImage; v: KerrView; disk: boolean; ms: number };

export function KerrImageView({ engine, v }: { engine: RelEngine; v: KerrView | undefined }) {
  const reduced = useReducedMotion();
  const [disk, setDisk] = useState(true);
  const [outline, setOutline] = useState(true);
  const [shown, setShown] = useState<Shown | null>(null);
  const [status, setStatus] = useState("Waiting for the black hole's values…");
  const [error, setError] = useState("");
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const descId = useId();
  const headingId = useId();

  // biome-ignore lint/correctness/useExhaustiveDependencies: v changes with the drag radius, which does not affect the image; these are the inputs that do
  useEffect(() => {
    if (!v) return;
    let live = true;
    const fovM = IMAGE_FOV_UNITS * v.unitM;
    const diskIn = disk ? v.iscoProM : 0;
    const diskOut = disk ? DISK_OUT_UNITS * v.unitM : 0;
    const trace = async (size: number) => {
      setStatus(`Tracing ${size} × ${size} rays…`);
      const t0 = performance.now();
      const image = await engine.kerrImage(
        v.gm,
        v.spin,
        v.inclinationRad,
        diskIn,
        diskOut,
        size,
        fovM,
      );
      if (live) {
        setShown({ image, v, disk, ms: performance.now() - t0 });
        setError("");
      }
    };
    (async () => {
      if (!reduced) await trace(KERR_IMAGE.coarseSize);
      if (live) await trace(KERR_IMAGE.fineSize);
      if (live) setStatus("");
    })().catch((err: unknown) => {
      const msg = err instanceof Error ? err.message : String(err);
      if (!live || msg === SUPERSEDED) return;
      setError(msg);
      setStatus("");
    });
    return () => {
      live = false;
    };
  }, [engine, v?.gm, v?.spin, v?.inclinationRad, v?.iscoProM, disk, reduced]);

  const painted = useMemo(() => {
    if (!shown) return null;
    const { image, v: sv } = shown;
    return paintKerrImage(
      image.fields,
      image.size,
      image.fovM / sv.unitM,
      sv.iscoProM / sv.unitM,
      sv.unitM,
      {
        alpha: Array.from(sv.shadowAlphaM, (x) => x / sv.unitM),
        beta: Array.from(sv.shadowBetaM, (x) => x / sv.unitM),
      },
    );
  }, [shown]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !painted || !shown) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const size = shown.image.size;
    ctx.putImageData(new ImageData(new Uint8ClampedArray(painted.rgba), size, size), 0, 0);
  }, [painted, shown]);

  const words = painted ? describeKerrImage(painted.stats) : "";
  const sv = shown?.v;
  const points =
    sv && outline
      ? Array.from(
          sv.shadowAlphaM,
          (a, i) =>
            `${(a / sv.unitM).toFixed(3)},${(-(sv.shadowBetaM[i] ?? 0) / sv.unitM).toFixed(3)}`,
        ).join(" ")
      : "";
  const F = IMAGE_FOV_UNITS;
  return (
    <section className="rel-kerr-image" aria-labelledby={headingId}>
      <h3 id={headingId}>Ray-traced image: what a camera would see</h3>
      <p className="rel-model">
        <Tag>Model</Tag> Light traced backwards from a distant camera through the Kerr spacetime.
        Optional thin, opaque disk on the equator from the prograde ISCO to {DISK_OUT_UNITS} GM/c²,
        its gas on circular orbits with the spin. View ±{F} GM/c² in α and β. The sky behind is art;
        the disk's colour is illustrative, but its brightening and dimming follow the redshift g
        that Rust computes for each pixel.
      </p>
      <div className="rel-kerr-image-controls">
        <label className="rel-check">
          <input type="checkbox" checked={disk} onChange={(e) => setDisk(e.target.checked)} />
          Accretion disk
        </label>
        <label className="rel-check">
          <input type="checkbox" checked={outline} onChange={(e) => setOutline(e.target.checked)} />
          Shadow outline from kerr_shadow, for comparison
        </label>
      </div>
      <p className="rel-kerr-image-status" role="status">
        {status}
      </p>
      {error ? (
        <p className="rel-error rel-kerr-image-error">The image is not available: {error}</p>
      ) : null}
      {shown && sv ? (
        <figure className="rel-kerr-image-figure">
          <div className="rel-kerr-image-frame">
            <canvas
              ref={canvasRef}
              width={shown.image.size}
              height={shown.image.size}
              data-size={shown.image.size}
              role="img"
              aria-label={`Ray-traced image at a* = ${fmt(sv.spin)}, inclination ${fmt(sv.inclinationRad / DEG)}°, ${shown.disk ? "with" : "without"} a disk, ${shown.image.size} × ${shown.image.size} pixels`}
              aria-describedby={descId}
            />
            {points ? (
              <svg
                className="rel-kerr-image-overlay"
                viewBox={`${-F} ${-F} ${2 * F} ${2 * F}`}
                aria-hidden="true"
              >
                <polygon points={points} />
              </svg>
            ) : null}
          </div>
          <figcaption>
            <ul className="rel-legend">
              <li>Black: rays that fall into the hole</li>
              {shown.disk ? <li>Glowing ring: the disk, brighter where g is larger</li> : null}
              <li>Grid and dots: an art sky, bent by the hole's gravity</li>
              {outline ? <li>Dashed line: the kerr_shadow outline</li> : null}
              {painted && painted.stats.counts.noOrbit > 0 ? (
                <li>Grey: disk with no circular orbit here (no redshift)</li>
              ) : null}
              {painted && painted.stats.counts.failed > 0 ? (
                <li>Magenta: rays the tracer could not follow</li>
              ) : null}
            </ul>
            <span className="rel-kerr-image-tags">
              <Tag>{TRACE}</Tag> <Tag>{ART}</Tag> {shown.disk ? <Tag>{COLOUR}</Tag> : null}
            </span>
          </figcaption>
          <p className="hint rel-kerr-image-time">
            {shown.image.size} × {shown.image.size} rays traced in {fmt(shown.ms / 1000, 2)} s in
            this browser.
          </p>
          <p className="rel-kerr-words" id={descId}>
            {words}
          </p>
        </figure>
      ) : null}
    </section>
  );
}
