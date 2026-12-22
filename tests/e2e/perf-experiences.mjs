// Performance probe for the experience pages (TASK-0088, docs/PERFORMANCE.md). Informational, not
// a gate: it prints JSON and exits 0. Like perf.mjs it drives production builds in installed
// Chrome (playwright-core, channel "chrome") through `vite preview`. Several builds can be
// compared in one process; their runs are interleaved (A B, B A, ...) so slow phases of a busy
// machine hit every build alike.
// Run: node tests/e2e/perf-experiences.mjs [sections] [--dists=dist,/path/to/other] [--runs=5]
//        [--routes=relativity,kerr,stars-life,stars,galaxies,wormhole] [--memory-ms=60000] [--rounds=5]
//   --routes may also name solar (#/, the solar system lab; Play), which is not in the default list
//        [--nav=hover|click] [--hover-ms=150]
//   sections: comma list of load,act,memory,churn,nav (default load,act)
//   load   first-load JS (gzip, from the files fetched), time to ready, long tasks while loading
//   act    5 s of the route's interaction (galaxies: Play; others: a slider or the star map driven
//          by keys at 20/s): main-thread ms per s, long tasks, rAF p95, draws, GPU frame time
//   memory heap / DOM / live GL objects after --memory-ms more of the same interaction
//   churn  --rounds (default 5) round trips route -> #/ -> route: heap, DOM, WebGL contexts and workers left alive
//   nav    first visit through the LabsNav link, from a cold #/ to the route (toMs) and from a cold
//          route to #/ (backMs): ms from the click until the target is ready (TASK-0099).
//          --nav=hover (default) hovers the link for --hover-ms first, as a pointer does;
//          --nav=click clicks it with no hover or focus first (element.click(), e.g. a script).
//          nav runs instead of the other sections; solar is not a nav route.
// Prerequisites: a build (npm run build) and Chrome; without them it prints SKIPPED and exits 0.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

const root = fileURLToPath(new URL("../../", import.meta.url));
const flag = (name, fallback) =>
  (process.argv.find((a) => a.startsWith(`--${name}=`)) ?? `=${fallback}`).split("=")[1];
const sections = (process.argv.slice(2).find((a) => !a.startsWith("--")) ?? "load,act").split(",");
const dists = flag("dists", "dist")
  .split(",")
  .map((d) => resolve(root, d));
const runs = Number(flag("runs", 5));
const memMs = Number(flag("memory-ms", 60_000));
const rounds = Number(flag("rounds", 5));
const ACT_MS = 5000;
const navMode = flag("nav", "hover");
const hoverMs = Number(flag("hover-ms", 150));

// Each scenario: the hash, whether it draws with WebGL, and its interaction.
const SCENARIOS = {
  solar: { hash: "#/", gl: true, play: true },
  relativity: { hash: "#/relativity", gl: true, slider: "Observer distance (slider)" },
  kerr: { hash: "#/relativity", gl: true, slider: "Spin a* (slider)" },
  "stars-life": { hash: "#/stars-life", gl: false, slider: "Initial mass (slider)" },
  stars: { hash: "#/stars", gl: true, map: /^Star map centred on the Sun/ },
  galaxies: { hash: "#/galaxies", gl: true, play: true },
  wormhole: {
    hash: "#/wormhole",
    gl: true,
    slider: "Observer distance from the throat (slider)",
  },
};
const routes = flag(
  "routes",
  Object.keys(SCENARIOS)
    .filter((k) => k !== "solar")
    .join(","),
).split(",");

for (const d of dists) {
  if (!existsSync(`${d}/index.html`)) {
    console.log(`SKIPPED: ${d}/index.html not found. Run npm run build first.`);
    process.exit(0);
  }
}
const { chromium } = await import("playwright-core");
const { preview } = await import("vite");
const q = (xs, p) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : Number.NaN;
};
const r1 = (x) => Math.round(x * 10) / 10;
const median = (xs) => {
  const s = [...xs].filter(Number.isFinite).sort((a, b) => a - b);
  if (!s.length) return Number.NaN;
  const m = s.length >> 1;
  return r1(s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2);
};

