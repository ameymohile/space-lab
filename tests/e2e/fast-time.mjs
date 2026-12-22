// TASK-0047 fast time (worker-v1.7, wasm-v1.10). Called from smoke.mjs with its browser, URL and
// step(). Checks the 11-rate control (keyboard, names, 320 px reflow, 24 px targets, axe), the
// "Requested X, achieving Y (reason)" line and its single polite announcement, and the step-size
// line in diagnostics.
//
// Measurement mode (not part of the gate): `node tests/e2e/fast-time.mjs` serves dist/ and
// prints the achieved rate at every offered rate for preset 0, the JPL Horizons preset (with the
// Moon) and a builder outer-planet system. Those numbers are recorded in docs/SCIENCE.md.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import "./ts-hooks.mjs";

const axeSource = readFileSync(
  createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
  "utf8",
);

const RATES = [1, 5, 20, 60, 365.25, 3652.5, 36525, 365250, 3652500, 36525000, 365250000];
const LABELS = [
  "1 day/s",
  "5 days/s",
  "20 days/s",
  "60 days/s",
  "1 yr/s",
  "10 yr/s",
  "100 yr/s",
  "1 kyr/s",
  "10 kyr/s",
  "100 kyr/s",
  "1 Myr/s",
];
const AU = 149_597_870_700;

const INSTRUMENT = () => {
  window.__events = [];
  window.__announced = [];
  window.Worker = class extends Worker {
    constructor(...args) {
      super(...args);
      window.__worker = this;
      this.addEventListener("message", (e) => {
        if (e.data?.type === "snapshot") window.__last = e.data;
        else window.__events.push(e.data);
      });
    }
  };
  // Every text the single polite live region takes, in order.
  new MutationObserver(() => {
    const region = document.querySelector('.sr-only[aria-live="polite"]');
    const text = region?.textContent?.replace(/\u00a0/g, "").trim();
    if (text && window.__announced.at(-1) !== text) window.__announced.push(text);
  }).observe(document, { subtree: true, childList: true, characterData: true });
};

const assert = (ok, message) => {
  if (!ok) throw new Error(message);
};

/** Pure reducer checks: a shortfall is announced once when it starts, changes or ends. */
async function reducerChecks() {
  const { reducer, initialState, rateText } = await import("../../apps/web/src/ui/useSim.ts");
  assert(rateText(365.25) === "1 simulated year per second", rateText(365.25));
  assert(rateText(365_250_000) === "1 million simulated years per second", rateText(365_250_000));
  assert(rateText(60) === "60 simulated days per second", rateText(60));
  const moon = { name: "Moon", derived: { periodS: 27.3 * 86_400 } };
  const base = { elapsedS: 0, preset: 0, bodies: [moon], epochJdTdb: null, stepS: 2_592_000 };
  const snap = (achievedDaysPerS, limit) => ({ ...base, achievedDaysPerS, limit });
  const rate = 365_250_000;
  let s = { ...initialState, phase: "running", snapshot: base, rate };
  const feed = (snapshot) => {
    s = reducer(s, { type: "event", event: { type: "snapshot", snapshot, running: true, rate } });
    return s.announcement;
  };
  const a0 = feed(snap(null, null));
  const a1 = feed(snap(1e6, "budget"));
  assert(a1.seq === a0.seq + 1, "shortfall announced");
  assert(
    a1.text ===
      "Requested 1 million years per second, achieving 2.7 thousand years per second, limited by the shortest orbit (Moon, 27 d).",
    a1.text,
  );
  for (let i = 0; i < 30; i++) feed(snap(1e6 + i * 1000, "budget"));
  assert(s.announcement.seq === a1.seq, "not re-announced every snapshot");
  const a2 = feed(snap(1e6, "encounter"));
  assert(a2.seq === a1.seq + 1 && /close pass/.test(a2.text), a2.text);
  // Hysteresis: 92% is not yet recovered, 96% is.
  feed(snap(0.92 * rate, "encounter"));
  assert(s.announcement.seq === a2.seq && s.rateStatus.short, "92% still short");
  const a3 = feed(snap(0.96 * rate, null));
  assert(a3.text === "Now achieving the requested 1 million years per second.", a3.text);
  // A new rate clears the status silently (it is announced as "Rate set to ...").
  feed(snap(1e6, "budget"));
  s = reducer(s, { type: "rate", rate: 60 });
  assert(!s.rateStatus.short && /^Rate set to 60 simulated days/.test(s.announcement.text), "");
}

