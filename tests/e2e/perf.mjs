// Performance probe (TASK-0051, docs/PERFORMANCE.md). Informational, not a gate: it prints
// JSON numbers and exits 0. Drives the production build (dist/) in installed Chrome
// (playwright-core, channel "chrome") through `vite preview`, like smoke.mjs.
// Run: node tests/e2e/perf.mjs [sections] [--memory-ms=120000] [--loads=5] [--big]
//   sections: comma list of bundle,load,play,memory,rel,stars,churn (default: all)
//   --big: run play/memory at 2560x1440, deviceScaleFactor 2, instead of 1440x900 at 1.
// Prerequisites: dist/ (npm run build) and Chrome; without them it prints SKIPPED and exits 0.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { brotliCompressSync, constants, gzipSync } from "node:zlib";

const root = fileURLToPath(new URL("../../", import.meta.url));
const flag = (name, fallback) =>
  (process.argv.find((a) => a.startsWith(`--${name}=`)) ?? `=${fallback}`).split("=")[1];
const sections = (
  process.argv.slice(2).find((a) => !a.startsWith("--")) ??
  "bundle,load,play,memory,rel,stars,churn"
).split(",");
const memMs = Number(flag("memory-ms", 120_000));
const loads = Number(flag("loads", 5));
const big = process.argv.includes("--big");
if (!existsSync(`${root}dist/index.html`)) {
  console.log("SKIPPED: dist/index.html not found. Run npm run build first.");
  process.exit(0);
}
const { chromium } = await import("playwright-core");
const { preview } = await import("vite");
const out = {};
const q = (xs, p) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : NaN;
};
const r1 = (x) => Math.round(x * 10) / 10;

if (sections.includes("bundle")) {
  const dir = `${root}dist/assets/`;
  out.bundle = readdirSync(dir)
    .filter((f) => f.endsWith(".js") || f.endsWith(".css"))
    .map((f) => {
      const b = readFileSync(dir + f);
      return {
        file: f,
        raw: b.length,
        gzip: gzipSync(b, { level: 9 }).length,
        brotli: brotliCompressSync(b, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }).length,
      };
    });
  out.wasm = statSync(`${root}apps/web/public/lab.wasm`).size;
}

// Instrumentation: WebGL object balance, colour clears (= frames drawn), contexts, long tasks.
const INSTR = () => {
  const c = { create: {}, del: {}, clears: 0, contexts: 0, lost: 0, long: [], gpu: [] };
  window.__perf = c;
  for (const P of [WebGL2RenderingContext.prototype]) {
    for (const k of Object.getOwnPropertyNames(P)) {
      const m =
        /^(create|delete)(Buffer|Texture|Program|Shader|Framebuffer|Renderbuffer|VertexArray)$/.exec(
          k,
        );
      if (!m) continue;
      const f = P[k];
      P[k] = function (...a) {
        const t = m[1] === "create" ? c.create : c.del;
        t[m[2]] = (t[m[2]] ?? 0) + 1;
        return f.apply(this, a);
      };
    }
    const clear = P.clear;
    P.clear = function (bits) {
      if (bits & this.COLOR_BUFFER_BIT) {
        c.clears++;
        c.firstClear ??= performance.now();
        if (window.__syncGpu && this.canvas.closest?.(".viewport-frame")) {
          c.plateGl = this;
          c.t0 ??= performance.now();
        }
      }
      return clear.call(this, bits);
    };
    // Plate draw cost with the GPU included (opt-in, window.__syncGpu): from the colour clear
    // that starts a plate frame to the label overlay's clearRect right after renderer.render(),
    // where a 1-pixel readPixels waits for the GPU to finish (and resolve MSAA).
    const clearRect = CanvasRenderingContext2D.prototype.clearRect;
    const px = new Uint8Array(4);
    CanvasRenderingContext2D.prototype.clearRect = function (...a) {
      const gl = c.plateGl;
      if (c.t0 !== undefined && gl && this.canvas.parentElement === gl.canvas.parentElement) {
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
        c.gpu.push(performance.now() - c.t0);
        c.t0 = undefined;
      }
      return clearRect.apply(this, a);
    };
  }
  const gc = HTMLCanvasElement.prototype.getContext;
  const seen = new WeakSet();
  HTMLCanvasElement.prototype.getContext = function (type, ...a) {
    const ctx = gc.call(this, type, ...a);
    if (ctx && /webgl/.test(type) && !seen.has(ctx)) {
      seen.add(ctx);
      c.contexts++;
      this.addEventListener("webglcontextlost", () => c.lost++);
    }
    return ctx;
  };
  new PerformanceObserver((l) => {
    for (const e of l.getEntries()) c.long.push({ t: e.startTime, d: e.duration });
  }).observe({ type: "longtask", buffered: true });
  // First enabled Play button = first snapshot applied.
  const mo = new MutationObserver(() => {
    const b = document.querySelector("#play-button");
    if (b && !b.disabled && c.ready === undefined) {
      c.ready = performance.now();
      mo.disconnect();
    }
  });
  mo.observe(document, { subtree: true, childList: true, attributes: true });
};

