import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DynamicDrawUsage,
  Line,
  LineBasicMaterial,
  LineDashedMaterial,
  Mesh,
  OrthographicCamera,
  PlaneGeometry,
  Scene,
  SphereGeometry,
  Vector3,
  WebGLRenderer,
} from "three";
import type { Body, BodyKind, ViewportProps } from "../model";
import { type Aim, drawAim } from "./aim";
import {
  blackHoleRing,
  corona,
  generatedStyle,
  type Look,
  lookOf,
  starField,
  surface,
  trailTint,
} from "./art";
import { blackbodyRgb } from "./blackbody";
import { annotate, group, type Marker, textScale } from "./labels";
import {
  createRings,
  drawLagrange,
  type OverlayLayers,
  overlaysOf,
  visibleOverlays,
} from "./overlays";
import type { Frame } from "./placement";
import {
  AU,
  baseOf,
  extentOf,
  guideCentresOf,
  hostsOf,
  kindOf,
  originOf,
  primariesOf,
} from "./scale";
import { History, Ribbon } from "./trails";

/**
 * View-only state. `span` is the view radius in metres (null: the widest initial orbit).
 * `follow` centres the view on the selected body; neither changes the model.
 */
export type Camera = { tilt: number; span: number | null; follow: boolean };
export type Layers = { trails: boolean; overlays?: OverlayLayers };

// Enhanced marker radii in CSS px. Illustrative sizes only; positions are never exaggerated.
// A marker is never drawn smaller than the body's true-scale disc.
const sizes: Record<string, number> = {
  Mercury: 7,
  Venus: 13,
  Earth: 16,
  Mars: 10,
  Jupiter: 22,
  Saturn: 20,
  Uranus: 15,
  Neptune: 15,
  Moon: 5,
  Pluto: 5,
};
const starSize = 32;
const defaultSize = 11;
// Defaults by wasm-v1.3 kind for bodies not named above: moons and small bodies are smaller.
const kindSizes: Record<BodyKind, number> = {
  star: starSize,
  blackHole: 14,
  planet: defaultSize,
  moon: 5,
  small: 4,
};
const SUN_RADIUS_M = 6.957e8; // IAU 2015 B3 nominal solar radius
/**
 * Black-hole shadow radius in units of the Schwarzschild radius R_s (the snapshot radiusM):
 * the photon-capture radius b_c = 3 sqrt(3) G M / c^2 = (3 sqrt(3) / 2) R_s ~ 2.598 R_s of a
 * non-rotating hole (Bardeen 1973; Event Horizon Telescope Collaboration 2019, Paper I, ApJL
 * 875 L1). Spin changes it by a few per cent; the plate ignores spin. True scale only.
 */
export const SHADOW_RS = (3 * Math.sqrt(3)) / 2;

/** Every body is generated (a builder system): per-body generated marks carry no information. */
export const allGenerated = (bodies: readonly Body[]) =>
  bodies.length > 0 && bodies.every((b) => b.generated);
// Planet lighting weight for a star without a luminosity: L ~ M^3.5 (art proxy, not data).
const MASS_LIGHT_EXP = 3.5;
// Smallest enhanced marker radius in CSS px, so a shrunken marker stays visible.
const MIN_MARKER = 3;
// Segments of a reference circle, or of the part of it that is on the plate.
const ARC = 256;
// Parsed once: Color.set(string) runs a regex, which allocates, so draws only copy these.
const amber = new Color("#ffc36b");
/**
 * Drawing-buffer budget in device pixels (TASK-0051, docs/PERFORMANCE.md). The plate's pixel
 * ratio is the smallest of the device's, 2, 4096 / longest side and sqrt(budget / CSS area), so a
 * full-screen plate on a 1440p display at DPR 2 draws about 4.2 Mpx (x4 MSAA) instead of 9.2 Mpx.
 * Typical windows (a 1440x900 window at DPR 2 gives a plate of about 2.2 Mpx) are unaffected.
 */
const PIXEL_BUDGET = 2 ** 22;
const guideBlue = new Color("#99b4da");