export async function runFastTimeTests({ browser, url, step }) {
  const open = async (viewport = { width: 1440, height: 900 }) => {
    const context = await browser.newContext({ viewport, reducedMotion: "reduce" });
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    await page.addInitScript(INSTRUMENT);
    await page.goto(url);
    await page.locator("#play-button:enabled").waitFor({ timeout: 15_000 });
    return { context, page };
  };

  await step("TASK-0047: rate status is announced once per change (reducer)", reducerChecks);

  await step(
    "TASK-0047: 11 rates in words, keyboard-first, 1 Myr/s reports what it achieves",
    async () => {
      const { context, page } = await open();
      try {
        const group = page.getByRole("group", { name: /^Rate, simulated time per real second/ });
        const radios = group.getByRole("radio");
        assert((await radios.count()) === 11, `${await radios.count()} rate radios`);
        for (const [i, label] of LABELS.entries()) {
          const name = await radios.nth(i).evaluate((el) => el.labels?.[0]?.textContent ?? "");
          assert(name.startsWith(label), `rate ${i}: "${name}" should start with "${label}"`);
        }
        assert(
          (await group
            .getByRole("radio", { name: /1 Myr\/s \(1 million years per second\)/ })
            .count()) === 1,
          "1 Myr/s carries its words for screen readers",
        );
        // Keyboard only: from the checked rate, arrows walk to the last one.
        const checked = group.getByRole("radio", { checked: true });
        const from = RATES.indexOf(Number(await checked.getAttribute("value")));
        await checked.focus();
        // Radio groups wrap, so walk exactly to the last rate.
        for (let i = from; i < 10; i++) await page.keyboard.press("ArrowRight");
        assert(await radios.nth(10).isChecked(), "ArrowRight reaches 1 Myr/s");
        await page.locator("#play-button").focus();
        await page.keyboard.press("Space");
        await page.getByRole("button", { name: /^\W*Pause$/ }).waitFor();
        const line = page.locator(".rate-achieved");
        await page.waitForFunction(
          () =>
            /^Requested 1 Myr\/s, achieving /.test(
              document.querySelector(".rate-achieved")?.textContent ?? "",
            ),
          undefined,
          { timeout: 6000 },
        );
        const text = await line.innerText();
        assert(
          /, (limited by the shortest orbit \(Mercury, 88 d\)|limited by computing speed|a close pass)/.test(
            text,
          ),
          `reason given: ${text}`,
        );
        await page.waitForTimeout(3000);
        const said = await page.evaluate(() =>
          window.__announced.filter((t) => t.startsWith("Requested")),
        );
        assert(
          said.length >= 1 && said.length <= 2,
          `announced ${said.length} times: ${said.join(" | ")}`,
        );
        const last = await page.evaluate(() => window.__last.snapshot);
        assert(last.stepS > 3600, `h climbed: ${last.stepS}`);
        console.log(`  preset 0 at 1 Myr/s: ${text} [h = ${last.stepS} s]`);
        await page.locator("summary", { hasText: "Advanced diagnostics" }).click();
        const diag = await page.locator(".diagnostics").innerText();
        assert(/Step size/.test(diag) && /energy drift grows/.test(diag), "diagnostics step line");
        await page.locator("#play-button").click();
        await page.getByRole("button", { name: /^\W*Play$/ }).waitFor();
        assert(!(await page.locator(".rate-short").count()), "no shortfall line while paused");
      } finally {
        await context.close();
      }
    },
  );

  await step(
    "TASK-0047: rate control reflows at 320 px with 24 px targets; axe clean",
    async () => {
      const { context, page } = await open({ width: 320, height: 800 });
      try {
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        assert(overflow <= 0, `horizontal overflow ${overflow}px`);
        const boxes = await page.locator(".rate-seg").evaluateAll((els) =>
          els.map((el) => {
            const r = el.getBoundingClientRect();
            return [Math.round(r.width), Math.round(r.height), Math.round(r.right)];
          }),
        );
        assert(boxes.length === 11, `${boxes.length} cells`);
        for (const [w, h, right] of boxes) {
          assert(w >= 24 && h >= 24, `target ${w}x${h}`);
          assert(right <= 320, `cell overflows to ${right}px`);
        }
        await page.evaluate(axeSource);
        const ids = await page.evaluate(async () =>
          (await window.axe.run(document)).violations.map((v) => `${v.id} (${v.nodes.length})`),
        );
        assert(ids.length === 0, `axe at 320 px: ${ids.join(", ")}`);
      } finally {
        await context.close();
      }
    },
  );
}

