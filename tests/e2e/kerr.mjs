// TASK-0076: "Spinning black hole (Kerr)" section of #/relativity, in Chrome against the real
// lab.wasm worker. Called from smoke.mjs. Every expected number is computed here by calling the
// wasm-v1.14 kerr_* exports of apps/web/public/lab.wasm directly in Node (the same file the build
// serves), plus the closed Schwarzschild values at a* = 0 (ISCO 6, light ring 3, shadow √27).
// TASK-0082 adds the HCI-0080 fixes (M1–M5, L4–L7) and the ray-traced image. The image steps use
// lab.wasm's own kerr_ray (wasm-v1.15, TASK-0081) when it has one, and otherwise a TEST-ONLY mock
// injected into the built relativity worker by request interception (see patchWorker below).
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { withKerrRayMock } from "./kerr-ray-mock.mjs";
import { readNumber } from "./relativity.mjs";

const axeSource = readFileSync(
  createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
  "utf8",
);
const wasmPath = fileURLToPath(new URL("../../apps/web/public/lab.wasm", import.meta.url));

const C = 299_792_458;
const GM_SUN = 1.327_124_400_412_794_2e20;
const EQ = Math.PI / 2;
// The SVG geometry in Kerr.tsx: 400 px square, 44 px padding, ±8 GM/c².
const SIZE = 400;
const PAD = 44;
const SPAN = 8;
const PX = (SIZE - 2 * PAD) / (2 * SPAN);
const toAlpha = (x) => (x - PAD) / PX - SPAN;
const toBeta = (y) => (SIZE - PAD - y) / PX - SPAN;

/**
 * Prepends a patch to the built relativity worker (the worker asset that mentions kerr_ray) that
 * edits its lab.wasm exports: "strip" removes kerr_ray (a wasm-v1.14 engine); "mock" adds the
 * TEST-ONLY kerr_ray MOCK (MOCK: replace with wasm), used only when lab.wasm has no kerr_ray.
 */
async function patchWorker(context, mode) {
  const edit =
    mode === "mock"
      ? `(${withKerrRayMock.toString()})`
      : "((ex) => Object.fromEntries(Object.entries(ex).filter(([n]) => n !== 'kerr_ray')))";
  const patch =
    `const __editExports = ${edit};\n` +
    "const __instantiate = WebAssembly.instantiate;\n" +
    "WebAssembly.instantiate = async (...args) => {\n" +
    "  const r = await __instantiate(...args);\n" +
    "  return { module: r.module, instance: { exports: __editExports(r.instance.exports) } };\n" +
    "};\n";
  await context.route(/\/assets\/worker-[^/]+\.js$/, async (route) => {
    const response = await route.fetch();
    const body = await response.text();
    if (!body.includes("kerr_ray")) return route.fulfill({ response, body });
    return route.fulfill({ response, body: patch + body });
  });
}