/** gzip -9 size of every file in a build's assets/, by file name. */
const gzipSizes = (dir) =>
  Object.fromEntries(
    readdirSync(`${dir}/assets`).map((f) => [
      f,
      gzipSync(readFileSync(`${dir}/assets/${f}`), { level: 9 }).length,
    ]),
  );

// In-page instrumentation: colour clears (= frames drawn), WebGL objects and contexts, workers,
// long tasks, optional GPU-synced frame time, and the time the route first became usable.
const INSTR = (gl) => {
  const c = { create: {}, del: {}, clears: 0, contexts: 0, lost: 0, long: [], gpu: [] };
  c.workers = { made: 0, ended: 0 };
  window.__perf = c;
  const P = WebGL2RenderingContext.prototype;
  for (const k of Object.getOwnPropertyNames(P)) {
    const m = /^(create|delete)(Buffer|Texture|Program|Shader|Framebuffer|VertexArray)$/.exec(k);
    if (!m) continue;
    const f = P[k];
    P[k] = function (...a) {
      const t = m[1] === "create" ? c.create : c.del;
      t[m[2]] = (t[m[2]] ?? 0) + 1;
      return f.apply(this, a);
    };
  }
  // GPU frame time (opt-in, window.__syncGpu): from a frame's colour clear to the end of the
  // task that drew it, where a 1-pixel readPixels waits for the GPU. It includes any script
  // that ran after the draw in the same task, so it is an upper bound.
  const clear = P.clear;
  const px = new Uint8Array(4);
  P.clear = function (bits) {
    if (bits & this.COLOR_BUFFER_BIT) {
      c.clears++;
      c.firstClear ??= performance.now();
      if (window.__syncGpu && !this.__pending) {
        this.__pending = true;
        const t0 = performance.now();
        queueMicrotask(() => {
          this.readPixels(0, 0, 1, 1, this.RGBA, this.UNSIGNED_BYTE, px);
          c.gpu.push(performance.now() - t0);
          this.__pending = false;
        });
      }
    }
    return clear.call(this, bits);
  };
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
  const W = window.Worker;
  window.Worker = class extends W {
    constructor(...a) {
      super(...a);
      c.workers.made++;
    }
    terminate() {
      c.workers.ended++;
      return super.terminate();
    }
  };
  new PerformanceObserver((l) => {
    for (const e of l.getEntries()) c.long.push({ t: e.startTime, d: e.duration });
  }).observe({ type: "longtask", buffered: true });
  // Ready: no loading message is shown, an input can be used, and a WebGL route has drawn.
  // One line: the solar lab's "Starting system" legend is not a loading message (TASK-0091).
  const busy = /(Loading|Starting|Computing|Calculating|Preparing)[^.…\n]*…/;
  const USABLE =
    "input[type=range]:not(:disabled), [role=application], button.btn-primary:not(:disabled)";
  const poll = () => {
    const body = document.body;
    const usable = document.querySelector(USABLE);
    // biome-ignore lint/performance/useDomNodeTextContent: only shown text counts as loading.
    if (body && usable && !busy.test(body.innerText) && (!gl || c.clears > 0)) {
      c.ready = performance.now();
      return;
    }
    requestAnimationFrame(poll);
  };
  requestAnimationFrame(poll);
  // Navigation (nav section): clicks a LabsNav link and records when the target lab is ready:
  // its title is set, no loading message is shown, one of its controls is visible and usable,
  // and a WebGL target has drawn since the click. The hidden solar lab's controls do not count.
  c.navigate = (href, title, targetGl) => {
    const link = [...document.querySelectorAll(`nav[aria-label="Labs"] a[href="${href}"]`)].find(
      (a) => a.checkVisibility(),
    );
    if (!link) throw new Error(`no visible LabsNav link to ${href}`);
    const t0 = performance.now();
    const clears0 = c.clears;
    c.navReady = undefined;
    const navPoll = () => {
      const visible = [...document.querySelectorAll(USABLE)].some((e) => e.checkVisibility());
      // biome-ignore lint/performance/useDomNodeTextContent: only shown text counts as loading.
      const idle = !busy.test(document.body.innerText);
      if (document.title === title && visible && idle && (!targetGl || c.clears > clears0)) {
        c.navReady = performance.now() - t0;
        return;
      }
      requestAnimationFrame(navPoll);
    };
    link.click();
    requestAnimationFrame(navPoll);
  };
};

