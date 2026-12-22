import {
  BufferGeometry,
  LineBasicMaterial,
  LineLoop,
  Mesh,
  OrthographicCamera,
  PlaneGeometry,
  Scene,
  SphereGeometry,
  Vector3,
  WebGLRenderer,
} from "three";
import type { ViewportProps } from "../model";
import { corona, starField, surface } from "./art";
import { annotate } from "./labels";

export type Camera = { tilt: number; zoom: number };

const sizes: Record<string, number> = { Sun: 32, Mercury: 7, Venus: 13, Earth: 16, Mars: 10 };

function makeBody(name: string) {
  const globe = new Mesh(new SphereGeometry(1, 48, 32), surface(name));
  const path = new BufferGeometry().setFromPoints(
    Array.from({ length: 256 }, (_, i) => {
      const theta = (i * Math.PI) / 128;
      return new Vector3(Math.cos(theta), Math.sin(theta), 0);
    }),
  );
  const guide = new LineLoop(path, new LineBasicMaterial({ transparent: true, depthWrite: false }));
  return { globe, guide };
}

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
  const models = new Map<string, ReturnType<typeof makeBody>>();
  let pick: (x: number, y: number) => number | undefined = () => undefined;
  let width = 0;
  let height = 0;
  let ratio = 0;

  function draw({ snapshot, selected, trueScale, guides }: ViewportProps, { tilt, zoom }: Camera) {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    const sun = snapshot.bodies[0];
    if (!w || !h || !sun) return;
    const density = Math.min(window.devicePixelRatio, 2, 4096 / Math.max(w, h));
    if (w !== width || h !== height || ratio !== density) {
      width = w;
      height = h;
      ratio = density;
      renderer.setPixelRatio(ratio);
      renderer.setSize(w, h, false);
      overlay.width = w * ratio;
      overlay.height = h * ratio;
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    }
    // Normalize in double precision before positions reach the GPU.
    const extent = Math.max(...snapshot.bodies.map((b) => b.orbitM));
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

    for (const { globe, guide } of models.values()) {
      globe.visible = false;
      guide.visible = false;
    }
    const markers = snapshot.bodies.map((body, index) => {
      let model = models.get(body.name);
      if (!model) {
        model = makeBody(body.name);
        models.set(body.name, model);
        world.add(model.globe, model.guide);
      }
      const { globe, guide } = model;
      const radius = trueScale
        ? (body.radiusM / extent) * px
        : (sizes[body.name] ?? 11) * Math.min(1.3, Math.max(0.55, px / 355));
      globe.visible = true;
      globe.position
        .set(...body.positionM)
        .sub(new Vector3(...sun.positionM))
        .divideScalar(extent);
      globe.scale.setScalar(radius / px);
      if (index === 0) {
        glow.visible = !trueScale;
        glow.scale.copy(globe.scale);
        glow.quaternion.copy(camera.quaternion);
      } else {
        globe.material.uniforms.toSun?.value.copy(globe.position).normalize().negate();
        guide.visible = guides;
        guide.scale.setScalar(body.orbitM / extent);
        guide.material.color.set(index === selected ? "#ffbf6a" : "#99b4da");
        guide.material.opacity = index === selected ? 0.72 : 0.38;
      }
      const p = globe.position.clone().project(camera);
      return { index, name: body.name, x: (w * (1 + p.x)) / 2, y: (h * (1 - p.y)) / 2, radius };
    });
    renderer.render(world, camera);
    pick = annotate(ctx, w, h, markers, selected);
  }

  return {
    draw,
    pick: (x: number, y: number) => pick(x, y),
    dispose() {
      for (const { globe, guide } of models.values()) {
        globe.geometry.dispose();
        globe.material.dispose();
        guide.geometry.dispose();
        guide.material.dispose();
      }
      glow.geometry.dispose();
      glow.material.dispose();
      field.dispose();
      renderer.dispose();
    },
  };
}
