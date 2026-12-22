import {
  BufferGeometry,
  Color,
  LineBasicMaterial,
  LineDashedMaterial,
  LineLoop,
  Mesh,
  OrthographicCamera,
  PlaneGeometry,
  Scene,
  SphereGeometry,
  Vector3,
  WebGLRenderer,
} from "three";
import type { Body, ViewportProps } from "../model";
import { corona, generatedStyle, type Look, lookOf, starField, surface, trailTint } from "./art";
import { annotate, type Marker } from "./labels";
import { History, Ribbon } from "./trails";

/** View-only state. `follow` centres the view on the selected body; it never changes scale. */
export type Camera = { tilt: number; zoom: number; follow: boolean };
export type Layers = { trails: boolean };

// Enhanced marker radii in CSS px. Illustrative sizes only; positions are never exaggerated.
const sizes: Record<string, number> = { Mercury: 7, Venus: 13, Earth: 16, Mars: 10 };
const starSize = 32;
const defaultSize = 11;
const AU = 1.495978707e11;
// Parsed once: Color.set(string) runs a regex, which allocates, so draws only copy these.
const amber = new Color("#ffc36b");
const guideBlue = new Color("#99b4da");

type Model = {
  look: Look;
  globe: Mesh<SphereGeometry, ReturnType<typeof surface>>;
  guide: LineLoop<BufferGeometry, LineBasicMaterial>;
  ribbon: Ribbon;
  tint: Color;
  seen: number;
};

function makeBody(name: string, look: Look): Model {
  const globe = new Mesh(new SphereGeometry(1, 48, 32), surface(name, look));
  const path = new BufferGeometry().setFromPoints(
    Array.from({ length: 256 }, (_, i) => {
      const theta = (i * Math.PI) / 128;
      return new Vector3(Math.cos(theta), Math.sin(theta), 0);
    }),
  );
  const material =
    look === "generated"
      ? new LineDashedMaterial({
          transparent: true,
          depthWrite: false,
          dashSize: generatedStyle.dashSize,
          gapSize: generatedStyle.gapSize,
        })
      : new LineBasicMaterial({ transparent: true, depthWrite: false });
  const guide = new LineLoop(path, material);
  if (look === "generated") guide.computeLineDistances();
  const tint = new Color().setRGB(...trailTint(name, look));
  return { look, globe, guide, ribbon: new Ribbon(), tint, seen: 0 };
}

function disposeModel({ globe, guide, ribbon }: Model) {
  ribbon.dispose();
  globe.removeFromParent();
  guide.removeFromParent();
  globe.geometry.dispose();
  globe.material.dispose();
  guide.geometry.dispose();
  guide.material.dispose();
}

const finite3 = (v: Body["positionM"]) =>
  Number.isFinite(v[0]) && Number.isFinite(v[1]) && Number.isFinite(v[2]);

/**
 * Draws a read-only copy of a snapshot. Nothing here writes to the snapshot or the model:
 * positions are only translated so the Sun sits at the origin and divided by a common
 * extent, in double precision, before they reach the GPU as float32.
 */