const browser = await chromium.launch({ channel: "chrome", headless: true }).catch((err) => {
  console.log(`SKIPPED: Chrome did not launch (${String(err).split("\n")[0]})`);
  process.exit(0);
});
const servers = [];
for (const outDir of dists) {
  const server = await preview({
    root,
    configFile: `${root}vite.config.ts`,
    logLevel: "warn",
    build: { outDir },
    preview: { port: 0 },
  });
  servers.push({ dir: outDir, url: server.resolvedUrls.local[0], server, gz: gzipSizes(outDir) });
}

async function open(scen) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  const warnings = [];
  const fetched = new Set();
  page.on(
    "console",
    (m) => (m.type() === "error" || m.type() === "warning") && warnings.push(m.text()),
  );
  page.on("pageerror", (e) => warnings.push(`pageerror ${e.message}`));
  context.on("request", (r) => fetched.add(r.url().split("/").pop()));
  await page.addInitScript(INSTR, scen.gl);
  const cdp = await context.newCDPSession(page);
  await cdp.send("Performance.enable");
  return { context, page, cdp, warnings, fetched };
}
const metrics = async (cdp) =>
  Object.fromEntries(
    (await cdp.send("Performance.getMetrics")).metrics.map((m) => [m.name, m.value]),
  );

async function waitReady(page) {
  await page.waitForFunction(() => window.__perf.ready !== undefined, null, { timeout: 30000 });
}

/** Starts the route's interaction; returns a function that keeps it going for `ms`. */
async function startAct(page, scen) {
  if (scen.play) {
    const play = page.getByRole("button", { name: "Play", exact: true });
    await play.click();
    // The run lasts 25 s; when it ends, Restart and Play again.
    return async (ms) => {
      const t0 = Date.now();
      while (Date.now() - t0 < ms) {
        await page.waitForTimeout(Math.min(1000, ms));
        if (!(await page.getByRole("button", { name: "Pause", exact: true }).count())) {
          await page.getByRole("button", { name: "Restart", exact: true }).click();
          await play.click();
        }
      }
    };
  }
  const target = scen.slider
    ? page.getByLabel(scen.slider, { exact: true })
    : page.getByLabel(scen.map);
  await target.scrollIntoViewIfNeeded();
  await target.focus();
  let i = 0;
  return async (ms) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      await page.keyboard.press(i++ % 40 < 20 ? "ArrowRight" : "ArrowLeft");
      await page.waitForTimeout(50);
    }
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
    return { glLive: live, contexts: c.contexts, lost: c.lost, workers: c.workers };
  });
  return {
    heapMB: r1(m.JSHeapUsedSize / 2 ** 20),
    nodes: dom.nodes,
    listeners: dom.jsEventListeners,
    ...gl,
  };
}

