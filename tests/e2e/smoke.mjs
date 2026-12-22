// Browser smoke test against the production build (dist/) served by `vite preview`, in installed
// Google Chrome via playwright-core. Written against roles and labels, not CSS classes.
// Run: node tests/e2e/smoke.mjs [--require-browser]
//
// Prerequisites: dist/ and an installed Chrome. If one is missing the test prints
// "SKIPPED: ..." and exits 0, unless --require-browser (or SPACE_LAB_REQUIRE_BROWSER=1) is set,
// in which case a missing prerequisite FAILS. A Chrome that is installed but fails to launch is
// always a FAIL, never a skip. CHROME_PATH overrides the Chrome executable.
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { runAgeTests } from "./age.mjs";
import { runBuilderTests } from "./builder.mjs";
import { runCompareTests } from "./compare.mjs";
import { runDerivedTests } from "./derived.mjs";
import { runExperimentTests } from "./experiments.mjs";
import { runFastTimeTests } from "./fast-time.mjs";
import { runGalaxyTests } from "./galaxies.mjs";
import { runGraphsTests } from "./graphs.mjs";
import { runHciSceneTests } from "./hci-scene.mjs";
import { runHciUiTests } from "./hci-ui.mjs";
import { runKerrTests } from "./kerr.mjs";
import { runLayoutTests } from "./layout.mjs";
import { runLibraryTests } from "./library.mjs";
import { runNavTests } from "./nav.mjs";
import { runOverlayTests } from "./overlays.mjs";
import { runPlainLabelTests } from "./plain-labels.mjs";
import { runReflowTests } from "./reflow.mjs";
import { runRelativityTests } from "./relativity.mjs";
import { runReviewAppFixTests } from "./review-app-fixes.mjs";
import { runSecurityTests, watchCsp } from "./security.mjs";
import { runStarsTests } from "./stars.mjs";
import { runStarsV2Tests } from "./stars-v2.mjs";
import { runStateFixTests } from "./state-fixes-ui.mjs";
import { runStellarTests } from "./stellar.mjs";
import { runTidyTests } from "./tidy.mjs";
import { runTourTests } from "./tour.mjs";
import { runUiPerfTests } from "./ui-perf.mjs";
import { runUiStateTests } from "./ui-state.mjs";
import { runUndoTests } from "./undo.mjs";
import { runWormholeTests } from "./wormhole.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const distIndex = fileURLToPath(new URL("../../dist/index.html", import.meta.url));
const PLAY_MS = 1000;
const STILL_MS = 700;
const requireBrowser =
  process.argv.includes("--require-browser") || process.env.SPACE_LAB_REQUIRE_BROWSER === "1";

/** A prerequisite is absent: SKIP normally, FAIL when the browser run is required. */
const unavailable = (reason) => {
  if (requireBrowser) {
    console.log(`FAIL prerequisite (browser run required): ${reason}`);
    process.exit(1);
  }
  console.log(`SKIPPED: ${reason}`);
  process.exit(0);
};

/** Where Chrome's stable channel installs, per platform (the same places Playwright looks). */
function chromeExecutable() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  const local = process.env.LOCALAPPDATA ?? "";
  const candidates = {
    darwin: ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"],
    linux: ["/opt/google/chrome/chrome"],
    win32: [
      `${process.env.PROGRAMFILES ?? "C:\\Program Files"}\\Google\\Chrome\\Application\\chrome.exe`,
      `${process.env["PROGRAMFILES(X86)"] ?? "C:\\Program Files (x86)"}\\Google\\Chrome\\Application\\chrome.exe`,
      `${local}\\Google\\Chrome\\Application\\chrome.exe`,
    ],
  }[process.platform];
  return candidates?.find((path) => existsSync(path)) ?? null;
}

if (!existsSync(distIndex)) unavailable("dist/index.html not found. Run npm run build first.");
const chromePath = chromeExecutable();
if (chromePath === null || !existsSync(chromePath)) {
  unavailable(`Google Chrome is not installed (looked for ${chromePath ?? "the stable channel"}).`);
}

