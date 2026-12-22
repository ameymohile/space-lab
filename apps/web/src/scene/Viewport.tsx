import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ViewportProps } from "../model";
import { type Camera, createPlate } from "./plate";
import "./scene.css";

const initial = { tilt: 50, zoom: 1 };

export function Viewport(props: ViewportProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const overlay = useRef<HTMLCanvasElement>(null);
  const plate = useRef<ReturnType<typeof createPlate> | null>(null);
  const [camera, setCamera] = useState<Camera>(initial);
  const [failed, setFailed] = useState(false);
  const latest = useRef({ props, camera });
  useLayoutEffect(() => {
    latest.current = { props, camera };
    plate.current?.draw(props, camera);
  }, [props, camera]);

  useEffect(() => {
    const view = canvas.current;
    const names = overlay.current;
    if (!view || !names || failed) return;
    const lost = () => setFailed(true);
    function resize() {
      plate.current?.draw(latest.current.props, latest.current.camera);
    }
    function pick(e: PointerEvent) {
      if (e.button !== 0) return;
      const index = plate.current?.pick(e.offsetX, e.offsetY);
      if (index !== undefined) latest.current.props.onSelect(index);
    }
    function move(e: PointerEvent) {
      if (names)
        names.style.cursor =
          plate.current?.pick(e.offsetX, e.offsetY) === undefined ? "default" : "pointer";
    }
    try {
      plate.current = createPlate(view, names);
      resize();
    } catch (error) {
      console.error("Could not initialize the orbital view", error);
      plate.current?.dispose();
      plate.current = null;
      lost();
      return;
    }
    const observer = new ResizeObserver(resize);
    observer.observe(view);
    view.addEventListener("webglcontextlost", lost);
    names.addEventListener("pointerup", pick);
    names.addEventListener("pointermove", move);
    return () => {
      observer.disconnect();
      view.removeEventListener("webglcontextlost", lost);
      names.removeEventListener("pointerup", pick);
      names.removeEventListener("pointermove", move);
      plate.current?.dispose();
      plate.current = null;
    };
  }, [failed]);

  if (failed)
    return (
      <div className="plate-error">
        <p role="alert">
          The 3D view needs WebGL 2. You can still select a body and inspect its data.
        </p>
        <button
          type="button"
          onClick={() => {
            setFailed(false);
          }}
        >
          Retry 3D view
        </button>
      </div>
    );

  const { tilt, zoom } = camera;
  return (
    <div className="orbit-plate">
      <div aria-hidden="true">
        <canvas ref={canvas} />
        <canvas ref={overlay} />
      </div>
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
