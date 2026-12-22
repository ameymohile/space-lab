// TASK-0076: "Spinning black hole (Kerr)" section of #/relativity, in Chrome against the real
// lab.wasm worker. Called from smoke.mjs. Every expected number is computed here by calling the
// wasm-v1.14 kerr_* exports of apps/web/public/lab.wasm directly in Node (the same file the build
// serves), plus the closed Schwarzschild values at a* = 0 (ISCO 6, light ring 3, shadow √27).
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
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

export async function runKerrTests({ browser, url, step, shotPath }) {
  const k = (await WebAssembly.instantiate(readFileSync(wasmPath), {})).instance.exports;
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
    const pts = await kerrSection().locator("svg polygon").getAttribute("points");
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
          "Established theory (Kerr 1963; Bardeen, Press & Teukolsky 1972)",
          "Established theory (Bardeen 1973), 256 sampled points",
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
        assert(
          /centred on the black hole/.test(await kerrSection().locator("svg desc").textContent()),
          "desc a*=0",
        );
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
      const desc = await kerrSection().locator("svg desc").textContent();
      assert(/shifted 2\.4\d GM\/c² to the right/.test(desc), `desc: ${desc}`);
      assert(/flattened/.test(desc) && /Its centre/.test(desc), `desc: ${desc}`);
      assert(
        (await kerrSection().locator(".rel-kerr-words").innerText()) === desc,
        "visible text = desc",
      );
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
          assert((await spin.getAttribute("aria-valuetext")) === "0.998 dimensionless", "End"),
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
        assert(
          /centred on the black hole/.test(await kerrSection().locator("svg desc").textContent()),
          "pole-on",
        );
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
        await section.locator("svg polygon").waitFor();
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
}