async function measure(s, name) {
  const scen = SCENARIOS[name];
  const { context, page, cdp, warnings, fetched } = await open(scen);
  const res = {};
  try {
    await page.goto(s.url + scen.hash, { waitUntil: "load" });
    await waitReady(page);
    if (sections.includes("load")) {
      const kb = (f) => (s.gz[f] ?? 0) / 1024;
      const files = [...fetched];
      const js = files.filter((f) => f.endsWith(".js") && !f.startsWith("worker-"));
      const load = await page.evaluate(() => {
        const c = window.__perf;
        const fcp = performance.getEntriesByName("first-contentful-paint")[0];
        const long = c.long.filter((l) => l.t < c.ready);
        return {
          readyMs: c.ready,
          fcpMs: fcp?.startTime,
          longTasks: long.length,
          longMs: long.reduce((a, l) => a + l.d, 0),
        };
      });
      Object.assign(res, {
        jsGzKB: r1(js.reduce((a, f) => a + kb(f), 0)),
        workerGzKB: r1(files.filter((f) => f.startsWith("worker-")).reduce((a, f) => a + kb(f), 0)),
        cssGzKB: r1(files.filter((f) => f.endsWith(".css")).reduce((a, f) => a + kb(f), 0)),
        wasm: files.includes("lab.wasm"),
        jsFiles: js.sort(),
        readyMs: r1(load.readyMs),
        fcpMs: r1(load.fcpMs),
        loadLongTasks: load.longTasks,
        loadLongMs: r1(load.longMs),
      });
    }
    if (sections.includes("act") || sections.includes("memory")) {
      const keep = await startAct(page, scen);
      await keep(1000);
      if (sections.includes("act")) {
        const m0 = await metrics(cdp);
        const p0 = await page.evaluate(() => {
          const c = window.__perf;
          c.gaps = [];
          let last = performance.now();
          const tick = (t) => {
            c.gaps.push(t - last);
            last = t;
            if (c.gaps) c.raf = requestAnimationFrame(tick);
          };
          c.raf = requestAnimationFrame(tick);
          return { t: performance.now(), clears: c.clears, long: c.long.length };
        });
        await keep(ACT_MS);
        const p1 = await page.evaluate(() => {
          const c = window.__perf;
          cancelAnimationFrame(c.raf);
          const gaps = c.gaps;
          c.gaps = null;
          return { t: performance.now(), clears: c.clears, long: c.long.slice(0), gaps };
        });
        const m1 = await metrics(cdp);
        const secs = (p1.t - p0.t) / 1000;
        const per = (k) => ((m1[k] - m0[k]) * 1000) / secs;
        const long = p1.long.slice(p0.long);
        await page.evaluate(() => {
          window.__perf.gpu = [];
          window.__syncGpu = true;
        });
        await keep(2000);
        const gpu = await page.evaluate(() => {
          window.__syncGpu = false;
          return window.__perf.gpu;
        });
        Object.assign(res, {
          taskMsPerS: r1(per("TaskDuration")),
          scriptMsPerS: r1(per("ScriptDuration")),
          layoutMsPerS: r1(per("LayoutDuration")),
          styleMsPerS: r1(per("RecalcStyleDuration")),
          drawsPerS: r1((p1.clears - p0.clears) / secs),
          rafP95: r1(q(p1.gaps, 0.95)),
          over33: p1.gaps.filter((g) => g > 33.4).length,
          longTasks: long.length,
          longMax: r1(Math.max(0, ...long.map((l) => l.d))),
          gpuN: gpu.length,
          gpuP50: r1(q(gpu, 0.5)),
          gpuP95: r1(q(gpu, 0.95)),
        });
      }
      if (sections.includes("memory")) {
        const start = await snapshotMem(page, cdp);
        await keep(memMs);
        res.memory = { ms: memMs, start, end: await snapshotMem(page, cdp) };
      }
    }
    if (sections.includes("churn")) {
      const go = async (h) => {
        await page.evaluate((h) => {
          location.hash = h;
        }, h);
        await page.waitForTimeout(h === "#/" ? 600 : 1200);
      };
      // One round first, so the solar-system lab (kept mounted once seen) is counted in both.
      await go("#/");
      await go(scen.hash);
      const first = await snapshotMem(page, cdp);
      for (let i = 0; i < rounds; i++) {
        await go("#/");
        await go(scen.hash);
      }
      res.churn = { rounds, first, end: await snapshotMem(page, cdp) };
    }
  } catch (err) {
    res.error = String(err).split("\n")[0];
  }
  res.warnings = [...new Set(warnings)].slice(0, 3);
  await context.close();
  return res;
}