const server = await preview({
  root,
  configFile: `${root}vite.config.ts`,
  logLevel: "warn",
  preview: { port: 0 },
});
const url = server.resolvedUrls.local[0];
let browser;
try {
  browser = await chromium.launch({ channel: "chrome", headless: true });
} catch (err) {
  await server.close();
  console.log(`SKIPPED: Chrome did not launch (${String(err).split("\n")[0]})`);
  process.exit(0);
}
out.chrome = browser.version();

async function open(opts = {}) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, ...opts });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  const warnings = [];
  page.on(
    "console",
    (m) => (m.type() === "error" || m.type() === "warning") && warnings.push(m.text()),
  );
  page.on("pageerror", (e) => warnings.push(`pageerror ${e.message}`));
  await page.addInitScript(INSTR);
  const cdp = await context.newCDPSession(page);
  await cdp.send("Performance.enable");
  return { context, page, cdp, warnings };
}
const metrics = async (cdp) =>
  Object.fromEntries(
    (await cdp.send("Performance.getMetrics")).metrics.map((m) => [m.name, m.value]),
  );
const button = (page, name) => page.getByRole("button", { name });

async function sixteen(page) {
  await page.goto(url);
  await page.locator("#play-button:enabled").waitFor();
  const count = () =>
    page
      .getByRole("group", { name: /^bodies$/i })
      .getByRole("radio")
      .count();
  let n = await count();
  for (let i = 0; n < 16; i++) {
    await button(page, "Add a planet, moon or small body…").click();
    await page.getByLabel("Orbits", { exact: true }).selectOption({ index: 0 });
    const field = page.getByLabel(/^Circular orbit radius in au/);
    const au = (2.2 + 0.37 * i).toFixed(2);
    await field.fill(au);
    await button(page, new RegExp(`^Place on circular orbit at ${au.replace(".", "\\.")}`)).click();
    for (let t = 0; t < 50 && (await count()) <= n; t++) await page.waitForTimeout(100);
    n = await count();
  }
  const overlays = page.getByRole("group", { name: "Overlays", exact: true });
  for (const c of await overlays.getByRole("checkbox").all())
    if (!(await c.isChecked())) await c.check();
  // TASK-0047 renamed the rate labels ("60 d/s" became "60 days/s").
  await page.getByText("60 days/s", { exact: true }).click();
  return n;
}

/** rAF intervals and draws during `ms` of play, plus CDP main-thread metric deltas. */
async function sampleWindow(page, cdp, ms) {
  const m0 = await metrics(cdp);
  const res = await page.evaluate(async (ms) => {
    const c = window.__perf;
    const clears0 = c.clears;
    const long0 = c.long.length;
    const gaps = [];
    let last = performance.now();
    const t0 = last;
    await new Promise((done) => {
      const tick = (t) => {
        gaps.push(t - last);
        last = t;
        if (t - t0 < ms) requestAnimationFrame(tick);
        else done();
      };
      requestAnimationFrame(tick);
    });
    const secs = (performance.now() - t0) / 1000;
    const long = c.long.slice(long0);
    return { gaps, draws: (c.clears - clears0) / secs, secs, long };
  }, ms);
  const m1 = await metrics(cdp);
  const per = (k) => ((m1[k] - m0[k]) * 1000) / res.secs; // ms of main thread per second
  return {
    fps: r1(res.gaps.length / res.secs),
    frameP50: r1(q(res.gaps, 0.5)),
    frameP95: r1(q(res.gaps, 0.95)),
    frameMax: r1(Math.max(...res.gaps)),
    over33: res.gaps.filter((g) => g > 33.4).length,
    drawsPerS: r1(res.draws),
    taskMsPerS: r1(per("TaskDuration")),
    scriptMsPerS: r1(per("ScriptDuration")),
    layoutMsPerS: r1(per("LayoutDuration")),
    styleMsPerS: r1(per("RecalcStyleDuration")),
    longTasks: res.long.length,
    longMax: r1(Math.max(0, ...res.long.map((l) => l.d))),
  };
}