/** Posts a command straight to the worker (measurement only) and waits for its snapshot. */
async function send(page, cmd) {
  await page.evaluate((c) => {
    window.__last = null;
    window.__worker.postMessage(c);
  }, cmd);
  await page.waitForFunction(() => window.__last !== null);
}

async function measure(browser, url) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await page.addInitScript(INSTRUMENT);
  await page.goto(url);
  await page.locator("#play-button:enabled").waitFor({ timeout: 15_000 });
  const systems = {
    "preset 0 (Sun + 4 inner planets)": [{ type: "loadPreset", id: 9001, preset: 0 }],
    "JPL Horizons (11 bodies incl. Moon)": [{ type: "loadPreset", id: 9002, preset: 1 }],
    "builder outer (Sun + 4 giants)": [
      { type: "loadPreset", id: 9003, preset: 2 },
      { type: "addStar", id: 9004, kind: 4, positionM: [0, 0, 0], velocityMS: [0, 0, 0] },
      ...[
        [4, 5.2026],
        [5, 9.5549],
        [6, 19.2184],
        [7, 30.1104],
      ].map(([template, a], k) => ({
        type: "addBody",
        id: 9005 + k,
        template,
        host: 0,
        orbitM: a * AU,
        massKg: null,
      })),
    ],
  };
  const rows = [];
  for (const [name, setup] of Object.entries(systems)) {
    for (const rate of RATES) {
      await send(page, { type: "pause" });
      for (const cmd of setup) await send(page, cmd);
      await send(page, { type: "setRate", daysPerS: rate });
      await send(page, { type: "play" });
      await page.waitForTimeout(3000);
      const s = await page.evaluate(() => window.__last);
      const halted = await page.evaluate(
        () => window.__events.filter((e) => e.type === "halted").length,
      );
      rows.push({
        system: name,
        requested: rate,
        achieved: s.snapshot.achievedDaysPerS,
        stepS: s.snapshot.stepS,
        limit: s.snapshot.limit,
        drift: s.snapshot.energyDrift,
        running: s.running,
        halted,
      });
      const r = rows.at(-1);
      console.log(
        `${name} | ${rate} | ${r.achieved?.toPrecision(3)} | ${(r.achieved / rate).toPrecision(2)} | h ${r.stepS} | ${r.limit} | dE/E ${r.drift?.toExponential(2)} | ${r.running ? "running" : "stopped"}`,
      );
    }
  }
  await context.close();
  return rows;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { chromium } = await import("playwright-core");
  const { preview } = await import("vite");
  const root = fileURLToPath(new URL("../../", import.meta.url));
  const browser = await chromium.launch({
    executablePath:
      process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    headless: true,
  });
  const server = await preview({
    root,
    configFile: fileURLToPath(new URL("../../vite.config.ts", import.meta.url)),
    logLevel: "warn",
    preview: { port: 0, strictPort: false, open: false },
  });
  try {
    console.log(`Chrome ${browser.version()}`);
    console.log("system | requested d/s | achieved d/s | ratio | h | limit | dE/E | state");
    await measure(browser, server.resolvedUrls.local[0]);
  } finally {
    await browser.close();
    await server.close();
  }
}