export function createPlate(canvas: HTMLCanvasElement, overlay: HTMLCanvasElement) {
  const drawing = overlay.getContext("2d");
  const context = canvas.getContext("webgl2", { antialias: true });
  if (!context || !drawing) throw new Error("Graphics context unavailable");
  const ctx = drawing;
  const renderer = new WebGLRenderer({ canvas, context });
  const world = new Scene();
  const field = starField();
  world.background = field;
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0.01, 50);
  const glow = new Mesh(new PlaneGeometry(10, 10), corona());
  world.add(glow);
  const models = new Map<string, Model>();
  const markers: Marker[] = [];
  const projected = new Vector3();
  const sunAt = new Vector3();
  const history = new History();
  const warned = new Set<string>();
  let frame = 0;
  let pick: (x: number, y: number) => number | undefined = () => undefined;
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
      m = { index: 0, name: "", x: 0, y: 0, radius: 0, generated: false };
      markers[slot] = m;
    }
    return m;
  }

  function draw(
    { snapshot, selected, trueScale, guides }: ViewportProps,
    { tilt, zoom, follow }: Camera,
    { trails }: Layers,
  ) {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w || !h) return;
    frame++;
    const density = Math.min(window.devicePixelRatio || 1, 2, 4096 / Math.max(w, h));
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
    // Sampling is gated by simulated time, so redraws for camera or resize add nothing.
    history.sample(snapshot);
    const sun = bodies[0];
    const sunOk = sun !== undefined && finite3(sun.positionM);
    if (sun && !sunOk)
      warnOnce("sun", "Space Lab view: the Sun position is not finite; skipping the frame.");
    const sx = sunOk ? sun.positionM[0] : 0;
    const sy = sunOk ? sun.positionM[1] : 0;
    const sz = sunOk ? sun.positionM[2] : 0;
    // Follow centre: the selected body's Sun-relative position, in f64 metres. The view is
    // translated by it; the scale (extent, zoom) is untouched. Falls back to the Sun.
    let cx = 0;
    let cy = 0;
    let cz = 0;
    const target = follow && selected > 0 ? bodies[selected] : undefined;
    if (sunOk && target && finite3(target.positionM)) {
      cx = target.positionM[0] - sx;
      cy = target.positionM[1] - sy;
      cz = target.positionM[2] - sz;
    }

    // Common extent: the widest initial orbit, so the plate keeps one scale during a run.
    let extent = 0;
    for (const b of bodies) if (Number.isFinite(b.orbitM) && b.orbitM > extent) extent = b.orbitM;
    if (!(extent > 0)) extent = AU;

    const angle = (tilt * Math.PI) / 180;
    const px = zoom * Math.min(0.44 * w, (0.4 * h) / Math.cos(angle));
    camera.left = -w / (2 * px);
    camera.right = -camera.left;
    camera.top = h / (2 * px);
    camera.bottom = -camera.top;
    camera.position.set(0, -10 * Math.sin(angle), 10 * Math.cos(angle));
    camera.lookAt(0, 0, 0);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();

    glow.visible = false;
    let count = 0;
    if (sunOk) {
      for (let index = 0; index < bodies.length; index++) {
        const body = bodies[index] as Body;
        const look = lookOf(index, body.generated);
        let model = models.get(body.name);
        if (model && model.look !== look) {
          disposeModel(model);
          model = undefined;
        }
        if (!model) {
          model = makeBody(body.name, look);
          models.set(body.name, model);
          world.add(model.globe, model.guide, model.ribbon.mesh);
        }
        model.seen = frame;
        const { globe, guide } = model;
        const radius = trueScale
          ? (body.radiusM / extent) * px
          : (look === "star" ? starSize : (sizes[body.name] ?? defaultSize)) *
            Math.min(1.3, Math.max(0.55, px / 355));
        if (!finite3(body.positionM) || !Number.isFinite(body.radiusM)) {
          warnOnce(
            `body:${body.name}`,
            `Space Lab view: ${body.name} has a non-finite position or radius; not drawing it.`,
          );
          globe.visible = false;
          guide.visible = false;
          model.ribbon.mesh.visible = false;
          continue;
        }
        const rx = body.positionM[0] - sx;
        const ry = body.positionM[1] - sy;
        const rz = body.positionM[2] - sz;
        globe.visible = true;
        globe.position.set((rx - cx) / extent, (ry - cy) / extent, (rz - cz) / extent);
        globe.scale.setScalar(Math.max(radius, 1e-6) / px);
        if (index === 0) {
          glow.visible = !trueScale;
          glow.position.copy(globe.position);
          glow.scale.copy(globe.scale);
          glow.quaternion.copy(camera.quaternion);
          guide.visible = false;
          model.ribbon.mesh.visible = false;
        } else {
          sunAt.set(-cx / extent, -cy / extent, -cz / extent);
          globe.material.uniforms.toSun?.value.copy(sunAt).sub(globe.position).normalize();
          // Initial reference circle: radius orbitM (starting distance), centered on the
          // current Sun position (the origin of the Sun-centred frame, minus the follow centre).
          const ring = Number.isFinite(body.orbitM) && body.orbitM > 0;
          guide.visible = guides && ring;
          guide.position.copy(sunAt);
          if (ring) guide.scale.setScalar(body.orbitM / extent);
          guide.material.color.copy(index === selected ? amber : guideBlue);
          guide.material.opacity = index === selected ? 0.72 : 0.38;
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
        m.generated = look === "generated";
      }
    }
    markers.length = count;

    // Dispose models for bodies that left the snapshot (for example a removed Nova).
    for (const [key, model] of models) {
      if (model.seen === frame) continue;
      disposeModel(model);
      models.delete(key);
    }

    renderer.render(world, camera);
    pick = annotate(ctx, w, h, markers, selected);
  }

  return {
    draw,
    pick: (x: number, y: number) => pick(x, y),
    dispose() {
      for (const model of models.values()) disposeModel(model);
      models.clear();
      glow.geometry.dispose();
      glow.material.dispose();
      field.dispose();
      // dispose() keeps the context alive so a StrictMode remount can reuse the canvas.
      renderer.dispose();
    },
  };
}
