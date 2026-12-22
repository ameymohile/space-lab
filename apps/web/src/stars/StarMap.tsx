import { useEffect, useRef, useState } from "react";
import {
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  Line,
  LineBasicMaterial,
  LineLoop,
  Mesh,
  MeshBasicMaterial,
  OctahedronGeometry,
  PerspectiveCamera,
  Scene,
  SphereGeometry,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer,
} from "three";
import type { Kind } from "./catalog";

/** One plotted object. `xyzPc` is on ICRS axes (x to RA 0h, z to the north celestial pole). */
export type MapStar = {
  id: string;
  name: string;
  kind: Kind;
  xyzPc: readonly [number, number, number];
  /** sRGB colour in [0, 1]^3 ("approximate colour"), or null when none is claimed. */
  rgb: readonly [number, number, number] | null;
  /** Lower draws its label first when labels compete for space (e.g. brightness order). */
  labelRank: number;
};

type Props = {
  stars: readonly MapStar[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  /** Accessible name of the selected object, for the map's label. */
  selectedName: string | null;
};

export const RINGS_PC = [1, 2, 3, 4, 5] as const;
const VIEW = { azimuth: 0.6, elevation: 0.45, distance: 13 };
const LIMITS = { elevation: 1.45, near: 3, far: 30 };
const STEP = { angle: 0.15, zoom: 1.15 };
const NO_COLOUR_WD = "#dfe6f0";
const NO_COLOUR_BD = "#c08aa8";
const PICK_PX = 20;

/** ICRS (x, y, z) to Three's y-up frame: (x, z, −y). A proper rotation, so handedness is kept. */
const toThree = (p: readonly [number, number, number]) => new Vector3(p[0], p[2], -p[1]);

type View = typeof VIEW;
type Engine = {
  draw: () => void;
  view: View;
  pick: (x: number, y: number) => string | undefined;
  dispose: () => void;
};

/**
 * Sun-centred 3D map of the catalogue. Static geometry rendered on demand: nothing animates on
 * its own, so there is no motion to reduce. Marker size is fixed per kind and does not represent
 * physical radius. Labels and the selection reticle are drawn on a 2D overlay canvas.
 */
export function StarMap({ stars, selectedId, onSelect, selectedName }: Props) {
  const wrap = useRef<HTMLDivElement>(null);
  const gl = useRef<HTMLCanvasElement>(null);
  const overlay = useRef<HTMLCanvasElement>(null);
  const engine = useRef<Engine | null>(null);
  const latest = useRef({ stars, selectedId });
  latest.current = { stars, selectedId };
  const [failure, setFailure] = useState<string | null>(null);
  const [selectedAt, setSelectedAt] = useState<{ x: number; y: number } | null>(null);

  useEffect(() => {
    const host = wrap.current;
    const canvas = gl.current;
    const labels = overlay.current;
    if (!host || !canvas || !labels) return;
    try {
      engine.current = createEngine(host, canvas, labels, latest, setSelectedAt);
    } catch (err) {
      setFailure(String((err as Error)?.message ?? err));
      return;
    }
    const lost = (e: Event) => {
      e.preventDefault();
      setFailure("The graphics context was lost. Reload the page to restore the map.");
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

  // Redraw whenever the data or the selection changes (on demand, never in a loop).
  // biome-ignore lint/correctness/useExhaustiveDependencies: stars and selectedId reach draw() through `latest`.
  useEffect(() => engine.current?.draw(), [stars, selectedId]);

  const move = (change: (v: View) => void) => {
    const e = engine.current;
    if (!e) return;
    change(e.view);
    e.view.elevation = Math.max(-LIMITS.elevation, Math.min(LIMITS.elevation, e.view.elevation));
    e.view.distance = Math.max(LIMITS.near, Math.min(LIMITS.far, e.view.distance));
    e.draw();
  };
  const rotate = (d: number) => move((v) => (v.azimuth += d));
  const tilt = (d: number) => move((v) => (v.elevation += d));
  const zoom = (f: number) => move((v) => (v.distance *= f));
  const reset = () => move((v) => Object.assign(v, VIEW));

  const step = (dir: 1 | -1) => {
    if (stars.length === 0) return;
    const i = stars.findIndex((s) => s.id === selectedId);
    const next = i < 0 ? (dir > 0 ? 0 : stars.length - 1) : (i + dir + stars.length) % stars.length;
    onSelect((stars[next] as MapStar).id);
  };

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
      n: () => step(1),
      N: () => step(1),
      p: () => step(-1),
      P: () => step(-1),
    };
    const act = actions[e.key];
    if (!act || e.altKey || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    act();
  };

  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const down = (e: React.PointerEvent) => {
    drag.current = { x: e.clientX, y: e.clientY, moved: false };
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
  };
  const pointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (!d.moved && Math.hypot(dx, dy) < 4) return;
    d.moved = true;
    d.x = e.clientX;
    d.y = e.clientY;
    move((v) => {
      v.azimuth -= dx * 0.01;
      v.elevation += dy * 0.01;
    });
  };
  const up = (e: React.PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (!d || d.moved) return;
    const box = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const id = engine.current?.pick(e.clientX - box.left, e.clientY - box.top);
    if (id) onSelect(id);
  };

  return (
    <div className="stars-map">
      <div
        ref={wrap}
        className="stars-canvas"
        role="application"
        aria-roledescription="3D star map"
        aria-label={`Star map centred on the Sun. ${
          selectedName ? `Selected: ${selectedName}.` : "Nothing selected."
        }`}
        aria-describedby="stars-map-help"
        // biome-ignore lint/a11y/noNoninteractiveTabindex: role="application" is interactive; keys are documented in #stars-map-help.
        tabIndex={0}
        onKeyDown={keys}
        onPointerDown={down}
        onPointerMove={pointerMove}
        onPointerUp={up}
        onPointerCancel={() => {
          drag.current = null;
        }}
        data-selected={selectedId ?? ""}
        data-selected-x={selectedAt ? selectedAt.x.toFixed(1) : ""}
        data-selected-y={selectedAt ? selectedAt.y.toFixed(1) : ""}
      >
        <canvas ref={gl} />
        <canvas ref={overlay} className="stars-overlay" />
        {failure && (
          <p className="stars-map-failure" role="alert">
            3D map unavailable: {failure} The table below lists every object.
          </p>
        )}
      </div>
      <p id="stars-map-help" className="stars-help">
        Drag, or use the arrow keys, to turn the view; + and − zoom; Home resets. N and P select the
        next or previous object by distance. Every control also has a button.
      </p>
      <fieldset className="stars-tools" aria-label="Camera">
        <legend className="sr-only">Camera</legend>
        <button type="button" onClick={() => rotate(-STEP.angle)}>
          Turn left
        </button>
        <button type="button" onClick={() => rotate(STEP.angle)}>
          Turn right
        </button>
        <button type="button" onClick={() => tilt(STEP.angle)}>
          Tilt up
        </button>
        <button type="button" onClick={() => tilt(-STEP.angle)}>
          Tilt down
        </button>
        <button type="button" onClick={() => zoom(1 / STEP.zoom)}>
          Zoom in
        </button>
        <button type="button" onClick={() => zoom(STEP.zoom)}>
          Zoom out
        </button>
        <button type="button" onClick={reset}>
          Reset view
        </button>
      </fieldset>
      <fieldset className="stars-tools" aria-label="Step through objects">
        <legend className="sr-only">Step through objects</legend>
        <button type="button" onClick={() => step(-1)}>
          Previous object
        </button>
        <button type="button" onClick={() => step(1)}>
          Next object
        </button>
      </fieldset>
    </div>
  );
}

function ringGeometry(radius: number) {
  const points: number[] = [];
  for (let i = 0; i < 128; i++) {
    const a = (i / 128) * 2 * Math.PI;
    points.push(radius * Math.cos(a), 0, radius * Math.sin(a));
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(points, 3));
  return g;
}

function segment(a: Vector3, b: Vector3) {
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute([a.x, a.y, a.z, b.x, b.y, b.z], 3));
  return g;
}

function createEngine(
  host: HTMLDivElement,
  canvas: HTMLCanvasElement,
  labels: HTMLCanvasElement,
  latest: React.RefObject<{ stars: readonly MapStar[]; selectedId: string | null }>,
  onSelectedAt: (p: { x: number; y: number } | null) => void,
): Engine {
  const context = canvas.getContext("webgl2", { antialias: true });
  const ctx = labels.getContext("2d");
  if (!context || !ctx) throw new Error("WebGL 2 graphics are not available in this browser.");
  const renderer = new WebGLRenderer({ canvas, context });
  renderer.setClearColor(new Color("#080b12"), 1);
  const camera = new PerspectiveCamera(45, 1, 0.05, 200);
  const view: View = { ...VIEW };
  const disposables: { dispose: () => void }[] = [];
  const keep = <T extends { dispose: () => void }>(x: T) => {
    disposables.push(x);
    return x;
  };

  // Static guides: distance rings in the equatorial plane and the celestial pole axis.
  const guides = new Scene();
  const ringMaterial = keep(new LineBasicMaterial({ color: "#697b91" }));
  for (const r of RINGS_PC) guides.add(new LineLoop(keep(ringGeometry(r)), ringMaterial));
  const axisMaterial = keep(new LineBasicMaterial({ color: "#4b5a6e" }));
  guides.add(new Line(keep(segment(new Vector3(0, -5, 0), new Vector3(0, 5, 0))), axisMaterial));
  guides.add(new Line(keep(segment(new Vector3(0, 0, 0), new Vector3(5, 0, 0))), axisMaterial));

  // Objects, rebuilt when the star list changes.
  const objects = new Scene();
  const sphere = keep(new SphereGeometry(0.09, 16, 12));
  const small = keep(new SphereGeometry(0.06, 12, 8));
  const diamond = keep(new OctahedronGeometry(0.1));
  const dropMaterial = keep(new LineBasicMaterial({ color: "#36435a" }));
  let built: readonly MapStar[] | null = null;
  let builtDisposables: { dispose: () => void }[] = [];
  const positions = new Map<string, Vector3>();

  function build(stars: readonly MapStar[]) {
    for (const d of builtDisposables) d.dispose();
    builtDisposables = [];
    objects.clear();
    positions.clear();
    const sun = new MeshBasicMaterial({ color: new Color("#fff4e0") });
    builtDisposables.push(sun);
    objects.add(new Mesh(sphere, sun));
    for (const s of stars) {
      const p = toThree(s.xyzPc);
      positions.set(s.id, p);
      const colour = s.rgb
        ? new Color().setRGB(s.rgb[0], s.rgb[1], s.rgb[2], SRGBColorSpace)
        : new Color(s.kind === "white dwarf" ? NO_COLOUR_WD : NO_COLOUR_BD);
      const material = new MeshBasicMaterial({ color: colour });
      builtDisposables.push(material);
      const geometry = s.kind === "star" ? sphere : s.kind === "white dwarf" ? small : diamond;
      const mesh = new Mesh(geometry, material);
      mesh.position.copy(p);
      objects.add(mesh);
      const drop = segment(p, new Vector3(p.x, 0, p.z));
      builtDisposables.push(drop);
      objects.add(new Line(drop, dropMaterial));
    }
    built = stars;
  }

  let width = 0;
  let height = 0;
  let screen: { id: string; x: number; y: number; box?: Box }[] = [];
  const projected = new Vector3();

  function toScreen(p: Vector3) {
    projected.copy(p).project(camera);
    if (projected.z > 1 || projected.z < -1) return null;
    return { x: ((projected.x + 1) / 2) * width, y: ((1 - projected.y) / 2) * height };
  }

  function draw() {
    const { stars, selectedId } = latest.current;
    if (built !== stars) build(stars);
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
    const { azimuth, elevation, distance } = view;
    camera.position.set(
      distance * Math.cos(elevation) * Math.sin(azimuth),
      distance * Math.sin(elevation),
      distance * Math.cos(elevation) * Math.cos(azimuth),
    );
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();
    renderer.autoClear = true;
    renderer.render(guides, camera);
    renderer.autoClear = false;
    renderer.render(objects, camera);

    ctx?.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx?.clearRect(0, 0, width, height);
    screen = [];
    const taken: Box[] = [];
    const label = (text: string, x: number, y: number, colour: string, weight = 500) => {
      if (!ctx) return undefined;
      ctx.font = `${weight} ${width < 480 ? 12 : 13}px system-ui`;
      const tw = ctx.measureText(text).width + 10;
      const candidates: Box[] = [
        { left: x + 8, top: y - 10, width: tw, height: 20 },
        { left: x - 8 - tw, top: y - 10, width: tw, height: 20 },
        { left: x - tw / 2, top: y + 8, width: tw, height: 20 },
        { left: x - tw / 2, top: y - 28, width: tw, height: 20 },
      ];
      const box = candidates.find(
        (b) =>
          b.left >= 0 &&
          b.top >= 0 &&
          b.left + b.width <= width &&
          b.top + b.height <= height &&
          !taken.some((t) => overlaps(t, b)),
      );
      if (!box) return undefined;
      taken.push(box);
      // Opaque-enough backing keeps labels legible over guide lines (DESIGN_SYSTEM: instrument labels).
      ctx.fillStyle = "rgba(8, 11, 18, 0.82)";
      ctx.fillRect(box.left, box.top, box.width, box.height);
      ctx.fillStyle = colour;
      ctx.textBaseline = "middle";
      ctx.textAlign = "left";
      ctx.fillText(text, box.left + 5, box.top + 10);
      return box;
    };

    // Ring labels at the RA 0h side of each ring.
    for (const r of RINGS_PC) {
      const at = toScreen(new Vector3(r, 0, 0));
      if (at) label(`${r} pc`, at.x, at.y, "#aab7c9", 400);
    }
    const sunAt = toScreen(new Vector3(0, 0, 0));
    const pole = toScreen(new Vector3(0, 5, 0));
    if (pole) label("North celestial pole", pole.x, pole.y, "#aab7c9", 400);

    // Selection first so it always wins label space, then by rank.
    const order = [...stars].sort(
      (a, b) =>
        Number(b.id === selectedId) - Number(a.id === selectedId) || a.labelRank - b.labelRank,
    );
    let selectedPoint: { x: number; y: number } | null = null;
    for (const s of order) {
      const p = positions.get(s.id);
      const at = p ? toScreen(p) : null;
      if (!at) continue;
      const active = s.id === selectedId;
      if (active && ctx) {
        selectedPoint = at;
        ctx.lineWidth = 2;
        ctx.strokeStyle = "#ffc36b";
        for (let corner = 0; corner < 4; corner++) {
          const a = (corner * Math.PI) / 2;
          ctx.beginPath();
          ctx.arc(at.x, at.y, 11, a + 0.26, a + Math.PI / 2 - 0.26);
          ctx.stroke();
        }
      }
      const box = label(s.name, at.x, at.y, active ? "#ffc36b" : "#e6ebf3", active ? 650 : 500);
      screen.push(box ? { id: s.id, ...at, box } : { id: s.id, ...at });
    }
    if (sunAt) label("Sun", sunAt.x, sunAt.y, "#f5f1e8", 600);
    onSelectedAt(selectedPoint);
  }

  function pick(x: number, y: number) {
    const hit = { left: x, top: y, width: 1, height: 1 };
    const byLabel = screen.find((s) => s.box && overlaps(s.box, hit));
    if (byLabel) return byLabel.id;
    let best: string | undefined;
    let bestD = PICK_PX;
    for (const s of screen) {
      const d = Math.hypot(s.x - x, s.y - y);
      if (d < bestD) {
        bestD = d;
        best = s.id;
      }
    }
    return best;
  }

  draw();
  return {
    draw,
    view,
    pick,
    dispose() {
      for (const d of builtDisposables) d.dispose();
      for (const d of disposables) d.dispose();
      renderer.dispose();
      // Release the context at once when the map has left the document (a route change); a
      // StrictMode remount keeps the canvas, and its context, in place.
      if (!canvas.isConnected) renderer.forceContextLoss();
    },
  };
}

type Box = { left: number; top: number; width: number; height: number };
function overlaps(a: Box, b: Box) {
  return (
    a.left < b.left + b.width &&
    a.left + a.width > b.left &&
    a.top < b.top + b.height &&
    a.top + a.height > b.top
  );
}