const solarTitle = (dir) =>
  /<title>([^<]*)<\/title>/.exec(readFileSync(`${dir}/index.html`, "utf8"))[1];

/** First visit through a LabsNav link: cold `from`, then the link to `to` (nav section). */
async function navOnce(s, from, to) {
  const { context, page, warnings } = await open(from);
  let ms;
  let error;
  try {
    await page.goto(s.url + from.hash, { waitUntil: "load" });
    await waitReady(page);
    const link = page.locator(`nav[aria-label="Labs"] a[href="${to.hash}"]:visible`);
    if (navMode === "hover") {
      await link.hover();
      await page.waitForTimeout(hoverMs);
    }
    await page.evaluate(
      ([h, t, gl]) => window.__perf.navigate(h, t, gl),
      [to.hash, to.title, to.gl],
    );
    await page.waitForFunction(() => window.__perf.navReady !== undefined, null, {
      timeout: 30000,
    });
    ms = r1(await page.evaluate(() => window.__perf.navReady));
  } catch (err) {
    error = String(err).split("\n")[0];
  }
  await context.close();
  return { ms, error, warnings: [...new Set(warnings)].slice(0, 3) };
}

async function measureNav(s, name) {
  const scen = SCENARIOS[name];
  const title = s.titles[name];
  const solar = { ...SCENARIOS.solar, title: solarTitle(s.dir) };
  const to = await navOnce(s, solar, { ...scen, title });
  const back = await navOnce(s, scen, solar);
  return {
    toMs: to.ms,
    backMs: back.ms,
    mode: navMode,
    ...(to.error || back.error ? { error: to.error ?? back.error } : {}),
    warnings: [...new Set([...to.warnings, ...back.warnings])].slice(0, 3),
  };
}

/** Each route's document.title, read once per build from a cold load. */
async function titles(s) {
  const out = {};
  for (const name of routes) {
    const { context, page } = await open(SCENARIOS[name]);
    await page.goto(s.url + SCENARIOS[name].hash, { waitUntil: "load" });
    await waitReady(page);
    out[name] = await page.evaluate(() => document.title);
    await context.close();
  }
  return out;
}
if (sections.includes("nav")) for (const s of servers) s.titles = await titles(s);

const out = { chrome: browser.version(), dists, sections, runs: {} };
try {
  for (let i = 0; i < runs; i++) {
    const order = i % 2 ? [...servers].reverse() : servers;
    for (const name of routes) {
      for (const s of order) {
        const r = sections.includes("nav") ? await measureNav(s, name) : await measure(s, name);
        out.runs[s.dir] ??= {};
        out.runs[s.dir][name] ??= [];
        out.runs[s.dir][name].push(r);
        process.stderr.write(`run ${i + 1} ${name} ${s.dir}: ${JSON.stringify(r)}\n`);
      }
    }
  }
} finally {
  await browser.close();
  for (const s of servers) await s.server.close();
}
// Medians per build and route.
const KEYS = [
  "toMs",
  "backMs",
  "jsGzKB",
  "workerGzKB",
  "readyMs",
  "fcpMs",
  "loadLongTasks",
  "loadLongMs",
  "taskMsPerS",
  "scriptMsPerS",
  "drawsPerS",
  "rafP95",
  "longTasks",
  "gpuP50",
  "gpuP95",
];
out.medians = Object.fromEntries(
  Object.entries(out.runs).map(([dir, byRoute]) => [
    dir,
    Object.fromEntries(
      Object.entries(byRoute).map(([name, rs]) => [
        name,
        Object.fromEntries(
          KEYS.filter((k) => rs.some((r) => k in r)).map((k) => [k, median(rs.map((r) => r[k]))]),
        ),
      ]),
    ),
  ]),
);
console.log(JSON.stringify(out, null, 1));
