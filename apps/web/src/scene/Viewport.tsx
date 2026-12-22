import {
  type CSSProperties,
  type KeyboardEvent,
  memo,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { Placement, Vec3, ViewportProps } from "../model";
import { previewOrbitText, previewOrbitWord } from "../ui/builderFlow";
import { FieldHelp } from "../ui/FieldHelp";
import type { Aim } from "./aim";
import { conicPoints } from "./conic";
import { textScale } from "./labels";
import {
  DEFAULT_OVERLAYS,
  distanceText,
  LABELS,
  type OverlayLayers,
  overlayControl,
  overlaysOf,
  visibleOverlays,
} from "./overlays";
import {
  type Cursor,
  type Frame,
  offsetFromDrag,
  SNAP,
  type Solution,
  solve,
  toPlane,
  toScreen,
} from "./placement";
import { allGenerated, type Camera, createPlate, type Layers, SHADOW_RS } from "./plate";
import {
  AU,
  baseOf,
  extentOf,
  fitAll,
  fitInner,
  fitSelected,
  type Insets,
  kindOf,
  originOf,
  primariesOf,
  scaleBar,
  step,
} from "./scale";
import "./scene.css";

// TASK-0102 (WALKTHROUGH-0100 M1): the legend can be collapsed, and the choice is remembered.
// TASK-0109: without a choice it is open on the first visit and collapsed on later ones. The
// first-visit flag is read once per page load, so a remount later in the same visit (a new
// system, a restarted engine) keeps it open.
const LEGEND_KEY = "space-lab.legend";
const LEGEND_SEEN_KEY = "space-lab.legend-seen";
let openByDefault: boolean | undefined;
function readLegendOpen(): boolean {
  try {
    const choice = window.localStorage.getItem(LEGEND_KEY);
    if (choice !== null) return choice !== "closed";
    if (openByDefault === undefined) {
      openByDefault = window.localStorage.getItem(LEGEND_SEEN_KEY) !== "1";
      window.localStorage.setItem(LEGEND_SEEN_KEY, "1");
    }
    return openByDefault;
  } catch {
    // Storage blocked: every visit counts as the first one.
    return true;
  }
}
function storeLegendOpen(open: boolean) {
  try {
    window.localStorage.setItem(LEGEND_KEY, open ? "open" : "closed");
  } catch {
    // Storage blocked or full: the choice lasts for this page only.
  }
}
// What can be drawn over the canvas: the plate's own legend, control bars and placement panel,
// and anything the app marks with data-over-view in the frame (the merge notice).
const OVER_VIEW = ".plate-legend, .plate-dock > *, .plate-place, [data-over-view]";

const initial: Camera = { tilt: 50, span: null, follow: false };
// A touch or click that travels further than this is a pan or pinch, not a pick.
const TAP_SLOP_PX = 10;
// Below this plate width (at default text; it grows with the text size) the placement panel
// collapses to a compact bar.
const COMPACT_PX = 560;
const compactPx = () =>
  COMPACT_PX * textScale(Number.parseFloat(getComputedStyle(document.documentElement).fontSize));
// Clearance (CSS px) around the placement panel that counts as "under it".
const PANEL_CLEAR_PX = 24;
// Placement announcements (S1): the first arrow of a burst is announced in full; later arrows
// are silent until the keys rest this long, then a short delta is announced.
const QUIET_MS = 400;

type Rect = { left: number; top: number; width: number; height: number };
const under = (r: Rect, p: readonly [number, number] | null) =>
  p !== null &&
  p[0] >= r.left - PANEL_CLEAR_PX &&
  p[0] <= r.left + r.width + PANEL_CLEAR_PX &&
  p[1] >= r.top - PANEL_CLEAR_PX &&
  p[1] <= r.top + r.height + PANEL_CLEAR_PX;

type Status = "ok" | "lost" | "failed";

const au = (m: number) => (m / AU).toFixed(3);
const kms = (ms: number) => (ms / 1000).toFixed(1);
const signed = (ms: number) => `${ms >= 0 ? "+" : "\u2212"}${kms(Math.abs(ms))}`;
const whereText = (c: Cursor, s: Solution) =>
  `x ${au(c.at[0])} au, y ${au(c.at[1])} au` +
  (s.hostName ? `, ${au(s.distanceM)} au from ${s.hostName}` : "");
function velocityText(s: Solution) {
  const speed = Math.hypot(...s.velocityRel);
  const rel = s.hostName ? ` relative to ${s.hostName}` : "";
  if (!s.circ) return `${kms(speed)} km/s${rel}`;
  if (s.snapped) return `circular, ${kms(speed)} km/s${rel}`;
  return `${signed(s.along)} km/s prograde, ${signed(s.out)} km/s outward from circular; ${kms(speed)} km/s${rel}`;
}
// The short announcement after a burst of arrow presses: distance or speed, and the orbit kind.
function orbitWord(s: Solution) {
  return previewOrbitWord(s);
}
function briefText(c: Cursor, s: Solution, velocity: boolean) {
  if (velocity) {
    const speed = kms(Math.hypot(...s.velocityRel));
    return `${speed} km/s${s.circ && s.snapped ? " circular" : ""}${orbitWord(s)}`;
  }
  if (!s.hostName) return `x ${au(c.at[0])} au, y ${au(c.at[1])} au`;
  return `${distanceText(s.distanceM)} from ${s.hostName}${orbitWord(s)}`;
}
function orbitText(s: Solution) {
  return previewOrbitText(s);
}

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
  const [ownOverlays, setOwnOverlays] = useState<OverlayLayers>(DEFAULT_OVERLAYS);
  const { layers: overlayLayers, toggle } = overlayControl(
    props.overlays,
    ownOverlays,
    setOwnOverlays,
    props.onOverlaysChange,
  );
  // TASK-0066: one handler identity for the memoised checkboxes; it calls the newest toggle.
  const toggleRef = useRef(toggle);
  toggleRef.current = toggle;
  const onToggle = useCallback((key: keyof OverlayLayers) => toggleRef.current(key), []);
  const [merged, setMerged] = useState(false);
  const [rocheHidden, setRocheHidden] = useState(false);
  const [size, setSize] = useState({ width: 0, height: 0 });
  // Placement cursor (view state only): set by hover, press-and-drag or the keyboard.
  const [cursor, setCursor] = useState<Cursor | null>(null);
  const [said, setSay] = useState("");
  // Pending short announcement (S1) and the time of the last arrow press.
  const quiet = useRef<{ timer?: ReturnType<typeof setTimeout>; last: number }>({
    last: -Infinity,
  });
  // Any immediate announcement (place, cancel, error) supersedes a pending short one.
  const setSaid = useCallback((text: string) => {
    clearTimeout(quiet.current.timer);
    quiet.current.last = -Infinity;
    setSay(text);
  }, []);
  useEffect(() => () => clearTimeout(quiet.current.timer), []);
  const tiltId = useId();
  const legendId = useId();
  const [legendOpen, setLegendOpen] = useState(readLegendOpen);
  const panel = useRef<HTMLDivElement>(null);
  // Placement panel position: its home corner, or the other one when the placement cursor or
  // the selected body is under it ("flipped"). Compact: a bar, details on request.
  const box = useRef<HTMLElement>(null);
  const dock = useRef<HTMLDivElement>(null);
  const [flipped, setFlipped] = useState(false);
  const [details, setDetails] = useState(false);
  const [dockHeight, setDockHeight] = useState(0);
  // Top of the canvas within the plate: non-zero when the legend is a band above it (F6).
  const [canvasTop, setCanvasTop] = useState(0);
  const { placement } = props;
  const active = placement !== undefined;
  const solution = placement && cursor ? solve(props.snapshot.bodies, placement, cursor) : null;
  const aim = aimOf(cursor, solution, props.snapshot.bodies, camera.span);
  const layers: Layers = { trails, overlays: overlayLayers };
  const latest = useRef({ props, camera, layers, aim, cursor });
  useLayoutEffect(() => {
    latest.current = { props, camera, layers: { trails, overlays: overlayLayers }, aim, cursor };
    plate.current?.draw(props, camera, { trails, overlays: overlayLayers }, aim);
    // Keep the placement panel off the cursor and the selection: flip to the other position
    // when either is under the panel and neither would be under it there (no oscillation).
    const el = box.current;
    const f = plate.current?.frame();
    // Height of what lies below the view: the overlaid dock, or, when the plate is in flow
    // (narrow or enlarged text, scene.css TASK-0040), the dock and legend under the canvas.
    const view = canvas.current?.parentElement;
    const plateEl = view?.parentElement;
    const inFlow = !!dock.current && getComputedStyle(dock.current).position === "static";
    const below =
      inFlow && view && plateEl
        ? plateEl.clientHeight - view.offsetTop - view.offsetHeight
        : (dock.current?.offsetHeight ?? 0);
    setDockHeight(below);
    setCanvasTop(view?.offsetTop ?? 0);
    if (!el || !f || !canvas.current || !el.parentElement) return;
    // Everything in canvas CSS px (the frame's coordinates): the legend can sit above the
    // canvas on narrow plates (styles.css F6), so offsets within the plate are not enough.
    const c = canvas.current.getBoundingClientRect();
    const root = el.parentElement.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    const here: Rect = {
      left: r.left - c.left,
      top: r.top - c.top,
      width: r.width,
      height: r.height,
    };
    // Wide plates mirror left-right (top corners); the compact bar swaps bottom and top.
    const atTop = r.top - root.top < root.height / 2;
    const otherTop = atTop
      ? root.height - below - 24 - r.height
      : (canvas.current.parentElement?.offsetTop ?? 0) + 12;
    const there: Rect =
      f.width < compactPx()
        ? { ...here, top: otherTop + root.top - c.top }
        : { ...here, left: root.width - (r.left - root.left) - r.width + root.left - c.left };
    const points = [
      cursor ? toScreen(f, cursor.at[0], cursor.at[1], cursor.at[2]) : null,
      plate.current?.where(props.selected) ?? null,
    ];
    const bad = (r: Rect) => points.some((p) => under(r, p));
    if (bad(here) && !bad(there)) setFlipped((v) => !v);
  }, [props, camera, trails, overlayLayers, aim, cursor]);

  // The starting cursor: half a view radius from the host, or the view centre without one.
  function startCursor(): Cursor {
    const { props: p, camera: c } = latest.current;
    const host = p.placement?.host;
    const h = host !== null && host !== undefined ? p.snapshot.bodies[host] : undefined;
    const r = 0.5 * (c.span ?? extentOf(p.snapshot.bodies));
    const centre = plate.current?.frame()?.centre ?? [0, 0, 0];
    const at: Vec3 = h?.positionM.every(Number.isFinite)
      ? [h.positionM[0] + r, h.positionM[1], 0]
      : [centre[0], centre[1], 0];
    return { at, along: 0, out: 0 };
  }
  const start = useRef(startCursor);
  start.current = startCursor;

  // Entering placement sets the starting cursor and focuses the placement panel before the
  // first paint (a layout effect), so Escape and the arrows work from the first frame; leaving
  // it clears the cursor.
  useLayoutEffect(() => {
    if (!active) {
      setCursor(null);
      return;
    }
    setCursor(start.current());
    setSaid("");
    setFlipped(false);
    setDetails(false);
    panel.current?.focus({ preventScroll: true });
  }, [active, setSaid]);

  // Escape also cancels while focus is on nothing in particular (after a click on the plate).
  useLayoutEffect(() => {
    if (!active) return;
    function onEscape(e: globalThis.KeyboardEvent) {
      if (e.key !== "Escape" || document.activeElement !== document.body) return;
      setSaid("Placement cancelled.");
      latest.current.props.placement?.onCancel();
    }
    window.addEventListener("keydown", onEscape);
    return () => window.removeEventListener("keydown", onEscape);
  }, [active, setSaid]);

  function commit(p: Placement, c: Cursor, how: string) {
    const s = solve(latest.current.props.snapshot.bodies, p, c);
    if (s.inside) {
      setSaid(`Cannot place inside ${s.hostName}. Move the cursor out.`);
      return;
    }
    setSaid(`Placed ${p.label} at ${whereText(c, s)}${how}; ${velocityText(s)}.`);
    p.onPlace([c.at[0], c.at[1], 0], s.velocityMS);
  }
  const place = useRef(commit);
  place.current = commit;

  function keys(e: KeyboardEvent<HTMLElement>) {
    if (!placement) return;
    // Never ignore a key for want of a cursor: fall back to the starting one.
    const current = cursor ?? start.current();
    const onButton = e.target instanceof HTMLButtonElement;
    if (e.key === "Escape") {
      e.preventDefault();
      setSaid("Placement cancelled.");
      placement.onCancel();
      return;
    }
    if (e.key === "Enter" && !onButton) {
      e.preventDefault();
      commit(placement, current, "");
      return;
    }
    const dir = (
      { ArrowUp: [0, 1], ArrowDown: [0, -1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] } as Record<
        string,
        [number, number]
      >
    )[e.key];
    if (!dir || e.altKey || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    const bodies = props.snapshot.bodies;
    let next: Cursor;
    if (e.shiftKey) {
      const s = solve(bodies, placement, current);
      // Velocity step: a tenth of the circular speed (outside the snap band), or a tenth of
      // the drag scale without a host. Up/Down: prograde; Right/Left: outward/inward.
      const k = s.vc > 0 ? 0.1 * s.vc : s.scale / 10;
      next = { ...current, along: s.along + dir[1] * k, out: s.out + dir[0] * k };
    } else {
      // Cursor step: 5 % of the view radius, so it scales with zoom.
      const d = 0.05 * (camera.span ?? extentOf(bodies));
      next = { ...current, at: [current.at[0] + dir[0] * d, current.at[1] + dir[1] * d, 0] };
    }
    const s = solve(bodies, placement, next);
    setCursor(next);
    // The visible readout updates on every press; the live region does not (S1). A held arrow
    // repeats at about 30 Hz, which would queue a sentence per repeat.
    const q = quiet.current;
    const now = performance.now();
    const burst = now - q.last < QUIET_MS;
    q.last = now;
    clearTimeout(q.timer);
    if (!burst) {
      setSay(
        e.shiftKey
          ? `Velocity ${velocityText(s)}. ${orbitText(s)}.`
          : `Cursor ${whereText(next, s)}. ${orbitText(s)}.`,
      );
      return;
    }
    const brief = briefText(next, s, e.shiftKey);
    q.timer = setTimeout(() => {
      q.last = -Infinity;
      setSay(brief);
    }, QUIET_MS);
  }

  // biome-ignore lint/correctness/useExhaustiveDependencies: generation remounts the canvases.
  useEffect(() => {
    const view = canvas.current;
    const names = overlay.current;
    if (!view || !names) return;
    function redraw() {
      const { props: p, camera: c, layers: l, aim: a } = latest.current;
      plate.current?.draw(p, c, l, a);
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
    let down: { id: number; x: number; y: number; at: Vec3 | null } | null = null;
    // Placement: the plane point under the pointer, from the last drawn frame.
    const planeAt = (e: PointerEvent) => {
      const f: Frame | null | undefined = plate.current?.frame();
      return f ? toPlane(f, e.offsetX, e.offsetY) : null;
    };
    // Press-and-drag: the cursor stays at the press point and the drag sets the velocity
    // offset. Within the tap slop it is a click, which places on a circular orbit.
    function dragged(e: PointerEvent, start: NonNullable<typeof down>, p: Placement): Cursor {
      const at = start.at as Vec3;
      const length = Math.hypot(e.offsetX - start.x, e.offsetY - start.y);
      const B = planeAt(e);
      if (length <= TAP_SLOP_PX || !B) return { at, along: 0, out: 0 };
      const s = solve(latest.current.props.snapshot.bodies, p, { at, along: 0, out: 0 });
      return { at, ...offsetFromDrag(s, at, B, length) };
    }
    function press(e: PointerEvent) {
      down =
        e.isPrimary && e.button === 0
          ? { id: e.pointerId, x: e.offsetX, y: e.offsetY, at: null }
          : null;
      if (!down || !latest.current.props.placement) return;
      down.at = planeAt(e);
      if (!down.at) {
        down = null;
        return;
      }
      names?.setPointerCapture(e.pointerId);
      setCursor({ at: down.at, along: 0, out: 0 });
    }
    function release(e: PointerEvent) {
      const start = down;
      down = null;
      if (!start || start.id !== e.pointerId) return;
      const p = latest.current.props.placement;
      if (p) {
        if (!start.at) return;
        const c = dragged(e, start, p);
        setCursor(c);
        place.current(p, c, c.along === 0 && c.out === 0 ? " (click)" : " (drag)");
        return;
      }
      if (Math.hypot(e.offsetX - start.x, e.offsetY - start.y) > TAP_SLOP_PX) return;
      const index = plate.current?.pick(e.offsetX, e.offsetY);
      if (index !== undefined) latest.current.props.onSelect(index);
    }
    function cancel() {
      if (down?.at) setCursor({ at: down.at, along: 0, out: 0 });
      down = null;
    }
    function hover(e: PointerEvent) {
      const p = latest.current.props.placement;
      if (p) {
        if (down?.at && down.id === e.pointerId) setCursor(dragged(e, down, p));
        else if (!down && e.pointerType !== "touch") {
          const at = planeAt(e);
          if (at) setCursor({ at, along: 0, out: 0 });
        }
        return;
      }
      if (e.pointerType !== "mouse" || !names) return;
      names.style.cursor =
        plate.current?.pick(e.offsetX, e.offsetY) === undefined ? "default" : "pointer";
    }
    function resize() {
      if (view) setSize({ width: view.clientWidth, height: view.clientHeight });
      redraw();
    }
    try {
      plate.current = createPlate(view, names, setMerged, setRocheHidden);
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
  const everyGenerated = allGenerated(snapshot.bodies);
  const compact = size.width > 0 && size.width < compactPx();
  const placeClass = `plate-place${compact ? " compact" : ""}${flipped ? " flipped" : ""}`;
  // Fail visibly: bodies the plate skips for non-finite values are named here.
  const invalid = snapshot.bodies
    .filter((b) => !b.positionM.every(Number.isFinite) || !Number.isFinite(b.radiusM))
    .map((b) => b.name);
  // Frame origin: the heaviest star or black hole, else body 0 (the "Sun" of kindless snapshots).
  // The Center control and legend name that body as it is called now (a builder star, "Sun (black
  // hole)" after a swap); with no bodies the plate is centred on the coordinate origin (TASK-0063).
  const origin = originOf(snapshot.bodies);
  const originName = snapshot.bodies[origin]?.name ?? "Origin";
  const starColours = snapshot.bodies.some(
    (b, i) => kindOf(snapshot.bodies, i) === "star" && typeof b.teffK === "number",
  );
  const multiStar = primariesOf(snapshot.bodies).length > 1;
  const blackHoles = snapshot.bodies.some((b) => b.kind === "blackHole");
  // Follow falls back to the origin when the selection is the origin, missing or not drawable.
  const target = selected !== origin ? snapshot.bodies[selected] : undefined;
  const sunOk = snapshot.bodies[origin]?.positionM.every(Number.isFinite) ?? false;
  const centred = follow && sunOk && target?.positionM.every(Number.isFinite) ? target : undefined;
  // Science overlays (worker-v1.4): what is drawn, with a textual alternative in the legend.
  const shown = visibleOverlays(overlaysOf(snapshot), selected, overlayLayers);
  // TASK-0102: what covers the canvas now, for the Fit buttons (in-flow bars do not overlap it).
  const insetsOf = (): Insets | undefined => {
    const c = canvas.current?.getBoundingClientRect();
    const frame = canvas.current?.closest(".orbit-plate")?.parentElement;
    if (!c || !frame || !(c.width > 0 && c.height > 0)) return undefined;
    const covered = [];
    for (const el of frame.querySelectorAll(OVER_VIEW)) {
      const r = el.getBoundingClientRect();
      const left = Math.max(r.left, c.left) - c.left;
      const right = Math.min(r.right, c.right) - c.left;
      const top = Math.max(r.top, c.top) - c.top;
      const bottom = Math.min(r.bottom, c.bottom) - c.top;
      if (right > left && bottom > top) covered.push({ left, right, top, bottom });
    }
    return { width: c.width, height: c.height, tilt, covered };
  };
  const nameOf = (i: number) => snapshot.bodies[i]?.name ?? `Body ${i + 1}`;
  const selectedName = snapshot.bodies[selected]?.name ?? "the selected body";
  return (
    <div
      className={`orbit-plate${active ? " placing" : ""}${active && flipped && !compact ? " place-left" : ""}`}
      key={generation}
      style={{ "--dock-h": `${dockHeight}px`, "--canvas-top": `${canvasTop}px` } as CSSProperties}
    >
      <div className="plate-view" aria-hidden="true">
        <canvas ref={canvas} />
        <canvas ref={overlay} />
      </div>
      <ul
        className="plate-legend"
        id={legendId}
        aria-label="View legend"
        hidden={!legendOpen && invalid.length === 0}
      >
        {legendOpen && (
          <>
            {/* TASK-0109 (WALKTHROUGH-0100 M6): plain words first; each technical label is in
                its Help. */}
            <li>
              <span>
                {trueScale
                  ? "Real sizes and distances on one scale; dots mark bodies too small to see"
                  : "Bodies drawn much bigger than real; distances are to scale"}
              </span>
              {trueScale ? (
                <FieldHelp field="trueScale" label="body sizes" />
              ) : (
                <FieldHelp field="enhancedMarkers" label="body sizes" />
              )}
            </li>
            {guides && !empty && (
              <li>
                <span className="legend-ring" aria-hidden="true" />
                <span>
                  {multiStar
                    ? "Circles: each body's starting distance from its star, for comparison (not measured orbits)"
                    : "Circles: each body's starting distance, for comparison (not measured orbits)"}
                </span>
              </li>
            )}
            {trails && !empty && (
              <li>
                <span className="legend-trail" aria-hidden="true" />
                <span>Trails: where bodies have been in this run (simulated)</span>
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
              <li>
                Merged labels mark bodies drawn on top of each other; zoom in or use Fit selected
              </li>
            )}
            {starColours && (
              <li>
                <span className="legend-star" aria-hidden="true" />
                <span>Star colour from its temperature (approximate); the glow is art</span>
                <FieldHelp field="starColour" label="star colours" />
              </li>
            )}
            {blackHoles && (
              <li>
                <span className="legend-hole" aria-hidden="true" />
                <span>
                  {trueScale
                    ? "Black hole: a drawing, its disc the size of its shadow; the bending of light is not simulated"
                    : "Black hole: a drawing; the bending of light is not simulated"}
                </span>
                <FieldHelp label="the black hole">
                  {trueScale
                    ? `Technical label: illustration; disc at the shadow radius, ${SHADOW_RS.toFixed(1)} R_s (Schwarzschild radii; Bardeen 1973); lensing not simulated.`
                    : "Technical label: illustration, lensing not simulated. Switch to true scale to draw the disc at the shadow radius."}
                </FieldHelp>
              </li>
            )}
            {everyGenerated ? (
              <li>
                <span>All bodies made in the builder, not catalogue data</span>
                <FieldHelp field="generatedBody" label="generated bodies" />
              </li>
            ) : (
              hasGenerated && (
                <li>
                  <span className="legend-diamond" aria-hidden="true" />
                  <span>
                    Diamond, dashed circle: a made-up (generated) body, not catalogue data
                  </span>
                  <FieldHelp field="generatedBody" label="generated bodies" />
                </li>
              )
            )}
            {overlayLayers.hz && !empty && (
              <li className="legend-overlay">
                <span className="legend-hz" aria-hidden="true" />
                <span>
                  Green band: where an Earth-like planet could have liquid water (estimate)
                  {shown.hz.length > 0
                    ? `: ${shown.hz
                        .map(
                          (z) =>
                            `${nameOf(z.star)} ${distanceText(z.innerM)} to ${distanceText(z.outerM)}`,
                        )
                        .join("; ")}`
                    : ": no star here has an estimate (needs a surface temperature of 2600 to 7200 K)"}
                </span>
                <FieldHelp field="habitableBand" label="the green band">
                  {trueScale
                    ? `Technical label: ${LABELS.hz}.`
                    : `Technical label: ${LABELS.hz}; schematic: markers enlarged, band distances to scale.`}
                </FieldHelp>
              </li>
            )}
            {overlayLayers.roche && !empty && (
              <li className="legend-overlay">
                <span className="legend-roche" aria-hidden="true" />
                <span>
                  Dashed ring: closer in, the host's tides would pull a fluid body apart
                  (approximation); dotted, fainter: the same for a solid body
                  {shown.roche.length > 0
                    ? `: ${shown.roche
                        .map(
                          (r) =>
                            `${nameOf(r.satellite)} about ${nameOf(r.primary)}, fluid ${distanceText(r.fluidM)}, rigid ${distanceText(r.rigidM)}`,
                        )
                        .join("; ")}`
                    : `: none for ${selectedName} (select a planet or moon)`}
                  {shown.roche.length > 0 && rocheHidden && !trueScale
                    ? `; ${LABELS.rocheHidden}`
                    : ""}
                </span>
                <FieldHelp field="rocheLimit" label="the dashed ring">
                  {`Technical label: ${LABELS.roche}, dashed; ${LABELS.rigid}.`}
                </FieldHelp>
              </li>
            )}
            {overlayLayers.lagrange && !empty && (
              <li className="legend-overlay">
                <span className="legend-lagrange" aria-hidden="true">
                  ×◇
                </span>
                <span>
                  Crosses and diamonds: Lagrange points, where a small object could keep pace with
                  the pair (approximation)
                  {shown.lagrange.length > 0
                    ? `: ${shown.lagrange
                        .map(
                          (l) =>
                            `${nameOf(l.secondary)} and ${nameOf(l.primary)}; L4 and L5 ${l.stable ? "filled, linearly stable" : `hollow, ${LABELS.unstable}`}`,
                        )
                        .join("; ")}`
                    : `: none for ${selectedName} (select a body at most a tenth of its host's mass)`}
                </span>
                <FieldHelp field="lagrangePoints" label="Lagrange points">
                  {`Technical label: ${LABELS.lagrange}.`}
                </FieldHelp>
              </li>
            )}
          </>
        )}
        {/* Fail visibly: shown even with the legend collapsed. */}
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
      {placement && (
        // Mounted only while placing, so the app keeps a single live region otherwise (DESIGN_SYSTEM).
        <p className="plate-live" role="status" aria-live="polite">
          {said}
        </p>
      )}
      {placement && (
        <section
          ref={box}
          className={placeClass}
          aria-label={`Place ${placement.label}`}
          onKeyDown={keys}
        >
          <h2>
            Placing {placement.label}
            {solution?.hostName ? ` around ${solution.hostName}` : ""}
          </h2>
          <p className="place-help" id="place-help" hidden={compact && !details}>
            Click: circular orbit. Press and drag: set velocity. Keys: arrows move the cursor,
            Shift+arrows change velocity (Up/Down prograde, Right/Left outward), Enter places,
            Escape cancels.
          </p>
          {/* The keyboard focus target: arrows go to the cursor, not to page scrolling. */}
          <div
            ref={panel}
            className="place-cursor"
            role="application"
            // biome-ignore lint/a11y/noNoninteractiveTabindex: a 2D cursor widget that takes arrow keys (role application).
            tabIndex={0}
            aria-roledescription="placement cursor"
            aria-label={`${placement.label} placement cursor`}
            aria-describedby="place-help"
          >
            {cursor && solution && compact && !details && (
              <p className="place-brief">
                {solution.circ && solution.snapped && (
                  <span className="place-circular">
                    <span aria-hidden="true">✓ </span>Circular
                  </span>
                )}{" "}
                {orbitText(solution)}
              </p>
            )}
            {cursor && solution && (!compact || details) && (
              <dl className="place-readout">
                <dt>Cursor</dt>
                <dd>{whereText(cursor, solution)}</dd>
                <dt>Velocity</dt>
                <dd>
                  {velocityText(solution)}
                  {solution.circ && solution.snapped && (
                    <span className="place-circular">
                      <span aria-hidden="true">✓ </span>Circular
                    </span>
                  )}
                </dd>
                <dt>Orbit</dt>
                <dd>Two-body preview (ignores other bodies): {orbitText(solution)}</dd>
                <dt>Drag</dt>
                <dd className="place-scale">
                  <span className="scale-bar" style={{ width: "100px" }} aria-hidden="true" />
                  {kms(solution.scale)} km/s per 100 px
                  {solution.circ ? `; snaps to circular within \u00b1${SNAP * 100}%` : ""}
                </dd>
              </dl>
            )}
          </div>
          <div className="place-actions">
            <button
              type="button"
              className="plate-action"
              disabled={!cursor || solution?.inside}
              onClick={() => cursor && commit(placement, cursor, "")}
            >
              Place here
            </button>
            <button type="button" className="plate-action" onClick={placement.onCancel}>
              Cancel
            </button>
            {compact && (
              <button
                type="button"
                className="plate-action"
                aria-expanded={details}
                onClick={() => setDetails(!details)}
              >
                Details
              </button>
            )}
          </div>
        </section>
      )}
      <div className="plate-dock" ref={dock}>
        {/* F8: every camera control has visible text; the tilt steps say which way they go and
            are described by the visible tilt state, which says what 0 degrees is. */}
        <fieldset className="plate-tools plate-camera" aria-label="Camera">
          <div className="cam-group">
            <span className="option-label" aria-hidden="true">
              Zoom
            </span>
            <button
              type="button"
              className="zoom-step"
              aria-label="Zoom out"
              disabled={wider === undefined}
              onClick={() => wider !== undefined && setCamera({ ...camera, span: wider })}
            >
              −
            </button>
            <button
              type="button"
              className="zoom-step"
              aria-label="Zoom in"
              disabled={closer === undefined}
              onClick={() => closer !== undefined && setCamera({ ...camera, span: closer })}
            >
              +
            </button>
          </div>
          <div className="cam-group">
            <button
              type="button"
              className="tilt-step"
              aria-describedby={tiltId}
              disabled={tilt <= 0}
              aria-label="Tilt toward top-down"
              onClick={() => setCamera({ ...camera, tilt: tilt - 10 })}
            >
              Top-down
            </button>
            <span className="tilt-state" id={tiltId}>
              Tilt {tilt}° <span className="tilt-zero">from top-down</span>
            </span>
            <button
              type="button"
              className="tilt-step"
              aria-describedby={tiltId}
              disabled={tilt >= 70}
              aria-label="Tilt toward edge-on"
              onClick={() => setCamera({ ...camera, tilt: tilt + 10 })}
            >
              Edge-on
            </button>
          </div>
          <button
            type="button"
            className="tilt-step"
            aria-label="Reset camera"
            onClick={() => setCamera(initial)}
          >
            Reset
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
          <button
            type="button"
            className="legend-toggle"
            aria-expanded={legendOpen}
            aria-controls={legendId}
            onClick={() => {
              storeLegendOpen(!legendOpen);
              setLegendOpen(!legendOpen);
            }}
          >
            Legend
          </button>
        </fieldset>
        <fieldset className="plate-tools plate-overlays">
          <legend>Overlays</legend>
          <OverlayChecks
            hz={overlayLayers.hz}
            roche={overlayLayers.roche}
            lagrange={overlayLayers.lagrange}
            onToggle={onToggle}
          />
        </fieldset>
        <fieldset className="plate-tools plate-options plate-fit" aria-label="Fit view">
          <button
            type="button"
            title={`Centre on ${originName} and show every body and star`}
            disabled={empty}
            onClick={() =>
              setCamera({ ...camera, follow: false, span: fitAll(snapshot.bodies, insetsOf()) })
            }
          >
            Fit all
          </button>
          <button
            type="button"
            title={`Centre on ${originName} and show the bodies that started within 2.5 au`}
            disabled={empty}
            onClick={() =>
              setCamera({ ...camera, follow: false, span: fitInner(snapshot.bodies, insetsOf()) })
            }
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

/**
 * The overlay checkboxes, memoised on their three flags and a stable handler, so a snapshot does
 * not re-render them: React re-sets the name and type of every input it re-renders (TASK-0062,
 * TASK-0066).
 */
const OverlayChecks = memo(function OverlayChecks(props: {
  hz: boolean;
  roche: boolean;
  lagrange: boolean;
  onToggle: (key: keyof OverlayLayers) => void;
}) {
  const { onToggle } = props;
  return (
    <>
      <label>
        <input type="checkbox" checked={props.hz} onChange={() => onToggle("hz")} />
        Habitable zone
      </label>
      <label>
        <input type="checkbox" checked={props.roche} onChange={() => onToggle("roche")} />
        Roche limit
      </label>
      <label>
        <input type="checkbox" checked={props.lagrange} onChange={() => onToggle("lagrange")} />
        Lagrange points
      </label>
    </>
  );
});

// Overlay description of the placement cursor: the conic is sampled out to four view radii
// (or twice the cursor distance) from the host and moved to absolute metres.
function aimOf(
  cursor: Cursor | null,
  s: Solution | null,
  bodies: ViewportProps["snapshot"]["bodies"],
  span: number | null,
): Aim | null {
  if (!cursor || !s) return null;
  let path: Float64Array | null = null;
  if (s.conic && s.hostPos && !s.inside) {
    const reach = Math.max(4 * (span ?? extentOf(bodies)), 2 * s.distanceM);
    path = conicPoints(s.conic, reach);
    const [hx, hy, hz] = s.hostPos;
    for (let i = 0; i < path.length; i += 3) {
      path[i] = (path[i] as number) + hx;
      path[i + 1] = (path[i + 1] as number) + hy;
      path[i + 2] = (path[i + 2] as number) + hz;
    }
  }
  const a = s.circ?.along ?? [0, 1, 0];
  const o = s.circ?.out ?? [1, 0, 0];
  const moved = s.along !== 0 || s.out !== 0;
  return {
    cursor: cursor.at,
    host: s.hostPos,
    prograde: s.circ ? [a[0], a[1]] : null,
    offset: moved
      ? {
          x: s.along * a[0] + s.out * o[0],
          y: s.along * a[1] + s.out * o[1],
          pxPerMS: 100 / s.scale,
        }
      : null,
    path,
    snapped: s.circ !== null && s.snapped,
  };
}
