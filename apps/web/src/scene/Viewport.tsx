import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ViewportProps } from "../model";
import { type Camera, createPlate, type Layers } from "./plate";
import {
  baseOf,
  extentOf,
  fitAll,
  fitInner,
  fitSelected,
  kindOf,
  originOf,
  primariesOf,
  scaleBar,
  step,
} from "./scale";
import "./scene.css";

const initial: Camera = { tilt: 50, span: null, follow: false };
// A touch or click that travels further than this is a pan or pinch, not a pick.
const TAP_SLOP_PX = 10;

type Status = "ok" | "lost" | "failed";

// Camera changes are applied instantly (no easing), so the view already respects
// prefers-reduced-motion. There is deliberately no wheel or drag camera control: every camera
// operation is a button, and page scroll and pinch zoom stay with the browser.
export function Viewport(props: ViewportProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const overlay = useRef<HTMLCanvasElement>(null);
  const plate = useRef<ReturnType<typeof createPlate> | null>(null);
  const [camera, setCamera] = useState<Camera>(initial);
  const [status, setStatus] = useState<Status>("ok");
  const [generation, setGeneration] = useState(0);
  const [trails, setTrails] = useState(true);
  const [merged, setMerged] = useState(false);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const layers: Layers = { trails };
  const latest = useRef({ props, camera, layers });
  useLayoutEffect(() => {
    latest.current = { props, camera, layers: { trails } };
    plate.current?.draw(props, camera, { trails });
  }, [props, camera, trails]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: generation remounts the canvases.
  useEffect(() => {
    const view = canvas.current;
    const names = overlay.current;
    if (!view || !names) return;
    function redraw() {
      plate.current?.draw(latest.current.props, latest.current.camera, latest.current.layers);
    }
    function lost(e: Event) {
      // preventDefault tells the browser we will handle webglcontextrestored.
      e.preventDefault();
      setStatus("lost");
    }
    function restored() {
      setStatus("ok");
      redraw();
    }
    let down: { id: number; x: number; y: number } | null = null;
    function press(e: PointerEvent) {
      down = e.isPrimary && e.button === 0 ? { id: e.pointerId, x: e.offsetX, y: e.offsetY } : null;
    }
    function release(e: PointerEvent) {
      const start = down;
      down = null;
      if (!start || start.id !== e.pointerId) return;
      if (Math.hypot(e.offsetX - start.x, e.offsetY - start.y) > TAP_SLOP_PX) return;
      const index = plate.current?.pick(e.offsetX, e.offsetY);
      if (index !== undefined) latest.current.props.onSelect(index);
    }
    function cancel() {
      down = null;
    }
    function hover(e: PointerEvent) {
      if (e.pointerType !== "mouse" || !names) return;
      names.style.cursor =
        plate.current?.pick(e.offsetX, e.offsetY) === undefined ? "default" : "pointer";
    }
    function resize() {
      if (view) setSize({ width: view.clientWidth, height: view.clientHeight });
      redraw();
    }
    try {
      plate.current = createPlate(view, names, setMerged);
      resize();
    } catch (error) {
      console.error("Could not initialize the orbital view", error);
      plate.current?.dispose();
      plate.current = null;
      setStatus("failed");
      return;
    }
    const observer = new ResizeObserver(resize);
    observer.observe(view);
    view.addEventListener("webglcontextlost", lost);
    view.addEventListener("webglcontextrestored", restored);
    // Passive listeners, no preventDefault and default touch-action: pinch zoom and
    // page scroll keep working on touch screens. A second finger cancels the pick.
    names.addEventListener("pointerdown", press, { passive: true });
    names.addEventListener("pointerup", release, { passive: true });
    names.addEventListener("pointercancel", cancel, { passive: true });
    names.addEventListener("pointermove", hover, { passive: true });
    return () => {
      observer.disconnect();
      view.removeEventListener("webglcontextlost", lost);
      view.removeEventListener("webglcontextrestored", restored);
      names.removeEventListener("pointerdown", press);
      names.removeEventListener("pointerup", release);
      names.removeEventListener("pointercancel", cancel);
      names.removeEventListener("pointermove", hover);
      plate.current?.dispose();
      plate.current = null;
    };
  }, [generation]);

  function retry() {
    setStatus("ok");
    setGeneration((g) => g + 1);
  }

  if (status === "failed")
    return (
      <div className="plate-error">
        <p role="alert">
          The 3D view needs WebGL 2. You can still select a body and inspect its data.
        </p>
        <button type="button" className="plate-action" onClick={retry}>
          Retry 3D view
        </button>
      </div>
    );

  const { tilt, span, follow } = camera;
  const { snapshot, selected, trueScale, guides } = props;
  const view = span ?? extentOf(snapshot.bodies);
  const closer = step(view, -1);
  const wider = step(view, 1);
  const base = baseOf(size.width, size.height, tilt);
  const bar = base > 0 ? scaleBar(view / base, Math.min(140, size.width / 3)) : undefined;
  const empty = snapshot.bodies.length === 0;
  const hasGenerated = snapshot.bodies.some((b) => b.generated);
  // Fail visibly: bodies the plate skips for non-finite values are named here.
  const invalid = snapshot.bodies
    .filter((b) => !b.positionM.every(Number.isFinite) || !Number.isFinite(b.radiusM))
    .map((b) => b.name);
  // Frame origin: the heaviest star; index 0 ("Sun") when bodies carry no kind.
  const origin = originOf(snapshot.bodies);
  const originName = snapshot.bodies[origin]?.name ?? "Sun";
  const starColours = snapshot.bodies.some(
    (b, i) => kindOf(snapshot.bodies, i) === "star" && typeof b.teffK === "number",
  );
  const multiStar = primariesOf(snapshot.bodies).length > 1;
  const blackHoles = snapshot.bodies.some((b) => b.kind === "blackHole");
  // Follow falls back to the origin when the selection is the origin, missing or not drawable.
  const target = selected !== origin ? snapshot.bodies[selected] : undefined;
  const sunOk = snapshot.bodies[origin]?.positionM.every(Number.isFinite) ?? false;
  const centred = follow && sunOk && target?.positionM.every(Number.isFinite) ? target : undefined;
  return (
    <div className="orbit-plate" key={generation}>
      <div aria-hidden="true">
        <canvas ref={canvas} />
        <canvas ref={overlay} />
      </div>
      <ul className="plate-legend" aria-label="View legend">
        <li>
          {trueScale
            ? "True scale: sizes and distances share one scale; locator dots mark sub-pixel bodies"
            : "Enhanced marker sizes, not to scale (positions are to scale)"}
        </li>
        {guides && !empty && (
          <li>
            <span className="legend-ring" aria-hidden="true" />
            {multiStar
              ? " Initial reference circles around each host star (not measured orbits)"
              : " Initial reference circles (not measured orbits)"}
          </li>
        )}
        {trails && !empty && (
          <li>
            <span className="legend-trail" aria-hidden="true" /> Sampled simulated history (this
            run)
          </li>
        )}
        {follow && (
          <li>
            {centred
              ? `Centered on ${centred.name}`
              : `Centered on ${originName} (select another body to follow it)`}
          </li>
        )}
        {merged && !empty && (
          <li>Merged labels mark bodies drawn on top of each other; zoom in or use Fit selected</li>
        )}
        {starColours && (
          <li>
            <span className="legend-star" aria-hidden="true" /> Star colours: approximate perceived
            colour from T_eff (blackbody, CIE 1931); glow is art
          </li>
        )}
        {blackHoles && (
          <li>
            <span className="legend-hole" aria-hidden="true" /> Black hole: illustration, lensing
            not simulated
          </li>
        )}
        {hasGenerated && (
          <li>
            <span className="legend-diamond" aria-hidden="true" /> Generated body, dashed circle
            (not catalog data)
          </li>
        )}
        {invalid.length > 0 && (
          <li className="legend-error">
            Not drawn, invalid position or radius: {invalid.join(", ")}
          </li>
        )}
      </ul>
      {empty && (
        <p className="plate-notice" role="status">
          No bodies to display.
        </p>
      )}
      {status === "lost" && (
        <div className="plate-notice" role="alert">
          <p>The graphics context was lost. Waiting for the browser to restore it.</p>
          <button type="button" className="plate-action" onClick={retry}>
            Restart 3D view
          </button>
        </div>
      )}
      <div className="plate-dock">
        <fieldset className="plate-tools plate-camera" aria-label="Camera">
          <button
            type="button"
            aria-label="Zoom out"
            title="Zoom out"
            disabled={wider === undefined}
            onClick={() => wider !== undefined && setCamera({ ...camera, span: wider })}
          >
            −
          </button>
          <button
            type="button"
            aria-label="Zoom in"
            title="Zoom in"
            disabled={closer === undefined}
            onClick={() => closer !== undefined && setCamera({ ...camera, span: closer })}
          >
            +
          </button>
          <button
            type="button"
            aria-label="Decrease tilt"
            title="Decrease tilt"
            disabled={tilt <= 0}
            onClick={() => setCamera({ ...camera, tilt: tilt - 10 })}
          >
            ⌃
          </button>
          <span>Tilt {tilt}°</span>
          <button
            type="button"
            aria-label="Increase tilt"
            title="Increase tilt"
            disabled={tilt >= 70}
            onClick={() => setCamera({ ...camera, tilt: tilt + 10 })}
          >
            ⌄
          </button>
          <button
            type="button"
            aria-label="Reset camera"
            title="Reset camera"
            onClick={() => setCamera(initial)}
          >
            ⟲
          </button>
        </fieldset>
        <fieldset className="plate-tools plate-options" aria-label="View">
          <span className="option-label">Center</span>
          <button
            type="button"
            aria-pressed={!follow}
            onClick={() => setCamera({ ...camera, follow: false })}
          >
            {originName}
          </button>
          <button
            type="button"
            aria-pressed={follow}
            title="Keep the selected body in the centre without changing scale"
            onClick={() => setCamera({ ...camera, follow: true })}
          >
            Selected
          </button>
          <button type="button" aria-pressed={trails} onClick={() => setTrails(!trails)}>
            Trails <span aria-hidden="true">{trails ? "on" : "off"}</span>
          </button>
        </fieldset>
        <fieldset className="plate-tools plate-options plate-fit" aria-label="Fit view">
          <button
            type="button"
            title={`Centre on ${originName} and show every body and star`}
            disabled={empty}
            onClick={() => setCamera({ ...camera, follow: false, span: fitAll(snapshot.bodies) })}
          >
            Fit all
          </button>
          <button
            type="button"
            title={`Centre on ${originName} and show the bodies that started within 2.5 au`}
            disabled={empty}
            onClick={() => setCamera({ ...camera, follow: false, span: fitInner(snapshot.bodies) })}
          >
            Fit inner
          </button>
          <button
            type="button"
            title="Centre on the selected body and show its satellites or its primary"
            disabled={empty}
            onClick={() =>
              setCamera({
                ...camera,
                follow: selected !== origin,
                span: fitSelected(snapshot.bodies, selected),
              })
            }
          >
            Fit selected
          </button>
        </fieldset>
        {bar && (
          <figure
            className="plate-scale"
            title="Horizontal distances in the reference plane; vertical ones are foreshortened by tilt"
          >
            <span className="scale-bar" style={{ width: `${bar.px}px` }} aria-hidden="true" />
            <figcaption>
              {bar.label} <span>({bar.detail})</span>
            </figcaption>
          </figure>
        )}
      </div>
    </div>
  );
}