type Guide = {
  line: Line<BufferGeometry, LineBasicMaterial>;
  position: BufferAttribute;
  distance: BufferAttribute;
};
type Model = {
  look: Look;
  variant: string; // look plus star colour, so a T_eff change rebuilds the materials
  globe: Mesh<SphereGeometry, ReturnType<typeof surface>>;
  halo: Mesh<PlaneGeometry, ReturnType<typeof corona>> | null; // corona or black-hole ring
  guide: Guide;
  ribbon: Ribbon;
  tint: Color;
  seen: number;
};

function makeBody(
  name: string,
  look: Look,
  dashed: boolean,
  variant: string,
  colour?: readonly number[],
): Model {
  const globe = new Mesh(new SphereGeometry(1, 48, 32), surface(name, look, colour));
  const halo =
    look === "star"
      ? new Mesh(new PlaneGeometry(10, 10), corona(colour))
      : look === "blackHole"
        ? new Mesh(new PlaneGeometry(10, 10), blackHoleRing())
        : null;
  const path = new BufferGeometry();
  const position = new BufferAttribute(new Float32Array((ARC + 1) * 3), 3);
  const distance = new BufferAttribute(new Float32Array(ARC + 1), 1);
  position.setUsage(DynamicDrawUsage);
  distance.setUsage(DynamicDrawUsage);
  path.setAttribute("position", position);
  path.setAttribute("lineDistance", distance);
  path.setDrawRange(0, 0);
  const material = dashed
    ? new LineDashedMaterial({
        transparent: true,
        depthWrite: false,
        dashSize: generatedStyle.dashSize,
        gapSize: generatedStyle.gapSize,
      })
    : new LineBasicMaterial({ transparent: true, depthWrite: false });
  const line = new Line(path, material);
  // Vertices are rewritten every draw; the cached bounding sphere would be stale.
  line.frustumCulled = false;
  const tint = new Color().setRGB(...trailTint(name, look, colour));
  return {
    look,
    variant,
    globe,
    halo,
    guide: { line, position, distance },
    ribbon: new Ribbon(),
    tint,
    seen: 0,
  };
}

function disposeModel({ globe, halo, guide, ribbon }: Model) {
  ribbon.dispose();
  if (halo) {
    halo.removeFromParent();
    halo.geometry.dispose();
    halo.material.dispose();
  }
  globe.removeFromParent();
  guide.line.removeFromParent();
  globe.geometry.dispose();
  globe.material.dispose();
  guide.line.geometry.dispose();
  guide.line.material.dispose();
}

/**
 * Writes the part of a reference circle that can reach the plate into `guide`, in the plate
 * frame. Centre (gx, gy, gz) and radius r are plate units; `half` is the plate half-width and
 * half-height in plate units, `px` CSS px per plate unit. Only the visible arc is sampled, so
 * chords stay sub-pixel at any zoom. Each point is centre + r (cos, sin) summed in f64 before
 * the float32 store. Returns false when no part of the circle is on the plate.
 */
