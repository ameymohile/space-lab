import { useEffect, useRef, useState } from "react";
import {
  AdditiveBlending,
  BufferGeometry,
  Color,
  Float32BufferAttribute as F32,
  Float32BufferAttribute,
  Line,
  LineBasicMaterial,
  LineLoop,
  Mesh,
  MeshBasicMaterial,
  OctahedronGeometry,
  PerspectiveCamera,
  Points,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer,
} from "three";
import type { Kind } from "./catalog";
import { LOD_MIN_PX, lodSizePx } from "./catalogV2";

/**
 * The Gaia point layer (catalog-v2): thousands of stars drawn as one Points object. `xyzPc` holds
 * ICRS x, y, z per point (pc); `absG` the derived absolute G that sets point size and brightness.
 */
export type MapPoints = {
  ids: readonly string[];
  labels: readonly string[];
  xyzPc: Float32Array;
  absG: Float32Array;
};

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
  /** Gaia points, or null when the 25 pc catalogue is absent. */
  points?: MapPoints | null;
  /** Outer radius of the plotted catalogue (pc): 5 for the index alone, 25 with Gaia. */
  extentPc?: number;
};

type Latest = {
  stars: readonly MapStar[];
  selectedId: string | null;
  points: MapPoints | null;
  extentPc: number;
};

export const RINGS_PC = [1, 2, 3, 4, 5] as const;
const OUTER_RINGS_PC = [10, 15, 20, 25] as const;
const ringsFor = (extent: number) => [
  ...RINGS_PC,
  ...OUTER_RINGS_PC.filter((r) => r <= extent + 1e-9),
];
const VIEW = { azimuth: 0.6, elevation: 0.45, distance: 13 };
/** Home view for a catalogue extent (CLAUDE-0092 L8): 13 for the 5 pc index, scaled with the
 * extent so the 25 pc Gaia layer is framed the same way (distance 65). */
export const homeView = (extentPc: number) => ({
  ...VIEW,
  distance: VIEW.distance * (Math.max(5, extentPc) / 5),
});
const LIMITS = { elevation: 1.45, near: 3, far: 30, farWide: 90 };
const STEP = { angle: 0.15, zoom: 1.15 };
const NO_COLOUR_WD = "#dfe6f0";
const NO_COLOUR_BD = "#c08aa8";
const PICK_PX = 20;
const POINT_PICK_PX = 10;
const POINT_RGB = "#cfd9ff";