export async function runKerrTests({ browser, url, step, shotPath, imageShotPath }) {
  const k = (await WebAssembly.instantiate(readFileSync(wasmPath), {})).instance.exports;
  /** lab.wasm has the real wasm-v1.15 kerr_ray (TASK-0081); otherwise the image steps use the MOCK. */
  const realRay = typeof k.kerr_ray === "function";
  console.log(`  Kerr image steps use ${realRay ? "lab.wasm's kerr_ray" : "the kerr_ray MOCK"}`);
  const assert = (ok, message) => {
    if (!ok) throw new Error(message);
  };
  const near = (actual, expected, tol, what) =>
    assert(
      Math.abs(actual - expected) <= tol * Math.max(1, Math.abs(expected)),
      `${what}: ${actual} vs ${expected} (tol ${tol})`,
    );
  /** Expected values straight from the exports, in GM/c² where lengths. */
  const expected = (msun, spin, incDeg, dragX) => {
    const gm = GM_SUN * msun;
    const m = gm / (C * C);
    const n = 256;
    const alpha = [];
    const beta = [];
    for (let j = 0; j < n; j++) {
      alpha.push(k.kerr_shadow(gm, spin, (incDeg * Math.PI) / 180, n, j, 0) / m);
      beta.push(k.kerr_shadow(gm, spin, (incDeg * Math.PI) / 180, n, j, 1) / m);
    }
    const omega = k.kerr_frame_dragging(gm, spin, dragX * m, EQ);
    return {
      m,
      outer: k.kerr_outer_horizon(gm, spin) / m,
      inner: k.kerr_inner_horizon(gm, spin) / m,
      ergo: k.kerr_ergosphere(gm, spin, EQ) / m,
      photonPro: k.kerr_photon_orbit(gm, spin, 1) / m,
      photonRetro: k.kerr_photon_orbit(gm, spin, -1) / m,
      iscoPro: k.kerr_isco(gm, spin, 1) / m,
      iscoRetro: k.kerr_isco(gm, spin, -1) / m,
      effPro: k.kerr_efficiency(spin, 1),
      effRetro: k.kerr_efficiency(spin, -1),
      omega,
      alpha,
      beta,
      width: Math.max(...alpha) - Math.min(...alpha),
      height: Math.max(...beta) - Math.min(...beta),
      offset: (Math.max(...alpha) + Math.min(...alpha)) / 2,
    };
  };

  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    reducedMotion: "reduce",
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  page.on("console", (msg) => msg.type() === "error" && errors.push(msg.text()));
  const kerrSection = () => page.getByRole("region", { name: /^spinning black hole/i });
  const shadowSvg = () => kerrSection().locator(".rel-kerr-shadow > svg");
  /** The shadow's text alternative: the visible paragraph the SVG points at (HCI-0080 L4). */
  const shadowWords = async () => {
    const id = await shadowSvg().getAttribute("aria-describedby");
    return (await page.locator(`[id="${id}"]`).innerText()).trim();
  };

  /** Text of the <dd> after the <dt> whose label contains `label`, once it has a value. */
  const value = async (label) => {
    const dd = kerrSection()
      .locator("dt", { hasText: label })
      .first()
      .locator("xpath=following-sibling::dd[1]");
    const t = (await dd.innerText()).trim();
    return t;
  };
  /** Polls until `check` passes (it throws until then), up to 5 s. */
  const until = async (check) => {
    let last;
    for (let i = 0; i < 50; i++) {
      try {
        return await check();
      } catch (err) {
        last = err;
        await page.waitForTimeout(100);
      }
    }
    throw last;
  };
  const setExact = async (name, text) => {
    const box = kerrSection().getByRole("textbox", { name });
    await box.fill(text);
    await box.blur();
  };
  /** Shadow vertices in GM/c², read back from the SVG polygon. */
  const outline = async () => {
    const pts = await shadowSvg().locator("polygon").getAttribute("points");
    return (pts ?? "").split(" ").map((p) => {
      const [x, y] = p.split(",").map(Number);
      return [toAlpha(x), toBeta(y)];
    });
  };
  const km = (text) => readNumber(text.split("(")[1] ?? "");
  /** All readouts against the exports at the given inputs. */
  const checkReadouts = async (msun, spin, incDeg, dragX) => {
    const e = expected(msun, spin, incDeg, dragX);
    const rel = 6e-5; // 5 significant figures
    await until(async () =>
      near(readNumber(await value("Outer (event) horizon")), e.outer, rel, "r+"),
    );
    near(km(await value("Outer (event) horizon")), (e.outer * e.m) / 1e3, 6e-4, "r+ km");
    if (e.inner === 0) assert(/none/.test(await value("Inner horizon")), "inner at a* = 0");
    else near(readNumber(await value("Inner horizon")), e.inner, rel, "r-");
    near(readNumber(await value("Ergosphere edge")), e.ergo, rel, "ergosphere");
    near(readNumber(await value("Photon orbit, prograde")), e.photonPro, rel, "photon pro");
    near(readNumber(await value("Photon orbit, retrograde")), e.photonRetro, rel, "photon retro");
    near(readNumber(await value("ISCO, prograde")), e.iscoPro, rel, "ISCO pro");
    near(km(await value("ISCO, prograde")), (e.iscoPro * e.m) / 1e3, 6e-4, "ISCO pro km");
    near(readNumber(await value("ISCO, retrograde")), e.iscoRetro, rel, "ISCO retro");
    near(readNumber(await value("efficiency, prograde")) / 100, e.effPro, 6e-4, "eff pro");
    near(readNumber(await value("efficiency, retrograde")) / 100, e.effRetro, 6e-4, "eff retro");
    const w = await value("Frame-dragging angular velocity");
    if (e.omega === 0) assert(/^0 rad\/s/.test(w), `ω at a* = 0: ${w}`);
    else near(readNumber(w) / e.omega, 1, 6e-4, `ω (${w})`);
    near(readNumber(await value("Shadow width")), e.width, 6e-4, "shadow width");
    near(readNumber(await value("Shadow height")), e.height, 6e-4, "shadow height");
    near(readNumber(await value("Centre shifted")), e.offset, 6e-3, "shadow offset");
    const pts = await outline();
    assert(pts.length === 256, `${pts.length} shadow vertices`);
    pts.forEach(([a, b], j) => {
      // toFixed(2) px is 0.005 / PX ≈ 0.0004 GM/c²
      near(a, e.alpha[j], 1e-3, `vertex ${j} α`);
      near(b, e.beta[j], 1e-3, `vertex ${j} β`);
    });
    return e;
  };

  try {
    const loaded = await step(
      "TASK-0076: #/relativity/kerr shows the spinning black hole",
      async () => {
        const response = await page.goto(`${url}#/relativity/kerr`, { waitUntil: "load" });
        assert(response?.ok(), `HTTP ${response?.status()}`);
        await kerrSection().waitFor();
        await page.waitForFunction(() => document.activeElement?.id === "rel-kerr");
        const text = await kerrSection().innerText();
        for (const tag of [
          "Established theory [1]",
          "[1] Kerr 1963; Bardeen, Press & Teukolsky 1972.",
          "Established theory [2], 256 sampled points",
          "[2] Bardeen 1973",
          "no accretion disk",
          "Thorne limit",
        ]) {
          assert(text.includes(tag), `missing "${tag}"`);
        }
      },
    );
    if (!loaded) return;

    await step(
      "TASK-0076: defaults (10 M☉, a* 0.9, i 90°, r 6) match the kerr_* exports",
      async () => {
        const e = await checkReadouts(10, 0.9, 90, 6);
        near(
          readNumber(await value("One frame-dragging turn")),
          (2 * Math.PI) / e.omega,
          6e-4,
          "period (s)",
        );
        assert((await value("One frame-dragging turn")).endsWith(" s"), "period unit");
      },
    );

    await step(
      "TASK-0076: a* = 0 gives the √27 circle, ISCO 6, photon orbit 3, horizon 2",
      async () => {
        await setExact(/spin a\*, exact/i, "0");
        await until(async () => near(readNumber(await value("ISCO, prograde")), 6, 1e-6, "ISCO"));
        await checkReadouts(10, 0, 90, 6);
        near(readNumber(await value("ISCO, retrograde")), 6, 1e-6, "ISCO retro");
        near(readNumber(await value("Photon orbit, prograde")), 3, 1e-6, "photon");
        near(readNumber(await value("Outer (event) horizon")), 2, 1e-6, "horizon");
        for (const [a, b] of await outline()) near(Math.hypot(a, b), Math.sqrt(27), 2e-3, "radius");
        assert(/centred on the black hole and looks round/.test(await shadowWords()), "desc a*=0");
        assert(
          /never \(no spin\)/.test(await value("One frame-dragging turn")),
          "period at a* = 0",
        );
      },
    );

    await step("TASK-0076: a* = 0.998, i = 90° is flattened and shifted right", async () => {
      await setExact(/spin a\*, exact/i, "0.998");
      await until(async () =>
        near(readNumber(await value("Outer (event) horizon")), 1.0632, 1e-4, "r+"),
      );
      const e = await checkReadouts(10, 0.998, 90, 6);
      assert(
        e.offset > 2 && e.width < e.height - 1,
        `independent shape check ${e.offset} ${e.width}`,
      );
      const desc = await shadowWords();
      assert(/shifted 2\.4\d GM\/c² to the right/.test(desc), `desc: ${desc}`);
      assert(/visibly flattened/.test(desc) && /Its centre/.test(desc), `desc: ${desc}`);
      assert(
        /^The shadow is [\d.]+ GM\/c² wide .*narrower/.test(desc),
        `comparison first: ${desc}`,
      );
      assert(/10\.39 GM\/c² across/.test(desc), `diameter: ${desc}`);
      assert((await shadowSvg().locator("desc").count()) === 0, "no <desc>: read once");
      if (shotPath) await kerrSection().screenshot({ path: shotPath });
    });

    await step(
      "TASK-0076: keyboard only: spin and inclination sliders update the shadow",
      async () => {
        const spin = kerrSection().getByRole("slider", { name: /spin a\*/i });
        await spin.focus();
        await page.keyboard.press("Home");
        await until(async () =>
          near(readNumber(await value("ISCO, prograde")), 6, 1e-6, "Home → a* 0"),
        );
        await page.keyboard.press("End");
        await until(async () =>
          assert(
            (await spin.getAttribute("aria-valuetext")) === "a* 0.998 of the 0.998 maximum",
            "End",
          ),
        );
        await until(async () =>
          near(readNumber(await value("Outer (event) horizon")), 1.0632, 1e-4, "End r+"),
        );
        await page.keyboard.press("ArrowLeft");
        const a = readNumber((await spin.getAttribute("aria-valuetext")) ?? "");
        assert(a < 0.998 && a > 0.99, `ArrowLeft moved a* to ${a}`);
        await page.keyboard.press("End");
        // Tab moves from the spin slider to its exact field, then to the inclination slider.
        await page.keyboard.press("Tab");
        await page.keyboard.press("Tab");
        const inc = kerrSection().getByRole("slider", { name: /inclination/i });
        assert(
          await inc.evaluate((el) => el === document.activeElement),
          "Tab reaches inclination",
        );
        await page.keyboard.press("Home");
        await until(async () =>
          near(readNumber(await value("Centre shifted")), 0, 1e-3, "i 0 offset"),
        );
        await checkReadouts(10, 0.998, 0, 6);
        assert(/centred on the black hole/.test(await shadowWords()), "pole-on");
        await page.keyboard.press("End");
        await until(async () =>
          near(readNumber(await value("Centre shifted")), 2.44, 0.01, "i 90"),
        );
      },
    );

    await step(
      "TASK-0076: frame dragging inside the horizon is explained, not computed",
      async () => {
        await setExact(/spin a\*, exact/i, "0");
        await setExact(/frame-dragging radius, exact/i, "1.5");
        await until(async () =>
          assert(
            /inside the outer horizon/.test(await value("Frame-dragging angular velocity")),
            "inside",
          ),
        );
        await setExact(/spin a\*, exact/i, "0.5");
        await setExact(/frame-dragging radius, exact/i, "20");
        await setExact(/black hole mass, exact/i, "4300000");
        await until(async () => checkReadouts(4.3e6, 0.5, 90, 20));
      },
    );

    await step(
      "HCI-0080 M1/M3/L6: terms glossed before the readouts, r_s bridge, one citation each",
      async () => {
        const text = await kerrSection().innerText();
        for (const t of [
          "How to read this",
          "light aimed inside it falls in",
          "Prograde means going round the same way as the hole spins",
          "innermost stable circular orbit",
          "light circles the hole here",
          "inside it nothing can stay still",
          "Spin drags space round with it",
          "r_s = 2 GM/c²",
          "the 3 r_s shown under Lensing",
        ]) {
          assert(text.includes(t), `missing "${t}"`);
        }
        const firstFact = text.indexOf("Outer (event) horizon");
        assert(text.indexOf("Prograde means") < firstFact, "prograde defined after the readouts");
        assert(text.indexOf("The shadow is the dark patch") < firstFact, "shadow defined late");
        const tags = await kerrSection().locator(".tag").allInnerTexts();
        assert(
          !tags.some((t) => t.includes("Kerr 1963")),
          "a value tag still carries the citation",
        );
        assert(text.split("Kerr 1963; Bardeen, Press").length === 2, "citation not given once");
      },
    );

    await step(
      "HCI-0080 M2/L4: spin arrow and edge labels; flattening only when width/height < 0.98",
      async () => {
        await setExact(/spin a\*, exact/i, "0.998");
        await setExact(/inclination i, exact/i, "90");
        await until(async () =>
          near(readNumber(await value("Centre shifted")), 2.44, 0.01, "i 90"),
        );
        const labels = shadowSvg().locator(".rel-kerr-edge-labels text");
        await until(async () => assert((await labels.count()) === 2, "two edge labels"));
        const [pro, retro] = await labels.evaluateAll((ts) =>
          ts.map((t) => ({ text: t.textContent, x: Number(t.getAttribute("x")) })),
        );
        assert(pro.text === "prograde (flattened)" && retro.text === "retrograde side", pro.text);
        assert(pro.x < retro.x, "prograde label is on the left");
        assert((await shadowSvg().locator(".rel-kerr-spin path").count()) === 2, "spin arrow");
        assert(
          (await kerrSection().innerText()).includes("the left side comes towards you"),
          "spin legend",
        );
        await setExact(/spin a\*, exact/i, "0.1");
        await setExact(/inclination i, exact/i, "30");
        await until(async () =>
          assert((await labels.first().textContent()) === "prograde side", "unflattened label"),
        );
        const desc = await shadowWords();
        assert(!/flattened/.test(desc), `a* 0.1, i 30 says flattened: ${desc}`);
        assert(/prograde side/.test(desc), desc);
        await setExact(/spin a\*, exact/i, "0");
        await until(async () => assert((await labels.count()) === 0, "no edge labels at a* = 0"));
        assert((await shadowSvg().locator(".rel-kerr-spin").count()) === 0, "no arrow at a* = 0");
      },
    );

    await step("HCI-0080 L5: grid contrast and axis text that follows the text size", async () => {
      const grid = await shadowSvg()
        .locator(".rel-grid")
        .first()
        .evaluate((el) => getComputedStyle(el).stroke);
      assert(grid === "rgb(86, 103, 127)", `grid stroke ${grid}`);
      const rendered = () =>
        shadowSvg().evaluate((svg) => {
          const t = svg.querySelector(".rel-axis text");
          const user = Number.parseFloat(getComputedStyle(t).fontSize);
          const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
          return { px: (user * svg.getBoundingClientRect().width) / 400, rem };
        });
      const a = await rendered();
      near(a.px, 0.8125 * a.rem, 0.05, "axis text px at 100%");
      await page.evaluate(() => {
        document.documentElement.style.fontSize = "200%";
      });
      await until(async () => {
        const b = await rendered();
        assert(b.rem === 2 * a.rem, "root font doubled");
        near(b.px, Math.min(0.8125 * b.rem, 0.8125 * a.rem * 2), 0.06, "axis text px at 200%");
      });
      await page.evaluate(() => {
        document.documentElement.style.fontSize = "";
      });
    });

    await step(
      "HCI-0080 L7: slider value text with meaning; a quiet summary after changes",
      async () => {
        await setExact(/black hole mass, exact/i, "10");
        await setExact(/spin a\*, exact/i, "0");
        await setExact(/inclination i, exact/i, "30");
        const vt = async (name) =>
          kerrSection().getByRole("slider", { name }).getAttribute("aria-valuetext");
        assert((await vt(/spin a\*/i)) === "a* 0, not spinning", await vt(/spin a\*/i));
        assert((await vt(/inclination/i)) === "30° from the spin axis", await vt(/inclination/i));
        assert((await vt(/black hole mass/i)) === "10 solar masses", await vt(/black hole mass/i));
        assert(/GM\/c² from the centre, on the equator$/.test(await vt(/frame-dragging/i)), "drag");
        await setExact(/spin a\*, exact/i, "0.9");
        const status = kerrSection().locator('p.sr-only[role="status"]');
        await until(async () => {
          const t = await status.textContent();
          assert(
            /^a\* 0\.9, 30°: shadow [\d.]+ wide, [\d.]+ tall, shifted [\d.]+ right; prograde ISCO 2\.32 GM\/c²\.$/.test(
              t,
            ),
            t,
          );
        });
      },
    );

    await step(
      "HCI-0080 M5: an out-of-range entry stays after leaving the field, announced; Escape restores",
      async () => {
        await setExact(/spin a\*, exact/i, "0.9");
        const box = kerrSection().getByRole("textbox", { name: /spin a\*, exact/i });
        await box.fill("1");
        await box.blur();
        assert((await box.inputValue()) === "1", `draft dropped: ${await box.inputValue()}`);
        assert((await box.getAttribute("aria-invalid")) === "true", "not flagged after blur");
        const errId = (await box.getAttribute("aria-describedby")).split(" ")[0];
        const err = page.locator(`[id="${errId}"]`);
        assert((await err.getAttribute("aria-live")) === "polite", "error not a live region");
        const msg = await err.innerText();
        assert(/^Not applied, still 0\.9\. Use a value from 0 to 0\.998\./.test(msg), msg);
        assert(/Thorne limit; at a\* = 1 the two horizons would merge/.test(msg), msg);
        near(readNumber(await value("ISCO, prograde")), 2.3209, 1e-3, "value kept at 0.9");
        await box.focus();
        await page.keyboard.press("Escape");
        assert((await box.inputValue()) === "0.9", "Escape did not restore");
        assert((await box.getAttribute("aria-invalid")) === "false", "Escape left the error");
      },
    );

    await step("TASK-0076: axe-core clean on the Kerr section (learn panel open)", async () => {
      await kerrSection()
        .locator("details")
        .evaluateAll((ds) => {
          for (const d of ds) d.open = true;
        });
      await page.evaluate(axeSource);
      const result = await page.evaluate(async () => {
        const r = await window.axe.run(
          document.querySelector('section[aria-labelledby="rel-kerr"]'),
        );
        return r.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length }));
      });
      for (const v of result) console.log(`  axe ${v.impact}: ${v.id} (${v.nodes} nodes)`);
      assert(result.length === 0, `${result.length} axe violation(s)`);
    });

    await step("TASK-0076: no console errors in the Kerr section", async () => {
      assert(errors.length === 0, errors.join(" | "));
    });
  } finally {
    await context.close();
  }

  await step(
    "TASK-0076: 320 px: the Kerr section fits without horizontal overflow and axe stays clean",
    async () => {
      const narrow = await browser.newContext({
        viewport: { width: 320, height: 800 },
        reducedMotion: "reduce",
      });
      try {
        const p = await narrow.newPage();
        await p.goto(`${url}#/relativity/kerr`, { waitUntil: "load" });
        const section = p.getByRole("region", { name: /^spinning black hole/i });
        await section.waitFor();
        await section.locator(".rel-kerr-shadow > svg polygon").waitFor();
        // Every element of this section fits in 320 px. (The page as a whole is wider: the
        // existing lensing and near-light canvases keep min-height 240 px at 4:3, i.e. 320 px plus
        // borders, which predates TASK-0076.)
        const { overflow, sectionRight } = await p.evaluate(() => {
          const s = document.querySelector('section[aria-labelledby="rel-kerr"]');
          const wide = [...(s?.querySelectorAll("*") ?? [])].filter(
            (el) => el.getBoundingClientRect().right > 320.5,
          );
          return {
            overflow: wide.map((el) => el.tagName).slice(0, 5),
            sectionRight: s?.getBoundingClientRect().right ?? 999,
          };
        });
        assert(sectionRight <= 320, `section right edge ${sectionRight}`);
        assert(overflow.length === 0, `elements past 320 px: ${overflow.join(", ")}`);
        await p.evaluate(axeSource);
        const n = await p.evaluate(
          async () =>
            (await window.axe.run(document.querySelector('section[aria-labelledby="rel-kerr"]')))
              .violations.length,
        );
        assert(n === 0, `${n} axe violation(s) at 320 px`);
      } finally {
        await narrow.close();
      }
    },
  );

  await step(
    "HCI-0080 M4: at 320 px no focused Kerr control is covered by the section links (Shift+Tab)",
    async () => {
      const narrow = await browser.newContext({ viewport: { width: 320, height: 640 } });
      try {
        const p = await narrow.newPage();
        await p.goto(`${url}#/relativity/kerr`, { waitUntil: "load" });
        const section = p.getByRole("region", { name: /^spinning black hole/i });
        await section.locator(".rel-kerr-shadow > svg polygon").waitFor();
        await section.locator("summary").last().focus();
        const covered = [];
        let stops = 0;
        for (let i = 0; i < 40; i++) {
          await p.keyboard.press("Shift+Tab");
          const r = await p.evaluate(() => {
            const el = document.activeElement;
            const s = document.querySelector('section[aria-labelledby="rel-kerr"]');
            if (!el || !s?.contains(el)) return { inside: false };
            const box = el.getBoundingClientRect();
            if (box.width === 0 || box.height === 0) return { inside: true, ok: true };
            const hit = document.elementFromPoint(
              box.left + box.width / 2,
              box.top + Math.min(box.height / 2, 8),
            );
            const ok = hit !== null && (el === hit || el.contains(hit) || hit.contains(el));
            return { inside: true, ok, name: el.getAttribute("aria-label") ?? el.tagName };
          });
          if (!r.inside) break;
          stops++;
          if (!r.ok) covered.push(r.name);
        }
        assert(stops >= 8, `only ${stops} focus stops swept`);
        assert(covered.length === 0, `covered when focused: ${covered.join(", ")}`);
        const position = await p
          .locator(".rel-toc")
          .evaluate((el) => getComputedStyle(el).position);
        assert(position === "static", `toc is ${position} at 320 px`);
      } finally {
        await narrow.close();
      }
    },
  );

  // ---------- TASK-0082 ray-traced image ----------
  await step(
    "TASK-0082: without kerr_ray (wasm-v1.14) the image says why; nothing else fails",
    async () => {
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      try {
        await patchWorker(ctx, "strip");
        const p = await ctx.newPage();
        const errs = [];
        p.on("pageerror", (e) => errs.push(e.message));
        await p.goto(`${url}#/relativity/kerr`, { waitUntil: "load" });
        const section = p.getByRole("region", { name: /^spinning black hole/i });
        const note = section.locator(".rel-kerr-image-error");
        await note.waitFor();
        const t = await note.innerText();
        assert(/no kerr_ray export \(wasm-v1\.15\)/.test(t) && /Rebuild lab\.wasm/.test(t), t);
        assert(
          (await section.locator(".rel-kerr-image canvas").count()) === 0,
          "canvas without data",
        );
        await section.locator(".rel-kerr-shadow > svg polygon").waitFor();
        assert(errs.length === 0, errs.join(" | "));
      } finally {
        await ctx.close();
      }
    },
  );

  /** Opens the Kerr section with the mock, at the given inclination, and records canvas sizes. */
  const openImage = async (ctx, incDeg) => {
    if (!realRay) await patchWorker(ctx, "mock");
    const p = await ctx.newPage();
    const errs = [];
    p.on("pageerror", (e) => errs.push(e.message));
    p.on("console", (m) => m.type() === "error" && errs.push(m.text()));
    p.setDefaultTimeout(15_000);
    await p.goto(`${url}#/relativity/kerr`, { waitUntil: "load" });
    const section = p.getByRole("region", { name: /^spinning black hole/i });
    const image = section.getByRole("region", { name: /^ray-traced image/i });
    await image.locator("canvas").waitFor();
    // Let the first image finish, so the recording below starts from a settled 256² frame.
    await p.waitForFunction(() => {
      const c = document.querySelector(".rel-kerr-image canvas");
      return (
        c?.dataset.size === "256" &&
        document.querySelector(".rel-kerr-image-status")?.textContent === ""
      );
    });
    // Record every size the canvas takes from now on.
    await p.evaluate(() => {
      window.__sizes = [];
      const host = document.querySelector(".rel-kerr-image");
      const seen = () => {
        const c = host.querySelector("canvas");
        const s = c ? Number(c.dataset.size) : 0;
        if (s && window.__sizes.at(-1) !== s) window.__sizes.push(s);
      };
      new MutationObserver(seen).observe(host, {
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: ["data-size"],
      });
    });
    const box = section.getByRole("textbox", { name: /inclination i, exact/i });
    await box.fill(String(incDeg));
    await box.blur();
    const done = async () => {
      await p.waitForFunction(() => {
        const c = document.querySelector(".rel-kerr-image canvas");
        const st = document.querySelector(".rel-kerr-image-status");
        return (
          c?.dataset.size === "256" &&
          st?.textContent === "" &&
          /\d°/.test(c.getAttribute("aria-label") ?? "")
        );
      });
    };
    await done();
    await p.waitForFunction(
      (d) =>
        document
          .querySelector(".rel-kerr-image canvas")
          ?.getAttribute("aria-label")
          ?.includes(`inclination ${d}°`),
      incDeg,
    );
    return { p, section, image, errs, done };
  };

  await step(
    "TASK-0082: image: 64² preview then 256², labels, outline, text alternative",
    async () => {
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      try {
        const { p, section, image, errs, done } = await openImage(ctx, 75);
        console.log(`  ${await image.locator(".rel-kerr-image-time").innerText()}`);
        const sizes = await p.evaluate(() => window.__sizes);
        assert(
          sizes.join() === "256,64,256",
          `settled 256, then preview, then 256; got ${sizes.join()}`,
        );
        const text = await image.innerText();
        for (const t of [
          "Art: background sky",
          "Illustrative colour; g from established theory",
          "kerr_ray",
          "prograde ISCO",
        ]) {
          assert(text.includes(t), `missing "${t}"`);
        }
        const canvas = image.getByRole("img", {
          name: /^ray-traced image at a\* = 0\.9, inclination 75°, with a disk, 256 × 256/i,
        });
        const descId = await canvas.getAttribute("aria-describedby");
        const words = await p.locator(`[id="${descId}"]`).innerText();
        assert(/brighter on the left/.test(words) && /comes towards you/.test(words), words);
        // CLAUDE-0093 M1: with the disk on, the black region is the dark centre, compared with
        // the kerr_shadow outline; no blueshift without g > 1; no "thin ring" for the broad band.
        assert(/^The dark centre, where rays fall into the hole/.test(words), words);
        assert(/smaller than the shadow outline that kerr_shadow computes/.test(words), words);
        assert(/blueshifted where g > 1 \(\d+ pixels/.test(words), words);
        assert(!/ring|orbits with the spin/.test(words), words);
        assert(/underside, lensed into view/.test(words), words);
        assert(text.includes("Black: rays that fall into the hole"), "legend");
        assert(!text.includes("Black: the shadow"), "old legend");
        const px = await canvas.evaluate((c) => {
          const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
          const at = (x, y) =>
            Array.from(d.slice((y * c.width + x) * 4, (y * c.width + x) * 4 + 3));
          let lit = 0;
          for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] > 300) lit++;
          return { centre: at(c.width / 2 + 10, c.height / 2 - 30), lit };
        });
        assert(px.centre.join() === "0,0,0", `inside the shadow is ${px.centre}`);
        assert(px.lit > 500, `${px.lit} bright pixels`);
        // Overlay: the kerr_shadow outline in GM/c², β flipped to screen y.
        const overlay = image.locator(".rel-kerr-image-overlay polygon");
        const first = (await overlay.getAttribute("points")).split(" ")[0].split(",").map(Number);
        const e = expected(10, 0.9, 75, 6);
        near(first[0], e.alpha[0], 2e-3, "overlay α0");
        near(-first[1], e.beta[0], 2e-3, "overlay β0");
        await image.getByRole("checkbox", { name: /shadow outline/i }).uncheck();
        assert((await overlay.count()) === 0, "outline still shown");
        await image.getByRole("checkbox", { name: /shadow outline/i }).check();
        assert((await overlay.count()) === 1, "outline not back");
        if (imageShotPath) await image.screenshot({ path: imageShotPath });
        await image.getByRole("checkbox", { name: /accretion disk/i }).uncheck();
        await p.waitForFunction(() =>
          document
            .querySelector(".rel-kerr-image canvas")
            ?.getAttribute("aria-label")
            ?.includes("without a disk"),
        );
        await done();
        const noDisk = await p.locator(`[id="${descId}"]`).innerText();
        assert(/No disk is in view/.test(noDisk), noDisk);
        assert(/^The black shadow spans/.test(noDisk), noDisk);
        assert(/matches the shadow outline that kerr_shadow computes/.test(noDisk), noDisk);
        assert(/on the left, where light orbits with the spin/.test(noDisk), noDisk);
        assert(!(await image.innerText()).includes("Illustrative colour"), "disk tag without disk");
        await p.evaluate(axeSource);
        const n = await p.evaluate(async () =>
          (
            await window.axe.run(document.querySelector('section[aria-labelledby="rel-kerr"]'))
          ).violations.map((v) => v.id),
        );
        assert(n.length === 0, `axe: ${n.join(", ")}`);
        assert(errs.length === 0, errs.join(" | "));
        void section;
      } finally {
        await ctx.close();
      }
    },
  );

  await step("TASK-0082: reduced motion skips the 64² preview (one image change)", async () => {
    const ctx = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      reducedMotion: "reduce",
    });
    try {
      const { p } = await openImage(ctx, 60);
      const sizes = await p.evaluate(() => window.__sizes);
      assert(sizes.length > 0 && !sizes.includes(64), `canvas sizes ${sizes.join()}`);
    } finally {
      await ctx.close();
    }
  });

  await step("TASK-0082: 320 px: the image section fits and axe stays clean", async () => {
    const ctx = await browser.newContext({
      viewport: { width: 320, height: 800 },
      reducedMotion: "reduce",
    });
    try {
      const { p } = await openImage(ctx, 70);
      const wide = await p.evaluate(() =>
        [...document.querySelectorAll('section[aria-labelledby="rel-kerr"] *')]
          .filter((el) => el.getBoundingClientRect().right > 320.5)
          .map((el) => el.tagName)
          .slice(0, 5),
      );
      assert(wide.length === 0, `past 320 px: ${wide.join(", ")}`);
      const w = await p
        .locator(".rel-kerr-image canvas")
        .evaluate((c) => c.getBoundingClientRect().width);
      assert(w > 200 && w <= 300, `canvas ${w} px wide`);
      await p.evaluate(axeSource);
      const n = await p.evaluate(
        async () =>
          (await window.axe.run(document.querySelector(".rel-kerr-image"))).violations.length,
      );
      assert(n === 0, `${n} axe violation(s)`);
    } finally {
      await ctx.close();
    }
  });
}
