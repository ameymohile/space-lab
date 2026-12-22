// TASK-0042: "Black hole up close" at #/relativity, in Chrome against the real lab.wasm worker.
// Called from smoke.mjs with its browser, URL and step(). Written against roles and labels.
// Expected values are computed here, independently of the app (closed forms with GM☉ = DE440).
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const axeSource = readFileSync(
  createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
  "utf8",
);

const C = 299_792_458;
const GM_SUN = 1.327_124_400_412_794_2e20;
const G0 = 9.806_65;
const RS_SUN = (2 * GM_SUN) / (C * C); // 2953.25 m
const BC = (3 * Math.sqrt(3)) / 2;

const SUP = {
  "⁻": "-",
  "⁰": "0",
  "¹": "1",
  "²": "2",
  "³": "3",
  "⁴": "4",
  "⁵": "5",
  "⁶": "6",
  "⁷": "7",
  "⁸": "8",
  "⁹": "9",
};
/** First number in a readout: "2,953 m", "1.27 × 10¹⁰ m", "0.57735 (unstable orbit)". */
export function readNumber(text) {
  const m = /(-?[\d,]*\.?\d+)(?:\s*×\s*10([⁻⁰¹²³⁴⁵⁶⁷⁸⁹]+))?/.exec(text);
  if (!m) throw new Error(`no number in "${text}"`);
  const mant = Number(m[1].replaceAll(",", ""));
  const exp = m[2] ? Number([...m[2]].map((ch) => SUP[ch]).join("")) : 0;
  return mant * 10 ** exp;
}