/** Label scale from the root font size, so canvas labels follow text-only zoom (WCAG 1.4.4). */
const textScale = () =>
  Math.max(1, (Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16) / 16);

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
export function StarMap({
  stars,
  selectedId,
  onSelect,
  selectedName,
  points = null,
  extentPc = 5,
}: Props) {
  const wrap = useRef<HTMLDivElement>(null);
  const gl = useRef<HTMLCanvasElement>(null);
  const overlay = useRef<HTMLCanvasElement>(null);
  const engine = useRef<Engine | null>(null);
  const latest = useRef<Latest>({ stars, selectedId, points, extentPc });
  latest.current = { stars, selectedId, points, extentPc };
  const [failure, setFailure] = useState<string | null>(null);
  const [selectedAt, setSelectedAt] = useState<{ x: number; y: number } | null>(null);
  const [drawn, setDrawn] = useState(0);
  const [viewDistance, setViewDistance] = useState(VIEW.distance);
  const homeExtent = useRef(5);

  useEffect(() => {
    const host = wrap.current;
    const canvas = gl.current;
    const labels = overlay.current;
    if (!host || !canvas || !labels) return;
    try {
      engine.current = createEngine(host, canvas, labels, latest, setSelectedAt, setDrawn);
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
  // biome-ignore lint/correctness/useExhaustiveDependencies: these reach draw() through `latest`.
  useEffect(() => engine.current?.draw(), [stars, selectedId, points, extentPc]);

  // When the extent grows (the Gaia layer arrives), a camera still at the old Home moves to the
  // new Home, unless the learner has already moved it or selected something (the picture must not
  // jump under a pointer that is aiming at a star).
  useEffect(() => {
    const e = engine.current;
    const previous = homeView(homeExtent.current);
    homeExtent.current = extentPc;
    if (!e || latest.current.selectedId !== null) return;
    const v = e.view;
    if (
      v.azimuth === previous.azimuth &&
      v.elevation === previous.elevation &&
      v.distance === previous.distance
    ) {
      Object.assign(v, homeView(extentPc));
      setViewDistance(v.distance);
      e.draw();
    }
  }, [extentPc]);

  const move = (change: (v: View) => void) => {
    const e = engine.current;
    if (!e) return;
    change(e.view);
    e.view.elevation = Math.max(-LIMITS.elevation, Math.min(LIMITS.elevation, e.view.elevation));
    const far = latest.current.extentPc > 5 ? LIMITS.farWide : LIMITS.far;
    e.view.distance = Math.max(LIMITS.near, Math.min(far, e.view.distance));
    setViewDistance(e.view.distance);
    e.draw();
  };
  const rotate = (d: number) => move((v) => (v.azimuth += d));
  const tilt = (d: number) => move((v) => (v.elevation += d));
  const zoom = (f: number) => move((v) => (v.distance *= f));
  const reset = () => move((v) => Object.assign(v, homeView(latest.current.extentPc)));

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
        data-points={points?.ids.length ?? 0}
        data-points-drawn={drawn}
        data-view-distance={viewDistance}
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
        next or previous index object by distance. Every control also has a button.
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
  latest: React.RefObject<Latest>,
  onSelectedAt: (p: { x: number; y: number } | null) => void,
  onDrawn: (n: number) => void,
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

  // Guides: distance rings in the equatorial plane and the celestial pole axis, rebuilt when the
  // catalogue extent changes (5 pc index alone, 25 pc with the Gaia layer).
  const guides = new Scene();
  const ringMaterial = keep(new LineBasicMaterial({ color: "#697b91" }));
  const axisMaterial = keep(new LineBasicMaterial({ color: "#4b5a6e" }));
  let guideExtent = -1;
  let guideDisposables: { dispose: () => void }[] = [];
  function buildGuides(extent: number) {
    for (const d of guideDisposables) d.dispose();
    guideDisposables = [];
    guides.clear();
    const add = <T extends { dispose: () => void }>(g: T) => {
      guideDisposables.push(g);
      return g;
    };
    for (const r of ringsFor(extent)) guides.add(new LineLoop(add(ringGeometry(r)), ringMaterial));
    guides.add(
      new Line(add(segment(new Vector3(0, -extent, 0), new Vector3(0, extent, 0))), axisMaterial),
    );
    guides.add(
      new Line(add(segment(new Vector3(0, 0, 0), new Vector3(extent, 0, 0))), axisMaterial),
    );
    guideExtent = extent;
  }

  // Gaia point layer: one draw call. Size and alpha follow lodSizePx() (catalogV2.ts); the shader
  // culls points below LOD_MIN_PX, and the CPU projection below applies the same rule for picking.
  const cloud = new Scene();
  const pointUniforms = { ratio: { value: 1 }, colour: { value: new Color(POINT_RGB) } };
  const pointMaterial = keep(
    new ShaderMaterial({
      uniforms: pointUniforms,
      vertexShader: `
        attribute float absG;
        uniform float ratio;
        varying float vAlpha;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          float depth = max(-mv.z, 1e-3);
          float l = -0.4 * (absG - 4.83) + 2.0 * (1.0 - log(depth) / log(10.0));
          float s = clamp(4.0 + 0.6 * l, 0.0, 10.0);
          vAlpha = clamp(0.35 + 0.1 * (l + 4.0), 0.25, 1.0);
          if (s < ${LOD_MIN_PX.toFixed(2)}) {
            gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
            gl_PointSize = 0.0;
            return;
          }
          gl_Position = projectionMatrix * mv;
          gl_PointSize = s * ratio;
        }`,
      fragmentShader: `
        uniform vec3 colour;
        varying float vAlpha;
        void main() {
          float r = length(gl_PointCoord - vec2(0.5));
          if (r > 0.5) discard;
          gl_FragColor = vec4(colour, vAlpha * smoothstep(0.5, 0.3, r));
        }`,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
    }),
  );
  let builtPoints: MapPoints | null = null;
  let pointGeometry: BufferGeometry | null = null;
  let pointPos = new Float32Array(0);
  let screenPts = new Float32Array(0); // x, y, visible (1/0) per point, from the last draw
  function buildPoints(p: MapPoints | null) {
    pointGeometry?.dispose();
    pointGeometry = null;
    cloud.clear();
    builtPoints = p;
    if (!p || p.ids.length === 0) {
      pointPos = new Float32Array(0);
      screenPts = new Float32Array(0);
      return;
    }
    const n = p.ids.length;
    pointPos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      // ICRS (x, y, z) → Three (x, z, −y), as toThree().
      pointPos[i * 3] = p.xyzPc[i * 3] as number;
      pointPos[i * 3 + 1] = p.xyzPc[i * 3 + 2] as number;
      pointPos[i * 3 + 2] = -(p.xyzPc[i * 3 + 1] as number);
    }
    screenPts = new Float32Array(n * 3);
    pointGeometry = new BufferGeometry();
    pointGeometry.setAttribute("position", new F32(pointPos, 3));
    pointGeometry.setAttribute("absG", new F32(p.absG, 1));
    const layer = new Points(pointGeometry, pointMaterial);
    layer.frustumCulled = false;
    cloud.add(layer);
  }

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

  function projectPoints() {
    const p = builtPoints;
    if (!p) return 0;
    const m = camera.matrixWorldInverse.elements as Mat4;
    const q = camera.projectionMatrix.elements as Mat4;
    const [m0, m1, m2, , m4, m5, m6, , m8, m9, m10, , m12, m13, m14] = m;
    const [p0, , , , , p5, , , p8, p9] = q;
    let visible = 0;
    for (let i = 0; i < p.ids.length; i++) {
      const x = pointPos[i * 3] as number;
      const y = pointPos[i * 3 + 1] as number;
      const z = pointPos[i * 3 + 2] as number;
      // View space (column-major matrixWorldInverse).
      const vx = m0 * x + m4 * y + m8 * z + m12;
      const vy = m1 * x + m5 * y + m9 * z + m13;
      const vz = m2 * x + m6 * y + m10 * z + m14;
      const depth = -vz;
      screenPts[i * 3 + 2] = 0;
      if (depth <= camera.near || depth >= camera.far) continue;
      if (lodSizePx(p.absG[i] as number, depth) < LOD_MIN_PX) continue;
      // Perspective projection: ndc = (P · v) / w with w = −vz.
      const nx = (p0 * vx + p8 * vz) / depth;
      const ny = (p5 * vy + p9 * vz) / depth;
      if (nx < -1 || nx > 1 || ny < -1 || ny > 1) continue; // screen-space cull
      screenPts[i * 3] = ((nx + 1) / 2) * width;
      screenPts[i * 3 + 1] = ((1 - ny) / 2) * height;
      screenPts[i * 3 + 2] = 1;
      visible++;
    }
    return visible;
  }

  function draw() {
    const { stars, selectedId, points, extentPc } = latest.current;
    if (built !== stars) build(stars);
    if (builtPoints !== points) buildPoints(points);
    if (guideExtent !== extentPc) buildGuides(extentPc);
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
      pointUniforms.ratio.value = ratio;
    }
    camera.far = Math.max(200, extentPc * 8);
    camera.updateProjectionMatrix();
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
    if (builtPoints) renderer.render(cloud, camera);
    renderer.render(objects, camera);
    const drawnPoints = projectPoints();

    ctx?.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx?.clearRect(0, 0, width, height);
    screen = [];
    const taken: Box[] = [];
    const k = textScale();
    const lh = 20 * k;
    const label = (text: string, x: number, y: number, colour: string, weight = 500) => {
      if (!ctx) return undefined;
      ctx.font = `${weight} ${(width < 480 ? 12 : 13) * k}px system-ui`;
      const tw = ctx.measureText(text).width + 10;
      const candidates: Box[] = [
        { left: x + 8, top: y - lh / 2, width: tw, height: lh },
        { left: x - 8 - tw, top: y - lh / 2, width: tw, height: lh },
        { left: x - tw / 2, top: y + 8, width: tw, height: lh },
        { left: x - tw / 2, top: y - 8 - lh, width: tw, height: lh },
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
      ctx.fillText(text, box.left + 5, box.top + lh / 2);
      return box;
    };

    // The Sun's label first, so it always wins label space: it is how a learner finds home
    // (TASK-0104, WALKTHROUGH-0100 L3).
    const sunAt = toScreen(new Vector3(0, 0, 0));
    const sunBox = sunAt ? label("Sun", sunAt.x, sunAt.y, "#f5f1e8", 600) : undefined;
    // For tests: whether the Sun's label found room ("off-screen" when the Sun is not in view).
    host.dataset.sunLabel = sunAt ? (sunBox ? "shown" : "hidden") : "off-screen";
    // Ring labels at the RA 0h side of each ring.
    for (const r of ringsFor(extentPc)) {
      const at = toScreen(new Vector3(r, 0, 0));
      if (at) label(`${r} pc`, at.x, at.y, "#aab7c9", 400);
    }
    const pole = toScreen(new Vector3(0, extentPc, 0));
    if (pole) label("North celestial pole", pole.x, pole.y, "#aab7c9", 400);

    // Then the selection, so it wins the remaining label space, then by rank.
    const order = [...stars].sort(
      (a, b) =>
        Number(b.id === selectedId) - Number(a.id === selectedId) || a.labelRank - b.labelRank,
    );
    let selectedPoint: { x: number; y: number } | null = null;
    const reticle = (at: { x: number; y: number }) => {
      if (!ctx) return;
      ctx.lineWidth = 2;
      ctx.strokeStyle = "#ffc36b";
      for (let corner = 0; corner < 4; corner++) {
        const a = (corner * Math.PI) / 2;
        ctx.beginPath();
        ctx.arc(at.x, at.y, 11, a + 0.26, a + Math.PI / 2 - 0.26);
        ctx.stroke();
      }
    };
    // A selected Gaia point: reticle and label first, so it wins label space.
    const pi = builtPoints && selectedId ? builtPoints.ids.indexOf(selectedId) : -1;
    if (builtPoints && pi >= 0) {
      const p = new Vector3(pointPos[pi * 3], pointPos[pi * 3 + 1], pointPos[pi * 3 + 2]);
      const at = toScreen(p);
      if (at) {
        selectedPoint = at;
        reticle(at);
        label(builtPoints.labels[pi] as string, at.x, at.y, "#ffc36b", 650);
      }
    }
    for (const s of order) {
      const p = positions.get(s.id);
      const at = p ? toScreen(p) : null;
      if (!at) continue;
      const active = s.id === selectedId;
      if (active) {
        selectedPoint = at;
        reticle(at);
      }
      const box = label(s.name, at.x, at.y, active ? "#ffc36b" : "#e6ebf3", active ? 650 : 500);
      screen.push(box ? { id: s.id, ...at, box } : { id: s.id, ...at });
    }
    onSelectedAt(selectedPoint);
    onDrawn(drawnPoints);
  }

  function pick(x: number, y: number) {
    const hit = { left: x, top: y, width: 1, height: 1 };
    const byLabel = screen.find((s) => s.box && overlaps(s.box, hit));
    if (byLabel) return byLabel.id;
    // Nearest marker wins; index markers (larger, labelled) get a 3 px advantage over points.
    let best: string | undefined;
    let bestD = Number.POSITIVE_INFINITY;
    for (const s of screen) {
      const d = Math.hypot(s.x - x, s.y - y);
      if (d <= PICK_PX && d - 3 < bestD) {
        bestD = d - 3;
        best = s.id;
      }
    }
    const ids = builtPoints?.ids ?? [];
    for (let i = 0; i < ids.length; i++) {
      if (screenPts[i * 3 + 2] !== 1) continue;
      const d = Math.hypot((screenPts[i * 3] as number) - x, (screenPts[i * 3 + 1] as number) - y);
      if (d <= POINT_PICK_PX && d < bestD) {
        bestD = d;
        best = ids[i];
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
      for (const d of guideDisposables) d.dispose();
      pointGeometry?.dispose();
      for (const d of disposables) d.dispose();
      renderer.dispose();
      // Release the context at once when the map has left the document (a route change); a
      // StrictMode remount keeps the canvas, and its context, in place.
      if (!canvas.isConnected) renderer.forceContextLoss();
    },
  };
}

type Mat4 = [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
];
type Box = { left: number; top: number; width: number; height: number };
function overlaps(a: Box, b: Box) {
  return (
    a.left < b.left + b.width &&
    a.left + a.width > b.left &&
    a.top < b.top + b.height &&
    a.top + a.height > b.top
  );
}