const { chromium } = await import("playwright-core");
const { preview } = await import("vite");
const axeSource = readFileSync(
  createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
  "utf8",
);

let browser;
try {
  browser = await chromium.launch({ executablePath: chromePath, headless: true });
} catch (err) {
  // Chrome is installed, so this is a regression, not a missing prerequisite.
  console.log(`FAIL launch Google Chrome at ${chromePath}: ${String(err).split("\n")[0]}`);
  console.log("e2e smoke: FAIL (launch)");
  process.exit(1);
}

// TASK-0090: every context created from here on records CSP violations (checked at the end).
const csp = watchCsp(browser);

const server = await preview({
  root,
  configFile: fileURLToPath(new URL("../../vite.config.ts", import.meta.url)),
  logLevel: "warn",
  preview: { port: 0, strictPort: false, open: false },
});
const url = server.resolvedUrls?.local[0];

const failures = [];
const consoleErrors = [];
const step = async (name, fn) => {
  try {
    await fn();
    console.log(`PASS ${name}`);
    return true;
  } catch (err) {
    failures.push(name);
    console.log(`FAIL ${name}: ${String(err?.message ?? err).split("\n")[0]}`);
    return false;
  }
};

try {
  if (!url) throw new Error("vite preview did not report a local URL");
  const page = await (await browser.newContext()).newPage();
  page.on("console", (msg) => {
    if (msg.type() === "error")
      consoleErrors.push(`${msg.text()} [${msg.location().url || "page"}]`);
  });
  page.on("pageerror", (err) => consoleErrors.push(`pageerror: ${err.message}`));

  /** Reads elapsed simulated days from the transport text ("12.3 simulated days"). */
  const elapsedDays = async () => {
    const text = await page.locator("body").innerText();
    const m =
      /(-?[\d,]+(?:\.\d+)?)\s*simulated\s+days?/i.exec(text) ??
      /elapsed[^\d-]*(-?[\d,]+(?:\.\d+)?)/i.exec(text);
    if (!m?.[1]) throw new Error("no elapsed simulated days text found");
    const value = Number(m[1].replaceAll(",", ""));
    if (!Number.isFinite(value)) throw new Error(`elapsed days not a number: ${m[1]}`);
    return value;
  };
  const playButton = page.getByRole("button", { name: /^\W*play$/i });
  const pauseButton = page.getByRole("button", { name: /^\W*pause$/i });

  // SECURITY-0087 L3: the MIT notices of the bundled packages travel with dist/ and are served.
  await step(
    "dist/third-party-licenses.md names react, react-dom, scheduler and three",
    async () => {
      const file = fileURLToPath(new URL("../../dist/third-party-licenses.md", import.meta.url));
      if (!existsSync(file)) throw new Error("dist/third-party-licenses.md is missing");
      const text = readFileSync(file, "utf8");
      for (const name of ["react", "react-dom", "scheduler", "three"]) {
        if (!new RegExp(`^## ${name} - \\S+ \\(MIT\\)$`, "m").test(text))
          throw new Error(`no MIT notice for ${name}`);
      }
      if (!/Permission is hereby granted/.test(text)) throw new Error("no MIT licence text");
      const served = await fetch(new URL("third-party-licenses.md", url));
      if (!served.ok || (await served.text()) !== text)
        throw new Error(`vite preview serves it as HTTP ${served.status}, or different content`);
    },
  );

  // TASK-0091: App (the solar system lab) is a lazy chunk, so an experience page that uses
  // neither does not download it or three, and #/ does not download the experience pages.
  await step("route splitting: #/stars-life loads neither App nor three; #/ no pages", async () => {
    /** JS files a cold load of `hash` fetches, in a fresh context, once `ready` is visible. */
    const coldJs = async (hash, ready) => {
      const context = await browser.newContext();
      try {
        const fetched = [];
        context.on("request", (r) => fetched.push(r.url().split("/").pop()));
        const p = await context.newPage();
        await p.goto(url + hash, { waitUntil: "load" });
        await ready(p).waitFor({ timeout: 15_000 });
        return fetched.filter((f) => f.endsWith(".js"));
      } finally {
        await context.close();
      }
    };
    const life = await coldJs("#/stars-life", (p) =>
      p.getByLabel("Initial mass (slider)", { exact: true }).first(),
    );
    const bad = life.filter((f) => /^(App|three)-/.test(f));
    if (bad.length) throw new Error(`#/stars-life fetched ${bad.join(", ")}`);
    const solar = await coldJs("#/", (p) => p.getByRole("button", { name: /^\W*play$/i }).first());
    if (!solar.some((f) => /^App-/.test(f))) throw new Error("#/ did not fetch the App chunk");
    const pages = solar.filter((f) => /Page-/.test(f));
    if (pages.length) throw new Error(`#/ fetched ${pages.join(", ")}`);
  });

  const loaded = await step("page loads", async () => {
    const response = await page.goto(url, { waitUntil: "load" });
    if (!response?.ok()) throw new Error(`HTTP ${response?.status()}`);
  });

  const ready =
    loaded &&
    (await step("reaches ready (Play enabled)", async () => {
      await playButton.waitFor({ state: "visible", timeout: 15_000 });
      await page.waitForFunction(
        () =>
          [...document.querySelectorAll("button")].some(
            (b) => /^\W*play$/i.test(b.textContent?.trim() ?? "") && !b.disabled,
          ),
        undefined,
        { timeout: 15_000 },
      );
    }));

  if (ready) {
    await step("select Mercury with the keyboard in the named body picker", async () => {
      const group = page
        .getByRole("radiogroup", { name: /bod/i })
        .or(page.getByRole("group", { name: /^bodies$/i }))
        .first();
      const radios = group.getByRole("radio");
      const count = await radios.count();
      if (count < 2) throw new Error(`body picker has ${count} radios`);
      const checked = group.getByRole("radio", { checked: true });
      await ((await checked.count()) > 0 ? checked.first() : radios.first()).focus();
      const mercury = group.getByRole("radio", { name: /mercury/i });
      for (let i = 0; i < count && !(await mercury.isChecked()); i++) {
        await page.keyboard.press("ArrowDown");
      }
      if (!(await mercury.isChecked())) throw new Error("Mercury never became checked");
      await page
        .getByRole("heading", { name: /^\s*mercury\b/i })
        .first()
        .waitFor({ state: "visible", timeout: 3000 });
    });

    await step("play for 1 s increases elapsed days, pause stops them", async () => {
      const before = await elapsedDays();
      await playButton.focus();
      await page.keyboard.press("Space");
      await pauseButton.waitFor({ state: "visible", timeout: 3000 });
      await page.waitForTimeout(PLAY_MS);
      const during = await elapsedDays();
      if (!(during > before)) throw new Error(`elapsed did not increase (${before} -> ${during})`);
      await pauseButton.focus();
      await page.keyboard.press("Space");
      await playButton.waitFor({ state: "visible", timeout: 3000 });
      await page.waitForTimeout(150);
      const stopped = await elapsedDays();
      await page.waitForTimeout(STILL_MS);
      const later = await elapsedDays();
      if (later !== stopped)
        throw new Error(`elapsed kept moving after pause (${stopped} -> ${later})`);
      console.log(`  elapsed days: ${before} -> ${during} (playing) -> ${later} (paused)`);
    });
  }

  if (loaded) {
    await step("axe-core: no serious or critical violations", async () => {
      await page.evaluate(axeSource);
      const result = await page.evaluate(async () => {
        const r = await window.axe.run(document);
        return r.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length }));
      });
      for (const v of result) console.log(`  axe ${v.impact}: ${v.id} (${v.nodes} nodes)`);
      const blocking = result.filter((v) => v.impact === "serious" || v.impact === "critical");
      if (blocking.length > 0) throw new Error(`${blocking.length} serious/critical violation(s)`);
      if (result.length === 0) console.log("  axe: 0 violations");
    });

    await step("no console errors", async () => {
      if (consoleErrors.length > 0) throw new Error(consoleErrors.join(" | "));
    });
  }
  // Timing, recovery, focus and input regressions from the M1a reviews (fresh pages).
  if (ready) await runUiStateTests({ browser, url, step });
  // Library save/load/share and Sound panels (TASK-0023).
  if (ready) await runLibraryTests({ browser, url, step });
  // TASK-0024: compare table and the remaining HCI-M1a items (fresh pages).
  if (ready) await runCompareTests({ browser, url, step });
  // TASK-0031: derived values, compare period, Learn builder topics, merge notice.
  if (ready) await runDerivedTests({ browser, url, step });
  // TASK-0030: builder flow from Empty space (fresh page).
  if (ready) await runBuilderTests({ browser, url, step });
  if (ready) await runOverlayTests({ browser, url, step });
  if (ready) await runTidyTests({ browser, url, step }); // TASK-0063 Center names the frame origin
  // TASK-0038: star age, Play refusal in the transport, scenario v2 save and restore.
  if (ready) await runAgeTests({ browser, url, step });
  // TASK-0045: HCI-M1b panel findings (preset buttons, focus, announcements, stability).
  if (ready) await runHciUiTests({ browser, url, step });
  // TASK-0040: viewport HCI-M1b findings (in-flow plate, scaled labels, camera controls).
  if (ready) await runHciSceneTests({ browser, url, step });
  if (loaded) await runRelativityTests({ browser, url, step, chromePath });
  if (loaded) await runKerrTests({ browser, url, step }); // TASK-0076 spinning black hole
  if (loaded) await runReflowTests({ browser, url, step }); // WCAG 1.4.10 at 320 px, all pages
  if (loaded) await runStellarTests({ browser, url, step });
  // TASK-0044: the four "What if?" experiments, keyboard-first, with save and replay.
  if (ready) await runExperimentTests({ browser, url, step });
  // TASK-0056: STATE-M1c state fixes (recipe preset, merges, placements, failed restore, import).
  if (ready) await runStateFixTests({ browser, url, step });
  await runStarsTests({ browser, url, step, axeSource }); // TASK-0046 nearby stars
  await runStarsV2Tests({ browser, url, step, axeSource }); // TASK-0084 25 pc catalogue view
  // TASK-0047: rates up to 1 Myr/s, achieved rate and its reason.
  if (ready) await runFastTimeTests({ browser, url, step });
  if (ready) await runNavTests({ browser, url, step, axeSource }); // TASK-0052 shared nav
  if (loaded) await runGalaxyTests({ browser, url, step, axeSource }); // TASK-0058 galaxies
  if (loaded) await runWormholeTests({ browser, url, step, axeSource }); // TASK-0059 wormholes
  if (ready) await runGraphsTests({ browser, url, step, axeSource }); // TASK-0060 graphs
  if (ready) await runTourTests({ browser, url, step, axeSource }); // TASK-0061 first-visit tour
  if (ready) await runUiPerfTests({ browser, url, step }); // TASK-0062 render cost, scroll, focus
  if (ready) await runReviewAppFixTests({ browser, url, step }); // CODEX-APP-M1c #1, #2, #4
  if (ready) await runUndoTests({ browser, url, step, axeSource }); // TASK-0074 undo and redo
  if (ready) await runLayoutTests({ browser, url, step }); // TASK-0102 merge notice and layout
  if (ready) await runPlainLabelTests({ browser, url, step, axeSource }); // TASK-0109 plain labels
  // TASK-0090: SECURITY-0087 fixes; last, so its CSP check covers the whole run.
  if (ready) await runSecurityTests({ browser, url, step, csp });
} finally {
  await browser.close();
  await server.close();
}

console.log(failures.length === 0 ? "e2e smoke: PASS" : `e2e smoke: FAIL (${failures.join("; ")})`);
process.exit(failures.length === 0 ? 0 : 1);