function arc(
  guide: Guide,
  gx: number,
  gy: number,
  gz: number,
  r: number,
  halfW: number,
  halfH: number,
  angle: number,
  px: number,
  dashed: boolean,
) {
  // Screen y of a point is y cos(tilt) + z sin(tilt): the plate covers a disc of the circle's
  // plane centred at y0 with the radius of the plate's half-diagonal there (plus a margin).
  const cos = Math.cos(angle);
  const y0 = (-gz * Math.sin(angle)) / cos;
  const reach = 1.1 * Math.hypot(halfW, halfH / cos);
  const sx = gx;
  const sy = gy - y0;
  const d = Math.hypot(sx, sy);
  let from = 0;
  let sweep = 2 * Math.PI;
  if (d + r > reach) {
    if (Math.abs(d - r) >= reach) return false;
    const half = Math.acos(
      Math.min(1, Math.max(-1, (d * d + r * r - reach * reach) / (2 * d * r))),
    );
    from = Math.atan2(-sy, -sx) - half;
    sweep = 2 * half;
  }
  const { position, distance } = guide;
  const p = position.array as Float32Array;
  const l = distance.array as Float32Array;
  // Dash phase anchored to the absolute angle, reduced in f64, so dashes do not crawl.
  const period = generatedStyle.dashSize + generatedStyle.gapSize;
  const start = (((from % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) * r * px;
  const phase = dashed ? start % period : 0;
  for (let i = 0; i <= ARC; i++) {
    const theta = from + (sweep * i) / ARC;
    p[3 * i] = gx + r * Math.cos(theta);
    p[3 * i + 1] = gy + r * Math.sin(theta);
    p[3 * i + 2] = gz;
    l[i] = phase + ((sweep * i) / ARC) * r * px;
  }
  position.needsUpdate = true;
  distance.needsUpdate = true;
  guide.line.geometry.setDrawRange(0, ARC + 1);
  return true;
}

const finite3 = (v: Body["positionM"]) =>
  Number.isFinite(v[0]) && Number.isFinite(v[1]) && Number.isFinite(v[2]);

/**
 * Draws a read-only copy of a snapshot. Nothing here writes to the snapshot or the model:
 * positions are only translated so the view centre sits at the origin and divided by a
 * common extent, in double precision, before they reach the GPU as float32. Zoom changes
 * the camera frustum, never the stored or uploaded positions' frame.
 * `onMerged` reports whether any labels are currently merged (for the legend), and
 * `onRocheHidden` whether a drawn Roche ring lies entirely inside its primary's enlarged marker.
 */
export function createPlate(
  canvas: HTMLCanvasElement,
  overlay: HTMLCanvasElement,
  onMerged: (merged: boolean) => void = () => {},
  onRocheHidden: (hidden: boolean) => void = () => {},
) {
  const drawing = overlay.getContext("2d");
  const context = canvas.getContext("webgl2", { antialias: true });
  if (!context || !drawing) throw new Error("Graphics context unavailable");
  const ctx = drawing;
  const renderer = new WebGLRenderer({ canvas, context });
  const world = new Scene();
  const field = starField();
  // Science overlays (habitable zones, Roche rings) render in their own pass between the star
  // field and the bodies, so bands never paint over planets, guides or trails.
  const under = new Scene();
  under.background = field;
  const rings = createRings((m) => under.add(m));
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0.01, 50);
  const models = new Map<string, Model>();
  const markers: Marker[] = [];
  const projected = new Vector3();
  const toLight = new Vector3();
  // Per-frame light sources: origin-relative x, y, z (m) and weight, reused across frames.
  let lights = new Float64Array(16 * 4);
  const history = new History();
  const warned = new Set<string>();
  let frame = 0;
  let pick: (x: number, y: number) => number | undefined = () => undefined;
  // The last drawn frame, for placement (screen px <-> snapshot metres); null before a draw.
  let last: Frame | null = null;
  let width = 0;
  let height = 0;
  let ratio = 0;

  function warnOnce(key: string, message: string) {
    if (warned.has(key)) return;
    warned.add(key);
    console.warn(message);
  }

  function marker(slot: number): Marker {
    let m = markers[slot];
    if (!m) {
      m = {
        index: 0,
        name: "",
        x: 0,
        y: 0,
        radius: 0,
        massKg: 0,
        generated: false,
        minor: false,
      };
      markers[slot] = m;
    }
    return m;
  }

  function draw(
    { snapshot, selected, trueScale, guides }: ViewportProps,
    { tilt, span, follow }: Camera,
    { trails, overlays: overlayLayers }: Layers,
    aim?: Aim | null,
  ) {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w || !h) return;
    frame++;
    const density = Math.min(
      window.devicePixelRatio || 1,
      2,
      4096 / Math.max(w, h),
      Math.sqrt(PIXEL_BUDGET / (w * h)),
    );
    if (w !== width || h !== height || ratio !== density) {
      width = w;
      height = h;
      ratio = density;
      renderer.setPixelRatio(ratio);
      renderer.setSize(w, h, false);
      overlay.width = Math.round(w * ratio);
      overlay.height = Math.round(h * ratio);
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    }

    const { bodies } = snapshot;
    // Frame origin: the heaviest star (index 0 when bodies carry no kind, as before).
    const origin = originOf(bodies);
    // Sampling is gated by simulated time, so redraws for camera or resize add nothing.
    history.sample(snapshot, origin);
    const sun = bodies[origin];
    const sunOk = sun !== undefined && finite3(sun.positionM);
    if (sun && !sunOk)
      warnOnce(
        "sun",
        `Space Lab view: the position of ${sun.name} (frame origin) is not finite; skipping the frame.`,
      );
    const sx = sunOk ? sun.positionM[0] : 0;
    const sy = sunOk ? sun.positionM[1] : 0;
    const sz = sunOk ? sun.positionM[2] : 0;
    // Follow centre: the selected body's origin-relative position, in f64 metres. The view is
    // translated by it; the scale (extent, zoom) is untouched. Falls back to the origin.
    let cx = 0;
    let cy = 0;
    let cz = 0;
    const target = follow && selected !== origin ? bodies[selected] : undefined;
    if (sunOk && target && finite3(target.positionM)) {
      cx = target.positionM[0] - sx;
      cy = target.positionM[1] - sy;
      cz = target.positionM[2] - sz;
    }

    // Common extent: the widest initial orbit, so the plate frame is fixed during a run.
    // The view radius (span) only sets the camera's pixels per plate unit.
    const extent = extentOf(bodies);
    const view = span !== null && span > 0 && Number.isFinite(span) ? span : extent;
    const angle = (tilt * Math.PI) / 180;
    const base = baseOf(w, h, tilt);
    const px = (base * extent) / view;
    // Enhanced sizes follow the plate size and, beyond a 5 au view radius, shrink with the
    // square root of the zoom (to 0.3x at 55 au) so the Sun does not swallow Jupiter.
    const enhance =
      Math.min(1.3, Math.max(0.55, base / 355)) *
      Math.min(1, Math.max(0.3, Math.sqrt((5 * AU) / view)));
    camera.left = -w / (2 * px);
    camera.right = -camera.left;
    camera.top = h / (2 * px);
    camera.bottom = -camera.top;
    camera.position.set(0, -10 * Math.sin(angle), 10 * Math.cos(angle));
    camera.lookAt(0, 0, 0);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();

    // Host star of each body (worker derived.host, else the Hill heuristic; scale.ts) and the
    // centre of its reference circle (the host, or a binary's barycentre for circumbinary orbits).
    const hosts = hostsOf(bodies);
    const centres = guideCentresOf(bodies, hosts);
    // In a fully generated system the per-body marks (diamond, suffix, dashed circle) are
    // dropped; the legend says it once.
    const uniform = allGenerated(bodies);
    // Light sources for planet shading (ART): every star, weighted by L / d^2 at the planet.
    // L is the snapshot luminosity, or M^3.5 when it is missing; black holes give no light.
    const primaries = primariesOf(bodies);
    if (lights.length < primaries.length * 4) lights = new Float64Array(primaries.length * 4);
    let lightCount = 0;
    for (const i of primaries) {
      const b = bodies[i] as Body;
      if (!finite3(b.positionM) || kindOf(bodies, i) === "blackHole") continue;
      const l =
        typeof b.luminosityW === "number" && b.luminosityW > 0
          ? b.luminosityW
          : Math.max(b.massKg, 0) ** MASS_LIGHT_EXP;
      if (!(l > 0) || !Number.isFinite(l)) continue;
      const o = 4 * lightCount++;
      lights[o] = b.positionM[0] - sx;
      lights[o + 1] = b.positionM[1] - sy;
      lights[o + 2] = b.positionM[2] - sz;
      lights[o + 3] = l;
    }

    let count = 0;
    if (sunOk) {
      for (let index = 0; index < bodies.length; index++) {
        const body = bodies[index] as Body;
        const kind = kindOf(bodies, index);
        const look = lookOf(kind, body.generated);
        const colour = look === "star" ? blackbodyRgb(body.teffK) : undefined;
        const dashed = body.generated && !uniform;
        const variant = `${look}:${dashed}:${colour?.join(",") ?? ""}`;
        let model = models.get(body.name);
        if (model && model.variant !== variant) {
          disposeModel(model);
          model = undefined;
        }
        if (!model) {
          model = makeBody(body.name, look, dashed, variant, colour);
          models.set(body.name, model);
          world.add(model.globe, model.guide.line, model.ribbon.mesh);
          if (model.halo) world.add(model.halo);
        }
        model.seen = frame;
        const { globe, guide, halo } = model;
        // A black hole's true-scale disc is its shadow (SHADOW_RS times R_s = radiusM).
        const exact = ((look === "blackHole" ? SHADOW_RS : 1) * body.radiusM * px) / extent;
        // Stars with a kind scale gently with their true radius (R^1/4, 0.6x to 1.5x): art.
        const starScale =
          body.kind === "star" && body.radiusM > 0
            ? Math.min(1.5, Math.max(0.6, (body.radiusM / SUN_RADIUS_M) ** 0.25))
            : 1;
        const enhanced =
          look === "star"
            ? starSize * starScale
            : look === "blackHole"
              ? kindSizes.blackHole
              : (sizes[body.name] ?? (body.kind ? kindSizes[body.kind] : defaultSize));
        const radius = trueScale ? exact : Math.max(exact, MIN_MARKER, enhanced * enhance);
        if (!finite3(body.positionM) || !Number.isFinite(body.radiusM)) {
          warnOnce(
            `body:${body.name}`,
            `Space Lab view: ${body.name} has a non-finite position or radius; not drawing it.`,
          );
          globe.visible = false;
          if (halo) halo.visible = false;
          guide.line.visible = false;
          model.ribbon.mesh.visible = false;
          continue;
        }
        const rx = body.positionM[0] - sx;
        const ry = body.positionM[1] - sy;
        const rz = body.positionM[2] - sz;
        globe.visible = true;
        globe.position.set((rx - cx) / extent, (ry - cy) / extent, (rz - cz) / extent);
        globe.scale.setScalar(Math.max(radius, 1e-6) / px);
        if (halo) {
          // The corona (or ring) is a camera-facing billboard scaled with the marker.
          halo.visible = !trueScale;
          halo.position.copy(globe.position);
          halo.scale.copy(globe.scale);
          halo.quaternion.copy(camera.quaternion);
        }
        if (look !== "star" && look !== "blackHole") {
          // Sum of unit directions to each star weighted by L / d^2 (art, not radiative
          // transfer). Falls back to the host star, then the origin, when nothing shines.
          toLight.set(0, 0, 0);
          for (let k = 0; k < lightCount; k++) {
            const o = 4 * k;
            const dx = (lights[o] as number) - rx;
            const dy = (lights[o + 1] as number) - ry;
            const dz = (lights[o + 2] as number) - rz;
            const d2 = dx * dx + dy * dy + dz * dz;
            if (!(d2 > 0)) continue;
            const f = (lights[o + 3] as number) / (d2 * Math.sqrt(d2));
            toLight.x += f * dx;
            toLight.y += f * dy;
            toLight.z += f * dz;
          }
          if (toLight.lengthSq() === 0 || !Number.isFinite(toLight.lengthSq())) {
            const host = bodies[hosts[index] ?? -1];
            if (host && finite3(host.positionM))
              toLight.set(
                host.positionM[0] - sx - rx,
                host.positionM[1] - sy - ry,
                host.positionM[2] - sz - rz,
              );
            else toLight.set(-rx, -ry, -rz);
          }
          globe.material.uniforms.toSun?.value.copy(toLight).normalize();
        }
        const centre = centres[index];
        if (index === origin || !centre) {
          guide.line.visible = false;
          model.ribbon.mesh.visible = false;
        } else {
          // Initial reference circle: radius orbitM, centred on the host star's current
          // position or the binary barycentre (origin-relative, minus the follow centre).
          const hx = centre[0] - sx - cx;
          const hy = centre[1] - sy - cy;
          const hz = centre[2] - sz - cz;
          const ring = Number.isFinite(body.orbitM) && body.orbitM > 0;
          const line = guide.line;
          line.visible =
            guides &&
            ring &&
            arc(
              guide,
              hx / extent,
              hy / extent,
              hz / extent,
              body.orbitM / extent,
              w / (2 * px),
              h / (2 * px),
              angle,
              px,
              dashed,
            );
          line.material.color.copy(index === selected ? amber : guideBlue);
          line.material.opacity = index === selected ? 0.72 : 0.38;
          const { ribbon } = model;
          if (trails && ribbon.update(history.ring(index), rx, ry, rz, cx, cy, cz, extent))
            ribbon.style(
              index === selected ? amber : model.tint,
              index === selected ? 0.95 : 0.75,
              w,
              h,
              ratio,
            );
          else ribbon.mesh.visible = false;
        }
        projected.copy(globe.position).project(camera);
        const m = marker(count++);
        m.index = index;
        m.name = body.name;
        m.x = (w * (1 + projected.x)) / 2;
        m.y = (h * (1 - projected.y)) / 2;
        m.radius = radius;
        m.massKg = Number.isFinite(body.massKg) ? body.massKg : 0;
        m.generated = body.generated && !uniform;
        m.minor = body.kind === "moon" || body.kind === "small";
      }
    }
    markers.length = count;

    // Dispose models for bodies that left the snapshot (for example a removed Nova).
    for (const [key, model] of models) {
      if (model.seen === frame) continue;
      disposeModel(model);
      models.delete(key);
    }

    // Enhanced markers of an unresolved group would be painted over each other: only the
    // primary (and the selection) keeps its globe. True scale draws everything as it is.
    const groups = group(markers);
    if (!trueScale)
      for (const members of groups)
        for (let k = 1; k < members.length; k++) {
          const { index } = members[k] as Marker;
          const hidden = index !== selected && models.get((bodies[index] as Body).name);
          if (hidden) {
            hidden.globe.visible = false;
            if (hidden.halo) hidden.halo.visible = false;
          }
        }

    const shown = visibleOverlays(
      overlaysOf(snapshot),
      selected,
      overlayLayers ?? { hz: false, roche: false, lagrange: false },
    );
    rings.update(sunOk ? { sx, sy, sz, cx, cy, cz, extent, px, ratio } : null, bodies, shown);
    // A Roche ring whose fluid radius is within the primary's enhanced marker cannot be seen
    // (the ring pass is behind the bodies); the legend says so. True scale never hides it.
    onRocheHidden(
      !trueScale &&
        shown.roche.some((r) => {
          const m = markers.find((k) => k.index === r.primary);
          return m !== undefined && (r.fluidM / extent) * px <= m.radius;
        }),
    );
    renderer.autoClear = false;
    renderer.clear();
    renderer.render(under, camera);
    renderer.clearDepth();
    renderer.render(world, camera);
    // Root font size, read per frame: a text-size change does not always resize the canvas.
    const rootPx = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
    const notes = annotate(ctx, w, h, markers, groups, selected, textScale(rootPx));
    last = sunOk
      ? { width: w, height: h, px, extent, angle, centre: [sx + cx, sy + cy, sz + cz] }
      : null;
    if (last) drawLagrange(ctx, last, shown.lagrange);
    if (aim && last) drawAim(ctx, last, aim);
    pick = notes.pick;
    onMerged(notes.merged);
  }

  return {
    draw,
    pick: (x: number, y: number) => pick(x, y),
    frame: () => last,
    /** Screen CSS px of body `index`'s marker in the last draw, or null when it was not drawn. */
    where(index: number): [number, number] | null {
      const m = markers.find((k) => k.index === index);
      return m ? [m.x, m.y] : null;
    },
    dispose() {
      for (const model of models.values()) disposeModel(model);
      models.clear();
      rings.dispose();
      field.dispose();
      // dispose() keeps the context alive so a StrictMode remount can reuse the canvas; a canvas
      // that has left the document releases its context at once instead of waiting for GC.
      renderer.dispose();
      if (!canvas.isConnected) renderer.forceContextLoss();
    },
  };
}
