import { useEffect, useRef, useState } from "react";
import {
  BufferGeometry,
  CanvasTexture,
  Color,
  DynamicDrawUsage,
  Float32BufferAttribute,
  PerspectiveCamera,
  Points,
  PointsMaterial,
  Scene,
  Vector3,
  WebGLRenderer,
} from "three";
import type { Vec3 } from "./physics";

/** What the view draws: a copy of the engine's last frame. */
export type ViewFrame = {
  positions: Float32Array;
  centres: readonly [Vec3, Vec3];
  masses: readonly [number, number];
};

type Props = {
  frame: ViewFrame | null;
  show: readonly [boolean, boolean];
  /** Sets the default camera distance; a change resets the view. */
  fitKpc: number;
  /**
   * Multiplies the camera distance (1 = as set by the user): the page widens the view as the
   * galaxies separate (TASK-0104). Zoom and Reset view stay relative to it.
   */
  scale?: number;
  /** Text for the view's accessible name (time and phase). */
  label: string;
};

// Art: disk tints and shapes identify the disk of origin only. Disk 1 is a round dot, disk 2 a
// square, so the legend does not rely on colour alone (WCAG 1.4.1); each disk can also be hidden.
export const DISK_COLOURS = ["#ffb45c", "#7cc4ff"] as const;
const VIEW = { azimuth: 0.5, elevation: 0.85, distance: 1 };
const LIMITS = { elevation: 1.5 };
const STEP = { angle: 0.15, zoom: 1.2 };

/** Galaxy-v1 (x, y, z), orbital plane z = 0, to Three's y-up frame (x, z, −y). */
const toThree = (p: Vec3) => new Vector3(p[0], p[2], -p[1]);

function sprite(shape: "disc" | "square"): CanvasTexture {
  const size = 32;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#fff";
    if (shape === "disc") {
      ctx.beginPath();
      ctx.arc(size / 2, size / 2, size / 2 - 2, 0, 2 * Math.PI);
      ctx.fill();
    } else ctx.fillRect(4, 4, size - 8, size - 8);
  }
  return new CanvasTexture(canvas);
}

type Engine = {
  draw: () => void;
  view: typeof VIEW;
  dispose: () => void;
};

/**
 * The two disks as Three.js points, rendered on demand (after each frame and each camera move).
 * Nothing animates by itself; the page decides when frames arrive.
 */
