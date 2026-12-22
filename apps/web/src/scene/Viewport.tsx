import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ViewportProps } from "../model";
import { type Camera, createPlate } from "./plate";
import "./scene.css";

const initial = { tilt: 50, zoom: 1 };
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
  const latest = useRef({ props, camera });
  useLayoutEffect(() => {
    latest.current = { props, camera };
    plate.current?.draw(props, camera);
  }, [props, camera]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: generation remounts the canvases.
  useEffect(() => {
    const view = canvas.current;
    const names = overlay.current;
    if (!view || !names) return;
    function redraw() {
      plate.current?.draw(latest.current.props, latest.current.camera);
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
    try {
      plate.current = createPlate(view, names);
      redraw();
    } catch (error) {
      console.error("Could not initialize the orbital view", error);
      plate.current?.dispose();
      plate.current = null;
      setStatus("failed");
      return;
    }
    const observer = new ResizeObserver(redraw);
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

  const { tilt, zoom } = camera;
  const { snapshot, trueScale, guides } = props;
  const empty = snapshot.bodies.length === 0;
  const hasGenerated = snapshot.bodies.some((b) => b.generated);
  // Fail visibly: bodies the plate skips for non-finite values are named here.
  const invalid = snapshot.bodies
    .filter((b) => !b.positionM.every(Number.isFinite) || !Number.isFinite(b.radiusM))
    .map((b) => b.name);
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
            <span className="legend-ring" aria-hidden="true" /> Initial reference circles (not
            measured orbits)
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
      <fieldset className="plate-tools" aria-label="Camera">
        <button
          type="button"
          aria-label="Zoom out"
          title="Zoom out"
          disabled={zoom <= 0.5}
          onClick={() => setCamera({ tilt, zoom: zoom - 0.25 })}
        >
          −
        </button>
        <button
          type="button"
          aria-label="Zoom in"
          title="Zoom in"
          disabled={zoom >= 3}
          onClick={() => setCamera({ tilt, zoom: zoom + 0.25 })}
        >
          +
        </button>
        <button
          type="button"
          aria-label="Decrease tilt"
          title="Decrease tilt"
          disabled={tilt <= 0}
          onClick={() => setCamera({ tilt: tilt - 10, zoom })}
        >
          ⌃
        </button>
        <span>Tilt {tilt}°</span>
        <button
          type="button"
          aria-label="Increase tilt"
          title="Increase tilt"
          disabled={tilt >= 70}
          onClick={() => setCamera({ tilt: tilt + 10, zoom })}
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
    </div>
  );
}