async function snapshotMem(page, cdp) {
  await cdp.send("HeapProfiler.collectGarbage");
  await cdp.send("HeapProfiler.collectGarbage");
  const m = await metrics(cdp);
  const dom = await cdp.send("Memory.getDOMCounters");
  const gl = await page.evaluate(() => {
    const c = window.__perf;
    const live = {};
    for (const k of Object.keys(c.create)) live[k] = c.create[k] - (c.del[k] ?? 0);
    return { live, contexts: c.contexts, lost: c.lost };
  });
  return {
    heapMB: r1(m.JSHeapUsedSize / 2 ** 20),
    nodes: dom.nodes,
    listeners: dom.jsEventListeners,
    ...gl,
  };
}

try {
  if (sections.includes("load")) {
    const runs = [];
    for (let i = 0; i < loads; i++) {
      const { context, page } = await open();
      await page.goto(url, { waitUntil: "load" });
      await page.locator("#play-button:enabled").waitFor();
      runs.push(
        await page.evaluate(() => {
          const nav = performance.getEntriesByType("navigation")[0];
          const fcp = performance.getEntriesByName("first-contentful-paint")[0];
          const js = performance
            .getEntriesByType("resource")
            .filter((r) => /\.(js|wasm)$/.test(r.name))
            .reduce((s, r) => s + r.transferSize, 0);
          return {
            ready: window.__perf.ready,
            fcp: fcp?.startTime,
            load: nav.loadEventEnd,
            transfer: js,
          };
        }),
      );
      await context.close();
    }
    out.load = {
      readyMedian: r1(
        q(
          runs.map((r) => r.ready),
          0.5,
        ),
      ),
      fcpMedian: r1(
        q(
          runs.map((r) => r.fcp),
          0.5,
        ),
      ),
      loadMedian: r1(
        q(
          runs.map((r) => r.load),
          0.5,
        ),
      ),
      runs: runs.map((r) => r1(r.ready)),
      jsWasmTransfer: runs[0].transfer,
    };
  }

  if (sections.includes("play") || sections.includes("memory")) {
    const { context, page, cdp, warnings } = await open(
      big ? { viewport: { width: 2560, height: 1440 }, deviceScaleFactor: 2 } : {},
    );
    out.bodies = await sixteen(page);
    out.idle = await sampleWindow(page, cdp, 3000);
    await page.locator("#play-button").click();
    await button(page, /^\W*pause$/i).waitFor();
    await page.waitForTimeout(2000);
    if (sections.includes("play")) {
      out.play = await sampleWindow(page, cdp, 10000);
      out.plateDrawWithGpu = await page.evaluate(async () => {
        window.__syncGpu = true;
        await new Promise((r) => setTimeout(r, 5000));
        window.__syncGpu = false;
        const g = window.__perf.gpu;
        const s = [...g].sort((a, b) => a - b);
        const at = (p) =>
          Math.round(s[Math.min(s.length - 1, Math.floor(p * s.length))] * 100) / 100;
        return { n: g.length, p50: at(0.5), p95: at(0.95) };
      });
      // Plate drawing buffer: the pixel-ratio budget (plate.ts PIXEL_BUDGET) shows here.
      out.plateCanvas = await page.evaluate(() => {
        const cv = document.querySelector(".viewport-frame canvas");
        const gl = cv.getContext("webgl2");
        return `${gl.drawingBufferWidth}x${gl.drawingBufferHeight} samples=${gl.getParameter(gl.SAMPLES)}`;
      });
    }
    if (sections.includes("memory")) {
      const start = await snapshotMem(page, cdp);
      const mid = [];
      const t0 = Date.now();
      while (Date.now() - t0 < memMs) {
        await page.waitForTimeout(Math.min(30000, memMs));
        mid.push((await snapshotMem(page, cdp)).heapMB);
      }
      const end = await snapshotMem(page, cdp);
      const running = await button(page, /^\W*pause$/i).count();
      out.memory = { ms: memMs, start, heapMBEvery30s: mid, end, stillRunning: running === 1 };
    }
    out.playWarnings = warnings.slice(0, 5);
    await context.close();
  }

  if (sections.includes("rel")) {
    out.rel = {};
    for (const [label, vp, dpr] of [
      ["1440x900@1", { width: 1440, height: 900 }, 1],
      ["2560x1440@2", { width: 2560, height: 1440 }, 2],
    ]) {
      const { context, page, cdp, warnings } = await open({ viewport: vp, deviceScaleFactor: dpr });
      await page.goto(`${url}#/relativity`);
      await page
        .getByText("Computing the deflection table…")
        .waitFor({ state: "detached" })
        .catch(() => {});
      await page.waitForTimeout(800);
      // GPU cost of the full-screen shader: re-issue the last draw call N times on each
      // WebGL canvas (program, VAO and uniforms are still bound) and sync with readPixels.
      const gpu = await page.evaluate(() => {
        const res = [];
        for (const cv of document.querySelectorAll("canvas")) {
          const gl = cv.getContext("webgl2");
          if (!gl?.getParameter(gl.CURRENT_PROGRAM)) continue;
          const px = new Uint8Array(4);
          const sync = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
          const run = (n) => {
            sync();
            const t = performance.now();
            for (let i = 0; i < n; i++) gl.drawElements(gl.TRIANGLES, 6, gl.UNSIGNED_SHORT, 0);
            sync();
            return performance.now() - t;
          };
          run(3);
          const n = 20;
          const ms = (run(n) - run(0)) / n;
          res.push({
            label: cv.closest("section")?.querySelector("h2")?.textContent?.split(":")[0],
            buffer: `${gl.drawingBufferWidth}x${gl.drawingBufferHeight}`,
            msPerDraw: Math.round(ms * 100) / 100,
          });
        }
        return res;
      });
      // Input-to-pixels: step the observer-distance slider with the keyboard.
      const slider = page.getByLabel("Observer distance (slider)");
      await slider.focus();
      const m0 = await metrics(cdp);
      const t0 = Date.now();
      for (let i = 0; i < 30; i++) await page.keyboard.press(i < 15 ? "ArrowRight" : "ArrowLeft");
      const wall = Date.now() - t0;
      const m1 = await metrics(cdp);
      out.rel[label] = {
        gpu,
        taskMsPerKey: r1(((m1.TaskDuration - m0.TaskDuration) * 1000) / 30),
        wallMsPerKey: r1(wall / 30),
        warnings: warnings.slice(0, 3),
      };
      await context.close();
    }
  }

  if (sections.includes("stars")) {
    const { context, page, cdp, warnings } = await open();
    const t0 = Date.now();
    await page.goto(`${url}#/stars`);
    const map = page.getByLabel(/^Star map centred on the Sun/);
    await map.waitFor();
    await page.waitForFunction(() => window.__perf.clears > 0);
    const firstDraw = await page.evaluate(() => window.__perf.firstClear);
    out.starsRes = await page.evaluate(() =>
      performance
        .getEntriesByType("resource")
        .map((r) => [r.name.split("/").pop(), Math.round(r.startTime), Math.round(r.responseEnd)]),
    );
    out.gpuName = await page.evaluate(() => {
      const gl = document.createElement("canvas").getContext("webgl2");
      const e = gl.getExtension("WEBGL_debug_renderer_info");
      return gl.getParameter(e.UNMASKED_RENDERER_WEBGL);
    });
    await map.focus();
    const m0 = await metrics(cdp);
    for (let i = 0; i < 40; i++) await page.keyboard.press("ArrowRight");
    const m1 = await metrics(cdp);
    // Drag rotate: 60 pointer moves.
    const box = await map.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    const m2 = await metrics(cdp);
    const c0 = await page.evaluate(() => window.__perf.clears);
    for (let i = 0; i < 60; i++)
      await page.mouse.move(box.x + box.width / 2 + i * 4, box.y + box.height / 2 + i);
    const m3 = await metrics(cdp);
    const c1 = await page.evaluate(() => window.__perf.clears);
    await page.mouse.up();
    out.stars = {
      firstDrawMs: r1(firstDraw),
      sinceGotoMs: Date.now() - t0,
      taskMsPerKey: r1(((m1.TaskDuration - m0.TaskDuration) * 1000) / 40),
      taskMsPerDragMove: r1(((m3.TaskDuration - m2.TaskDuration) * 1000) / 60),
      drawsDuringDrag: c1 - c0,
      mem: await snapshotMem(page, cdp),
      warnings: warnings.slice(0, 3),
    };
    await context.close();
  }

  if (sections.includes("churn")) {
    // Route churn: plate -> relativity -> stars, 8 rounds; count WebGL contexts and losses.
    const { context, page, cdp, warnings } = await open();
    await page.goto(url);
    await page.locator("#play-button:enabled").waitFor();
    const first = await snapshotMem(page, cdp);
    for (let i = 0; i < 8; i++) {
      for (const h of ["#/relativity", "#/stars", "#/"]) {
        await page.evaluate((h) => {
          location.hash = h;
        }, h);
        await page.waitForTimeout(700);
      }
    }
    await page.locator("#play-button:enabled").waitFor();
    const end = await snapshotMem(page, cdp);
    out.churn = {
      first,
      end,
      tooMany: warnings.filter((w) => /too many active webgl/i.test(w)).length,
      warnings: [...new Set(warnings)].slice(0, 5),
    };
    await context.close();
  }
} finally {
  await browser.close();
  await server.close();
}
console.log(JSON.stringify(out, null, 1));
