import {
  BufferGeometry,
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
import { corona, generatedStyle, type Look, lookOf, starField, surface } from "./art";
import { annotate, type Marker } from "./labels";

export type Camera = { tilt: number; zoom: number };

// Enhanced marker radii in CSS px. Illustrative sizes only; positions are never exaggerated.
const sizes: Record<string, number> = { Mercury: 7, Venus: 13, Earth: 16, Mars: 10 };
const starSize = 32;
const defaultSize = 11;
const AU = 1.495978707e11;

type Model = {
  look: Look;
  globe: Mesh<SphereGeometry, ReturnType<typeof surface>>;
  guide: LineLoop<BufferGeometry, LineBasicMaterial>;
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
  return { look, globe, guide, seen: 0 };
}

function disposeModel({ globe, guide }: Model) {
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

  function draw({ snapshot, selected, trueScale, guides }: ViewportProps, { tilt, zoom }: Camera) {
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
    const sun = bodies[0];
    const sunOk = sun !== undefined && finite3(sun.positionM);
    if (sun && !sunOk)
      warnOnce("sun", "Space Lab view: the Sun position is not finite; skipping the frame.");
    const [sx, sy, sz] = sunOk ? sun.positionM : [0, 0, 0];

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
          world.add(model.globe, model.guide);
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
          continue;
        }
        const [x, y, z] = body.positionM;
        globe.visible = true;
        globe.position.set((x - sx) / extent, (y - sy) / extent, (z - sz) / extent);
        globe.scale.setScalar(Math.max(radius, 1e-6) / px);
        if (index === 0) {
          glow.visible = !trueScale;
          glow.position.copy(globe.position);
          glow.scale.copy(globe.scale);
          glow.quaternion.copy(camera.quaternion);
          guide.visible = false;
        } else {
          globe.material.uniforms.toSun?.value.copy(globe.position).normalize().negate();
          // Initial reference circle: radius orbitM (starting distance), centered on the
          // current Sun position, which is the origin of this Sun-centred frame.
          const ring = Number.isFinite(body.orbitM) && body.orbitM > 0;
          guide.visible = guides && ring;
          guide.position.set(0, 0, 0);
          if (ring) guide.scale.setScalar(body.orbitM / extent);
          guide.material.color.set(index === selected ? "#ffc36b" : "#99b4da");
          guide.material.opacity = index === selected ? 0.72 : 0.38;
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