/** `chromePath` launches a second, SwiftShader Chrome for the strict-float32 shadow check. */
export async function runRelativityTests({ browser, url, step, chromePath }) {
  const assert = (ok, message) => {
    if (!ok) throw new Error(message);
  };
  const near = (actual, expected, rel, what) =>
    assert(
      Math.abs(actual - expected) <= rel * Math.abs(expected),
      `${what}: ${actual} vs ${expected} (rel tol ${rel})`,
    );
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    reducedMotion: "reduce",
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  page.on("console", (msg) => msg.type() === "error" && errors.push(msg.text()));

  const section = (name) => page.getByRole("region", { name });
  const lensing = () => section(/^lensing/i);
  const clocks = () => section(/^clocks/i);
  const tides = () => section(/^tides/i);
  /** The <dd> after the <dt> whose label starts with `label`, once it has a value. */
  const value = async (scope, label) => {
    const dd = scope
      .locator("dt", { hasText: label })
      .first()
      .locator("xpath=following-sibling::dd[1]");
    await page.waitForFunction(
      (el) => el && !/^…/.test(el.textContent ?? ""),
      await dd.elementHandle(),
    );
    return (await dd.innerText()).trim();
  };
  /** Types into an exact-value field and waits until `label`'s readout changes. */
  const setExact = async (scope, name, text, readout) => {
    const before = readout ? await value(scope, readout) : "";
    const box = scope.getByRole("textbox", { name });
    await box.fill(text);
    await box.blur();
    if (readout) {
      await page
        .waitForFunction(
          ([sel, prev]) => {
            const dts = [...document.querySelectorAll(`section[aria-labelledby="${sel[0]}"] dt`)];
            const dt = dts.find((d) => d.textContent?.startsWith(sel[1]));
            const t = dt?.nextElementSibling?.textContent ?? "";
            return t !== prev && !t.startsWith("…");
          },
          [[await scope.getAttribute("aria-labelledby"), readout], before],
          { timeout: 5000 },
        )
        .catch(() => {}); // unchanged is allowed (same value); the assertions decide
    }
  };

  try {
    const loaded = await step("TASK-0042: #/relativity loads the black hole page", async () => {
      const response = await page.goto(`${url}#/relativity`, { waitUntil: "load" });
      assert(response?.ok(), `HTTP ${response?.status()}`);
      await page.getByRole("heading", { level: 1, name: /black hole up close/i }).waitFor();
      const current = page
        .getByRole("navigation", { name: "Labs" })
        .getByRole("link", { name: "Black hole lab" });
      assert(
        (await current.getAttribute("aria-current")) === "page",
        "Black hole lab link is not current",
      );
      await lensing().waitFor();
      assert((await page.title()).includes("Black hole up close"), `title ${await page.title()}`);
    });
    if (!loaded) return;

    await step(
      "TASK-0042: lensing readouts for 1 M☉ (r_s 2953 m, photon sphere, ISCO, b_c)",
      async () => {
        const L = lensing();
        await setExact(L, /black hole mass, exact/i, "1", "Schwarzschild radius");
        near(readNumber(await value(L, "Schwarzschild radius")), RS_SUN, 5e-4, "r_s");
        near(readNumber(await value(L, "Schwarzschild radius")), 2953, 5e-4, "r_s literal");
        near(readNumber(await value(L, "Photon sphere")), 1.5 * RS_SUN, 5e-4, "photon sphere");
        near(readNumber(await value(L, "ISCO")), 3 * RS_SUN, 5e-4, "ISCO");
        const bc = await value(L, "Shadow radius b_c");
        near(readNumber(bc.split("(")[1] ?? ""), BC, 5e-4, "b_c / r_s");
        for (const tag of [
          "Schwarzschild, non-rotating",
          "no accretion disk",
          "Art: procedural background",
        ]) {
          assert((await L.innerText()).includes(tag), `missing label "${tag}"`);
        }
      },
    );

    await step(
      "TASK-0042: shadow and Einstein ring angles follow the observer distance",
      async () => {
        const L = lensing();
        // Exact for a static observer (Synge 1966): sin θ = (b_c / D) √(1 − r_s / D).
        const synge = (D) => (2 * Math.asin((BC / D) * Math.sqrt(1 - 1 / D)) * 180) / Math.PI;
        await setExact(L, /observer distance, exact/i, "100", "Shadow angular diameter");
        const shadow = await value(L, "Shadow angular diameter");
        assert(shadow.endsWith("°"), `shadow unit: ${shadow}`);
        near(readNumber(shadow), synge(100), 2e-3, "shadow angular diameter at 100 r_s (2.963°)");
        // TASK-0065 (L3): 28.5° at 10 r_s, where the thin-lens sin θ = b_c / D gives 30.1°.
        await setExact(L, /observer distance, exact/i, "10", "Shadow angular diameter");
        const near10 = await value(L, "Shadow angular diameter");
        near(readNumber(near10), synge(10), 2e-3, `shadow angular diameter at 10 r_s (${near10})`);
        assert((await L.innerText()).includes("exact for a static observer (Synge 1966)"), "tag");
        // Far away the ring tends to the weak-field Einstein radius √(2 r_s / D) (rad).
        await setExact(L, /observer distance, exact/i, "10000", "Shadow angular diameter");
        const ring = await value(L, "Einstein ring angular radius");
        const weak = (Math.sqrt(2 / 1e4) * 180) / Math.PI; // 0.810°
        near(
          readNumber(ring) / (ring.endsWith("′") ? 60 : 1),
          weak,
          0.02,
          "Einstein ring at 1e4 r_s",
        );
        await setExact(L, /observer distance, exact/i, "50", "Shadow angular diameter");
      },
    );

    await step(
      "TASK-0042: mass slider works from the keyboard (End = 10¹⁰ M☉, Home = 1)",
      async () => {
        const L = lensing();
        const slider = L.getByRole("slider", { name: /black hole mass/i });
        await slider.focus();
        await page.keyboard.press("End");
        await page.waitForFunction(
          (el) => el.getAttribute("aria-valuetext") === "1 × 10¹⁰ M☉",
          await slider.elementHandle(),
        );
        await page.waitForFunction(
          (el) => el.value === "10000000000",
          await L.getByRole("textbox", { name: /black hole mass, exact/i }).elementHandle(),
        );
        let rs = "";
        for (let i = 0; i < 50 && !rs.endsWith(" au"); i++) {
          rs = await value(L, "Schwarzschild radius");
          if (!rs.endsWith(" au")) await page.waitForTimeout(100);
        }
        near(readNumber(rs), (1e10 * RS_SUN) / 1.495978707e11, 1e-3, `r_s at 1e10 M☉ (${rs})`);
        await page.keyboard.press("Home");
        await page.waitForFunction(
          (el) => el.getAttribute("aria-valuetext")?.startsWith("1 M"),
          await slider.elementHandle(),
        );
      },
    );

    await step("TASK-0042: lensing image has a black shadow and lensed light (WebGL)", async () => {
      const canvas = lensing().getByRole("img", { name: /lensed procedural starfield/i });
      await canvas.waitFor();
      const stats = await canvas.evaluate((c) => {
        const w = c.width;
        const h = c.height;
        const probe = document.createElement("canvas");
        probe.width = w;
        probe.height = h;
        const g = probe.getContext("2d");
        g.drawImage(c, 0, 0);
        const centre = g.getImageData(Math.floor(w / 2), Math.floor(h / 2), 1, 1).data;
        const all = g.getImageData(0, 0, w, h).data;
        let lit = 0;
        for (let i = 0; i < all.length; i += 4) if (all[i] + all[i + 1] + all[i + 2] > 60) lit++;
        return { centre: [...centre.slice(0, 3)], lit, w, h };
      });
      assert(stats.w > 100 && stats.h > 100, `canvas ${stats.w}x${stats.h}`);
      assert(
        stats.centre.every((v) => v === 0),
        `centre pixel not black: ${stats.centre}`,
      );
      assert(stats.lit > 50, `only ${stats.lit} lit pixels`);
    });

    await step("TASK-0042: clocks at 1.5 r_s (0.57735, no circular orbit) and 3 r_s", async () => {
      const K = clocks();
      await setExact(K, /radius, exact/i, "1.5", "Hovering");
      near(
        readNumber(await value(K, "Hovering")),
        Math.sqrt(1 - 1 / 1.5),
        1e-5,
        "static rate 1.5 r_s",
      );
      near(readNumber(await value(K, "Hovering")), 0.57735, 1e-5, "static rate literal");
      near(
        readNumber(await value(K, "Redshift")),
        1 / Math.sqrt(1 - 1 / 1.5) - 1,
        1e-5,
        "redshift 1.5 r_s",
      );
      assert(
        /no circular orbit inside the photon sphere/.test(await value(K, "Circular-orbit")),
        "orbit text at 1.5 r_s",
      );
      await setExact(K, /radius, exact/i, "3", "Hovering");
      near(
        readNumber(await value(K, "Circular-orbit")),
        Math.sqrt(0.5),
        1e-5,
        "orbit rate at ISCO",
      );
      near(readNumber(await value(K, "Hovering")), Math.sqrt(2 / 3), 1e-5, "static rate 3 r_s");
      await setExact(K, /radius, exact/i, "2", "Hovering");
      assert(
        /unstable/.test(await value(K, "Circular-orbit")),
        "orbit between 1.5 and 3 r_s not marked unstable",
      );
    });

    await step(
      "TASK-0042: invalid input keeps the draft and the value; slider arrows move r",
      async () => {
        const K = clocks();
        const box = K.getByRole("textbox", { name: /radius, exact/i });
        const before = await value(K, "Hovering");
        await box.fill("0.5");
        assert((await box.getAttribute("aria-invalid")) === "true", "out-of-range not flagged");
        assert(/use a value from/i.test(await K.innerText()), "no correction message");
        assert((await value(K, "Hovering")) === before, "invalid input changed the value");
        await box.fill("3");
        await box.blur();
        const slider = K.getByRole("slider", { name: /radius/i });
        await slider.focus();
        await page.keyboard.press("ArrowRight");
        await page.waitForFunction(
          (el) => !el.getAttribute("aria-valuetext")?.startsWith("3 "),
          await slider.elementHandle(),
        );
        const r = readNumber((await slider.getAttribute("aria-valuetext")) ?? "");
        assert(r > 3 && r < 3.05, `one arrow step moved r to ${r}`);
      },
    );

    await step("TASK-0042: clock chart is an image with a table alternative", async () => {
      const K = clocks();
      await K.getByRole("img", { name: /clock rate against radius/i }).waitFor();
      await K.getByText("Show the chart as a table").click();
      const table = K.getByRole("table");
      await page.waitForFunction(
        () => !document.querySelector("details[open] table")?.textContent?.includes("…"),
      );
      const rows = table.getByRole("row");
      assert((await rows.count()) === 11, `table rows ${await rows.count()}`);
      const r15 = await table.getByRole("row", { name: /^1\.5 / }).innerText();
      assert(r15.includes("0.57735") && /no circular orbit/.test(r15), `1.5 r_s row: ${r15}`);
    });

    await step("TASK-0042: tides for 10 M☉ vs Sgr A* (stretched outside vs intact)", async () => {
      const T = tides();
      const L = 2;
      const limit = 10 * G0;
      const sp = (msun) => Math.cbrt((2 * GM_SUN * msun * L) / limit);
      const spText = await value(T, "Stretch reaches your limit at");
      near(readNumber(spText), sp(10) / 1e3, 1e-3, "spaghettification radius 10 M☉ (km)");
      const da = await value(T, "Head-to-foot stretch");
      near(
        readNumber(da),
        (2 * GM_SUN * 10 * L) / (10 * 10 * RS_SUN) ** 3,
        1e-3,
        "tidal at 10 r_s",
      );
      assert(/stretched apart outside the horizon/.test(await T.innerText()), "10 M☉ verdict");
      const table = T.getByRole("table");
      const stellar = await table.getByRole("row", { name: /stellar black hole/i }).innerText();
      const sgr = await table.getByRole("row", { name: /sgr a\*/i }).innerText();
      assert(/stretched apart outside the horizon/.test(stellar), `stellar row: ${stellar}`);
      assert(/cross the horizon intact \(tides only\)/.test(sgr), `Sgr A* row: ${sgr}`);
      assert(/4\.30? × 10⁶/.test(sgr) && /GRAVITY 2022/.test(sgr), `Sgr A* mass/citation: ${sgr}`);
      assert(
        sp(4.3e6) < 4.3e6 * RS_SUN && sp(10) > 10 * RS_SUN,
        "independent check of the verdicts",
      );
      await T.getByRole("button", { name: /^sgr a\*/i }).click();
      await page.waitForFunction(() =>
        /cross the horizon intact/.test(
          document.querySelector('section[aria-labelledby="rel-tides"] p[class*="verdict"]')
            ?.textContent ?? "",
        ),
      );
      const sgrRs = await value(T, "Horizon radius");
      assert(sgrRs.endsWith(" au"), `Sgr A* r_s unit: ${sgrRs}`);
      near(readNumber(sgrRs), (4.3e6 * RS_SUN) / 1.495978707e11, 1e-3, "Sgr A* r_s (au)");
    });

    await step(
      "TASK-0042: in-page link moves focus to the section and stays on the page",
      async () => {
        await page
          .getByRole("navigation", { name: "On this page" })
          .getByRole("link", { name: "Tides" })
          .click();
        await page.waitForFunction(() => document.activeElement?.id === "rel-tides");
        assert(page.url().endsWith("#/relativity/tides"), page.url());
        await page.getByRole("heading", { level: 1, name: /black hole up close/i }).waitFor();
      },
    );

    await step(
      "TASK-0042: near light speed at β = 0.6 (γ 1.25, D 2 and 0.5, 53.13°), capped at 0.999",
      async () => {
        const S = section(/^near light speed/i);
        const box = S.getByRole("textbox", { name: /speed.*exact/i });
        await box.fill("0.6");
        await box.blur();
        const b = 0.6;
        const g = 1 / Math.sqrt(1 - b * b);
        near(readNumber(await value(S, "Lorentz factor")), g, 1e-5, "gamma");
        near(
          readNumber(await value(S, "Doppler factor straight ahead")),
          Math.sqrt((1 + b) / (1 - b)),
          1e-5,
          "D ahead",
        );
        near(
          readNumber(await value(S, "Doppler factor straight behind")),
          Math.sqrt((1 - b) / (1 + b)),
          1e-5,
          "D behind",
        );
        near(
          readNumber(await value(S, "Stars side-on")),
          (Math.acos(b) * 180) / Math.PI,
          2e-3,
          "side-on angle (deg)",
        );
        await box.fill("0.9995");
        assert((await box.getAttribute("aria-invalid")) === "true", "β above 0.999 accepted");
        near(readNumber(await value(S, "Lorentz factor")), g, 1e-5, "invalid β changed γ");
        await box.fill("0.9");
        await box.blur();
        const litPixels = (name) =>
          S.getByRole("img", { name }).evaluate((c) => {
            const probe = document.createElement("canvas");
            probe.width = c.width;
            probe.height = c.height;
            const ctx = probe.getContext("2d");
            ctx.drawImage(c, 0, 0);
            const all = ctx.getImageData(0, 0, c.width, c.height).data;
            let n = 0;
            for (let i = 0; i < all.length; i += 4) if (all[i] + all[i + 1] + all[i + 2] > 60) n++;
            return n;
          });
        const ahead = await litPixels(/looking forwards at 0\.9 c/i);
        await S.getByRole("radio", { name: "Behind" }).check();
        const astern = await litPixels(/looking backwards at 0\.9 c/i);
        // Beaming: D² = 19 ahead, 0.053 behind at β = 0.9.
        assert(ahead > 50 && astern < ahead, `lit pixels ahead ${ahead}, behind ${astern}`);
      },
    );

    await step("TASK-0042: axe-core on #/relativity (tables and details open)", async () => {
      await page.evaluate(() => {
        for (const d of document.querySelectorAll("details")) d.open = true;
      });
      await page.evaluate(axeSource);
      const result = await page.evaluate(async () => {
        const r = await window.axe.run(document);
        return r.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length }));
      });
      for (const v of result) console.log(`  axe ${v.impact}: ${v.id} (${v.nodes} nodes)`);
      assert(result.length === 0, `${result.length} axe violation(s)`);
    });

    await step(
      "TASK-0042: App -> relativity -> App keeps the App mounted and working",
      async () => {
        await page
          .getByRole("navigation", { name: "Labs" })
          .getByRole("link", { name: "Solar system lab" })
          .click();
        await page.getByRole("button", { name: /^\W*play$/i }).waitFor({ state: "visible" });
        assert(!(await page.title()).includes("Black hole"), "title not restored");
        await page.evaluate(() => {
          window.location.hash = "#/relativity";
        });
        await lensing().waitFor();
        await page.evaluate(() => {
          window.location.hash = "#/";
        });
        await page.getByRole("button", { name: /^\W*play$/i }).waitFor({ state: "visible" });
        assert(
          (await page.getByRole("region", { name: /^lensing/i }).count()) === 0,
          "relativity page still shown",
        );
      },
    );

    await step("TASK-0042: no console errors on the relativity page", async () => {
      assert(errors.length === 0, errors.join(" | "));
    });
  } finally {
    await context.close();
  }

  // TASK-0065 (CODEX-EXPERIENCES-M1c L1): the drawn shadow at the farthest observer. Device
  // pixel ratio 2 so the shadow is about 6 device pixels in radius rather than 3.
  // TASK-0066: run it on the host GPU and again on SwiftShader. Strict float32 (SwiftShader)
  // shows the acos(-d.z) quantisation the shader once had (332 black px, 8.31e-4 rad); some
  // hardware GPUs evaluate it more precisely and hide it, so the software run is the real guard.
  const shadowAt1e4 = async (b, gpu) => {
    const hiDpi = await b.newContext({
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 2,
      reducedMotion: "reduce",
    });
    try {
      const p = await hiDpi.newPage();
      p.setDefaultTimeout(10_000);
      await p.goto(`${url}#/relativity`, { waitUntil: "load" });
      const renderer = await p.evaluate(() => {
        const gl = document.createElement("canvas").getContext("webgl");
        const ext = gl?.getExtension("WEBGL_debug_renderer_info");
        return ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : "unknown";
      });
      if (gpu === "SwiftShader")
        assert(/swiftshader/i.test(renderer), `expected a SwiftShader renderer, got "${renderer}"`);
      const L = p.getByRole("region", { name: /^lensing/i });
      const box = L.getByRole("textbox", { name: /observer distance, exact/i });
      await box.fill("10000");
      await box.blur();
      const canvas = L.getByRole("img", { name: /seen from 10,000 r_s/i });
      await canvas.waitFor();
      await p.evaluate(() => new Promise((done) => requestAnimationFrame(() => done())));
      const label = (await canvas.getAttribute("aria-label")) ?? "";
      const tall = /view is ([^ ]+) tall/.exec(label)?.[1] ?? "";
      const unit = tall.endsWith("′") ? 1 / 60 : tall.endsWith("°") ? 1 : Number.NaN;
      const halfFov = ((readNumber(tall) * unit) / 2) * (Math.PI / 180);
      assert(Number.isFinite(halfFov), `view size in "${label}"`);
      // Only the shadow is exactly black: the darkest sky is (0.012, 0.016, 0.03) before mapping.
      const { black, h } = await canvas.evaluate((c) => {
        const probe = document.createElement("canvas");
        probe.width = c.width;
        probe.height = c.height;
        const g = probe.getContext("2d");
        g.drawImage(c, 0, 0);
        const d = g.getImageData(0, 0, c.width, c.height).data;
        let n = 0;
        for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] === 0) n++;
        return { black: n, h: c.height };
      });
      const rPx = Math.sqrt(black / Math.PI); // radius of a disc of the same area
      const drawn = 2 * Math.atan((rPx / (h / 2)) * Math.tan(halfFov));
      const want = 2 * Math.asin(BC / 1e4);
      console.log(
        `  shadow at 1e4 r_s (${renderer}): ${black} black px of ${h} rows, drawn ${drawn.toExponential(3)} rad, want ${want.toExponential(3)}`,
      );
      near(drawn, want, 0.1, `drawn shadow diameter (rad; ${black} black pixels)`);
    } finally {
      await hiDpi.close();
    }
  };
  await step("TASK-0065: shadow drawn at 1e4 r_s within 10% of 2 asin(b_c / D)", () =>
    shadowAt1e4(browser, "host"),
  );
  await step("TASK-0066: same shadow under SwiftShader (strict float32)", async () => {
    assert(chromePath, "no Chrome executable passed for the SwiftShader launch");
    const soft = await browser.browserType().launch({
      executablePath: chromePath,
      headless: true,
      args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
    });
    try {
      await shadowAt1e4(soft, "SwiftShader");
    } finally {
      await soft.close();
    }
  });
}