export function GalaxyView({ frame, show, fitKpc, scale = 1, label }: Props) {
  const wrap = useRef<HTMLDivElement>(null);
  const gl = useRef<HTMLCanvasElement>(null);
  const overlay = useRef<HTMLCanvasElement>(null);
  const engine = useRef<Engine | null>(null);
  const latest = useRef({ frame, show, scale });
  latest.current = { frame, show, scale };
  const [failure, setFailure] = useState<string | null>(null);

  useEffect(() => {
    const host = wrap.current;
    const canvas = gl.current;
    const labels = overlay.current;
    if (!host || !canvas || !labels) return;
    try {
      engine.current = createEngine(host, canvas, labels, latest);
    } catch (err) {
      setFailure(String((err as Error)?.message ?? err));
      return;
    }
    const lost = (e: Event) => {
      e.preventDefault();
      setFailure("The graphics context was lost. Reload the page to restore the view.");
    };
    canvas.addEventListener("webglcontextlost", lost);
    const observer = new ResizeObserver(() => engine.current?.draw());
    observer.observe(host);
    return () => {
      observer.disconnect();
      canvas.removeEventListener("webglcontextlost", lost);
      engine.current?.dispose();
      engine.current = null;
    };
  }, []);

  useEffect(() => {
    const e = engine.current;
    if (!e) return;
    Object.assign(e.view, VIEW, { distance: fitKpc });
    e.draw();
  }, [fitKpc]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: frame, show and scale reach draw() through `latest`.
  useEffect(() => engine.current?.draw(), [frame, show, scale]);

  const move = (change: (v: typeof VIEW) => void) => {
    const e = engine.current;
    if (!e) return;
    change(e.view);
    e.view.elevation = Math.max(-LIMITS.elevation, Math.min(LIMITS.elevation, e.view.elevation));
    e.view.distance = Math.max(fitKpc / 20, Math.min(fitKpc * 10, e.view.distance));
    e.draw();
    // For tests and debugging: the camera state, rounded.
    if (wrap.current) {
      const { azimuth, elevation, distance } = e.view;
      wrap.current.dataset.view = [azimuth, elevation, distance].map((x) => x.toFixed(3)).join(" ");
    }
  };
  const rotate = (d: number) => move((v) => (v.azimuth += d));
  const tilt = (d: number) => move((v) => (v.elevation += d));
  const zoom = (f: number) => move((v) => (v.distance *= f));
  const reset = () => move((v) => Object.assign(v, VIEW, { distance: fitKpc }));

  const keys = (e: React.KeyboardEvent) => {
    const actions: Record<string, () => void> = {
      ArrowLeft: () => rotate(-STEP.angle),
      ArrowRight: () => rotate(STEP.angle),
      ArrowUp: () => tilt(STEP.angle),
      ArrowDown: () => tilt(-STEP.angle),
      "+": () => zoom(1 / STEP.zoom),
      "=": () => zoom(1 / STEP.zoom),
      "-": () => zoom(STEP.zoom),
      Home: reset,
    };
    const act = actions[e.key];
    if (!act || e.altKey || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    act();
  };

  const drag = useRef<{ x: number; y: number } | null>(null);
  const down = (e: React.PointerEvent) => {
    drag.current = { x: e.clientX, y: e.clientY };
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
  };
  const pointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    d.x = e.clientX;
    d.y = e.clientY;
    move((v) => {
      v.azimuth -= dx * 0.01;
      v.elevation += dy * 0.01;
    });
  };

  return (
    <div className="gal-view">
      <div
        ref={wrap}
        className="rel-canvas gal-canvas"
        role="application"
        aria-roledescription="3D galaxy view"
        aria-label={`Galaxy encounter view. ${label}`}
        aria-describedby="gal-view-help"
        // biome-ignore lint/a11y/noNoninteractiveTabindex: role="application" is interactive; keys are documented in #gal-view-help.
        tabIndex={0}
        onKeyDown={keys}
        onPointerDown={down}
        onPointerMove={pointerMove}
        onPointerUp={() => {
          drag.current = null;
        }}
        onPointerCancel={() => {
          drag.current = null;
        }}
      >
        <canvas ref={gl} />
        <canvas ref={overlay} />
        {failure ? (
          <p className="rel-canvas-state" role="alert">
            3D view unavailable: {failure} The summary beside it still updates.
          </p>
        ) : null}
      </div>
      <p id="gal-view-help" className="hint">
        Drag, or focus the view and use the arrow keys, to turn it; + and − zoom; Home resets. Every
        camera control also has a button.
      </p>
      <fieldset className="gal-tools">
        <legend className="sr-only">Camera</legend>
        <button type="button" className="btn" onClick={() => rotate(-STEP.angle)}>
          Turn left
        </button>
        <button type="button" className="btn" onClick={() => rotate(STEP.angle)}>
          Turn right
        </button>
        <button type="button" className="btn" onClick={() => tilt(STEP.angle)}>
          Tilt up
        </button>
        <button type="button" className="btn" onClick={() => tilt(-STEP.angle)}>
          Tilt down
        </button>
        <button type="button" className="btn" onClick={() => zoom(1 / STEP.zoom)}>
          Zoom in
        </button>
        <button type="button" className="btn" onClick={() => zoom(STEP.zoom)}>
          Zoom out
        </button>
        <button type="button" className="btn" onClick={reset}>
          Reset view
        </button>
      </fieldset>
    </div>
  );
}

function createEngine(
  host: HTMLDivElement,
  canvas: HTMLCanvasElement,
  labels: HTMLCanvasElement,
  latest: React.RefObject<{
    frame: ViewFrame | null;
    show: readonly [boolean, boolean];
    scale: number;
  }>,
): Engine {
  const context = canvas.getContext("webgl2", { antialias: true });
  const ctx = labels.getContext("2d");
  if (!context || !ctx) throw new Error("WebGL 2 graphics are not available in this browser.");
  const renderer = new WebGLRenderer({ canvas, context });
  renderer.setClearColor(new Color("#05070c"), 1);
  const camera = new PerspectiveCamera(45, 1, 0.01, 1e5);
  const view = { ...VIEW };
  const scene = new Scene();
  const textures = [sprite("disc"), sprite("square")];
  const disks = DISK_COLOURS.map((colour, i) => {
    const geometry = new BufferGeometry();
    const material = new PointsMaterial({
      color: new Color(colour),
      size: i === 0 ? 4 : 4.5,
      sizeAttenuation: false,
      map: textures[i] ?? null,
      alphaTest: 0.5,
      transparent: false,
    });
    const points = new Points(geometry, material);
    // Both disks are drawn whole; skipping the culling test also skips a bounding-sphere pass
    // over every particle for each new frame.
    points.frustumCulled = false;
    scene.add(points);
    return { geometry, material, points, n: -1 };
  });
  let width = 0;
  let height = 0;
  const projected = new Vector3();
  // The frame last copied to the GPU buffers: camera moves redraw without copying it again.
  let uploaded: ViewFrame | null = null;

  function upload(frame: ViewFrame) {
    if (frame === uploaded) return;
    uploaded = frame;
    const n = frame.positions.length / 6;
    disks.forEach((d, disk) => {
      if (d.n !== n) {
        const attr = new Float32BufferAttribute(new Float32Array(3 * n), 3);
        attr.setUsage(DynamicDrawUsage);
        d.geometry.setAttribute("position", attr);
        d.n = n;
      }
      const attr = d.geometry.getAttribute("position") as Float32BufferAttribute;
      const out = attr.array as Float32Array;
      const src = frame.positions;
      for (let i = 0; i < n; i++) {
        const k = 3 * (disk * n + i);
        out[3 * i] = src[k] as number;
        out[3 * i + 1] = src[k + 2] as number;
        out[3 * i + 2] = -(src[k + 1] as number);
      }
      attr.needsUpdate = true;
    });
  }

  function draw() {
    const { frame, show, scale } = latest.current;
    const w = host.clientWidth;
    const h = host.clientHeight;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    if (w !== width || h !== height || labels.width !== Math.round(w * ratio)) {
      width = w;
      height = h;
      renderer.setPixelRatio(ratio);
      renderer.setSize(w, h, false);
      labels.width = Math.round(w * ratio);
      labels.height = Math.round(h * ratio);
      camera.aspect = w / Math.max(1, h);
      camera.updateProjectionMatrix();
    }
    // Look at the centre of mass of the two galaxies.
    let target = new Vector3();
    if (frame) {
      upload(frame);
      const [a, b] = frame.centres;
      const [m1, m2] = frame.masses;
      target = toThree(a)
        .multiplyScalar(m1 / (m1 + m2))
        .add(toThree(b).multiplyScalar(m2 / (m1 + m2)));
    }
    disks.forEach((d, i) => {
      d.points.visible = frame !== null && show[i] === true;
    });
    const { azimuth, elevation } = view;
    const distance = view.distance * scale;
    camera.position.set(
      target.x + distance * Math.cos(elevation) * Math.sin(azimuth),
      target.y + distance * Math.sin(elevation),
      target.z + distance * Math.cos(elevation) * Math.cos(azimuth),
    );
    camera.lookAt(target);
    camera.updateMatrixWorld();
    renderer.render(scene, camera);

    // For tests: the camera distance in use and how many centres land inside the view.
    host.dataset.cameraDistance = distance.toFixed(1);
    host.dataset.centresInView = String(
      frame
        ? frame.centres.filter((c) => {
            projected.copy(toThree(c)).project(camera);
            return Math.abs(projected.x) <= 1 && Math.abs(projected.y) <= 1 && projected.z <= 1;
          }).length
        : 0,
    );
    ctx?.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx?.clearRect(0, 0, width, height);
    if (!frame || !ctx) return;
    ctx.font = `600 ${width < 480 ? 12 : 13}px system-ui`;
    ctx.textBaseline = "middle";
    frame.centres.forEach((c, i) => {
      projected.copy(toThree(c)).project(camera);
      if (projected.z > 1 || projected.z < -1) return;
      const x = ((projected.x + 1) / 2) * width;
      const y = ((1 - projected.y) / 2) * height;
      // Centre marker: a white cross, then a backed label.
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x - 6, y);
      ctx.lineTo(x + 6, y);
      ctx.moveTo(x, y - 6);
      ctx.lineTo(x, y + 6);
      ctx.stroke();
      const text = `Centre ${i + 1}`;
      const tw = ctx.measureText(text).width + 10;
      ctx.fillStyle = "rgba(5, 7, 12, 0.82)";
      ctx.fillRect(x + 8, y - 10, tw, 20);
      ctx.fillStyle = "#f2f5fa";
      ctx.fillText(text, x + 13, y);
    });
  }

  draw();
  return {
    draw,
    view,
    dispose() {
      for (const d of disks) {
        d.geometry.dispose();
        d.material.dispose();
      }
      for (const t of textures) t.dispose();
      renderer.dispose();
      // Release the context at once when the view has left the document (a route change), as
      // stars/StarMap.tsx does; a StrictMode remount keeps the canvas, and its context, in place.
      if (!canvas.isConnected) renderer.forceContextLoss();
    },
  };
}
