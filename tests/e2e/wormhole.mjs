// TASK-0059: "Wormholes (hypothetical)" at #/wormhole, in Chrome against the real lab.wasm worker.
// Called from smoke.mjs with its browser, URL, step() and the axe source. Written against roles
// and labels. Expected values are computed here, independently of the app, from closed forms.
import { readNumber } from "./relativity.mjs";

const C = 299_792_458;
const G0 = 9.806_65;
const HYPOTHETICAL =
  "Hypothetical: requires exotic matter (negative energy density) that has never been observed; no evidence that traversable wormholes exist.";

export async function runWormholeTests({ browser, url, step, axeSource }) {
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
  // TASK-0104 (WALKTHROUGH-0100 L2): the observer stops at 3 b₀, so the section is about looking
  // into the throat, not travelling through it.
  const lensing = () => section(/^looking into the throat/i);
  const shape = () => section(/^shape/i);
  const trip = () => section(/^the trip/i);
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
  /** Types into an exact-value field, then waits until `readout` shows `want` (a predicate). */
  const setExact = async (scope, name, text, readout, want) => {
    const box = scope.getByRole("textbox", { name });
    await box.fill(text);
    await box.blur();
    const deadline = Date.now() + 5000;
    for (;;) {
      const shown = await value(scope, readout);
      if (want(shown)) return shown;
      if (Date.now() > deadline) throw new Error(`${readout} stayed "${shown}" after ${text}`);
      await page.waitForTimeout(50);
    }
  };

  try {
    const loaded = await step("TASK-0059: #/wormhole loads, labelled Hypothetical", async () => {
      const response = await page.goto(`${url}#/wormhole`, { waitUntil: "load" });
      assert(response?.ok(), `HTTP ${response?.status()}`);
      await page.getByRole("heading", { level: 1, name: /wormholes \(hypothetical\)/i }).waitFor();
      assert((await page.title()).includes("Wormholes (hypothetical)"), await page.title());
      const current = page
        .getByRole("navigation", { name: "Labs" })
        .getByRole("link", { name: "Wormholes (hypothetical)" });
      assert((await current.getAttribute("aria-current")) === "page", "nav link not current");
      await lensing().waitFor();
      for (const role of ["heading", "link"]) {
        const n = await page.getByRole(role, { name: /through the throat/i }).count();
        assert(n === 0, `a ${role} still promises a trip through the throat`);
      }
      // The warning at every point of use: the banner and each of the three sections.
      const warnings = await page.getByText(HYPOTHETICAL, { exact: true }).count();
      assert(warnings === 4, `${warnings} copies of the Hypothetical warning`);
      for (const s of [lensing(), shape(), trip()]) {
        assert((await s.getByText(HYPOTHETICAL).count()) === 1, "section without the warning");
      }
    });
    if (!loaded) return;

    await step("TASK-0059: lensing readouts (b₀ = 1 km, observer at 3 b₀)", async () => {
      const L = lensing();
      await setExact(L, /throat radius b₀, exact/i, "1000", "Throat circumference", (t) =>
        /6,283 m/.test(t),
      );
      const theta = 2 * Math.asin(1 / Math.sqrt(10)); // sin θ = b₀/r, r = √10 b₀
      const shown = await setExact(
        L,
        /observer distance from the throat, exact/i,
        "3",
        "Throat angular diameter",
        (t) => Math.abs(readNumber(t) - (theta * 180) / Math.PI) < 0.05,
      );
      near(readNumber(shown), 36.9, 1e-6, "throat angular diameter literal (3 figures)");
      near(
        readNumber(await value(L, "Observer areal radius")),
        1000 * Math.sqrt(10),
        1e-3,
        "r (m)",
      );
      // Every number on the page carries a Hypothetical tag.
      const dts = await page.locator(".wh-page dt").allTextContents();
      assert(dts.length >= 13, `only ${dts.length} readouts`);
      for (const dt of dts) assert(/Hypothetical/.test(dt), `untagged readout "${dt}"`);
    });

    await step("TASK-0059: the throat shows the other side's sky (WebGL)", async () => {
      const canvas = lensing().getByRole("img", { name: /hypothetical view towards/i });
      await canvas.waitFor();
      const stats = await canvas.evaluate((c) => {
        const probe = document.createElement("canvas");
        probe.width = c.width;
        probe.height = c.height;
        const g = probe.getContext("2d");
        g.drawImage(c, 0, 0);
        const px = (fx, fy) => [
          ...g.getImageData(Math.floor(fx * c.width), Math.floor(fy * c.height), 1, 1).data,
        ];
        return { w: c.width, h: c.height, centre: px(0.5, 0.5), corner: px(0.02, 0.02) };
      });
      assert(stats.w > 100 && stats.h > 100, `canvas ${stats.w}x${stats.h}`);
      // Straight through: the gold beacon (art) on the other side, warm and bright.
      const [r, g, b] = stats.centre;
      assert(r > 110 && r > b + 40 && g > b, `centre pixel not the beacon: ${stats.centre}`);
      // A corner shows this side: the dark blue sky (blue at least as strong as red).
      const [r2, , b2] = stats.corner;
      assert(b2 >= r2, `corner pixel not this side's sky: ${stats.corner}`);
    });

    await step(
      "TASK-0065: at the farthest observer (1e4 b₀) the view is not one flat colour",
      async () => {
        // CODEX-EXPERIENCES-M1c H1: a float32 acos(-d.z) collapsed the whole field to θ = 0 here.
        const L = lensing();
        const r = Math.hypot(1e4, 1); // areal radius / b₀ at l = 1e4 b₀
        const throat = Math.asin(1 / r);
        await setExact(
          L,
          /observer distance from the throat, exact/i,
          "10000",
          "Throat angular diameter",
          (t) =>
            t.endsWith("″") &&
            Math.abs(readNumber(t) / ((2 * throat * 180 * 3600) / Math.PI) - 1) < 0.01,
        );
        const canvas = L.getByRole("img", { name: /hypothetical view towards/i });
        await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => done())));
        // The throat's radius as a fraction of half the canvas height: tan(throat) / tan(half fov),
        // half fov = 2.5 × throat (lensing.ts halfFov).
        const k = Math.tan(throat) / Math.tan(2.5 * throat);
        const px = await canvas.evaluate((c, k) => {
          const probe = document.createElement("canvas");
          probe.width = c.width;
          probe.height = c.height;
          const g = probe.getContext("2d");
          g.drawImage(c, 0, 0);
          const half = c.height / 2;
          const at = (dx) => [
            ...g.getImageData(Math.floor(c.width / 2 + dx * k * half), Math.floor(half), 1, 1).data,
          ];
          return { centre: at(0), inner: at(0.25), outer: at(1.3), corner: at(-2.2) };
        }, k);
        const beacon = ([r, g, b]) => r > 110 && r > b + 40 && g > b;
        assert(beacon(px.centre), `centre pixel not the beacon: ${px.centre}`);
        // A quarter of the way out, ψ ≈ π q ≈ 0.8 rad on the other side: its sky, not the beacon
        // (0.1 rad radius, which reaches q ≈ 0.03 only).
        assert(!beacon(px.inner), `beacon drawn too large: ${px.inner}`);
        assert(
          px.inner[0] > px.inner[2],
          `inside the throat not the other (warm) sky: ${px.inner}`,
        );
        for (const [where, p] of [
          ["outside the throat", px.outer],
          ["corner", px.corner],
        ]) {
          assert(p[2] >= p[0], `${where} pixel not this side's sky: ${p}`);
        }
        await setExact(
          L,
          /observer distance from the throat, exact/i,
          "3",
          "Throat angular diameter",
          (t) => /36\.9/.test(t),
        );
      },
    );

    await step("TASK-0059: sliders work from the keyboard", async () => {
      const slider = lensing().getByRole("slider", { name: /observer distance.*slider/i });
      const before = await slider.getAttribute("aria-valuetext");
      await slider.focus();
      await page.keyboard.press("ArrowRight");
      await page.waitForFunction(
        ([el, prev]) => el.getAttribute("aria-valuetext") !== prev,
        [await slider.elementHandle(), before],
      );
      await page.keyboard.press("ArrowLeft");
    });

    await step("TASK-0059: embedding diagram and its table alternative", async () => {
      const S = shape();
      await S.getByRole("img", {
        name: /embedding diagram of a hypothetical ellis wormhole/i,
      }).waitFor();
      const table = S.getByRole("table", { name: /shape of the throat/i });
      const row = (name) => table.getByRole("row", { name });
      await page.waitForFunction(
        () => !document.querySelector(".wh-page table")?.textContent?.includes("…"),
      );
      const cells = async (name) =>
        (await row(name).getByRole("cell").allInnerTexts()).map(readNumber);
      const [rThroat, zThroat] = await cells(/^0 b₀ \(throat\)/);
      near(rThroat, 1000, 1e-3, "throat areal radius (m)");
      assert(zThroat === 0, `throat height ${zThroat}`);
      const [r5, z5] = await cells(/^5 b₀/);
      near(r5, 1000 * Math.sqrt(26), 1e-3, "areal radius at 5 b₀ (m)");
      near(z5, Math.asinh(5), 1e-3, "embedding height at 5 b₀");
      const [, zm5] = await cells(/^-5 b₀/);
      near(zm5, -Math.asinh(5), 1e-3, "embedding height at −5 b₀");
    });

    await step("TASK-0059: trip at 0.6 c over 2 km through a 1 km throat", async () => {
      const T = trip();
      await setExact(T, /start and end distance.*exact/i, "1", "Trip distance", (t) =>
        /2,000 m/.test(t),
      );
      const v = 0.6 * C;
      const t0 = (2e3 / v) * 1e6; // µs
      const shown = await setExact(
        T,
        /speed, exact/i,
        "0.6",
        "Trip time on static",
        (t) => Math.abs(readNumber(t) - t0) < 1e-3 * t0,
      );
      assert(/µs/.test(shown), shown);
      near(readNumber(await value(T, "Trip time for the traveller")), 0.8 * t0, 1e-3, "τ (µs)");
      assert(/^0 m\/s²/.test(await value(T, "Head-to-foot")), "radial tide is not zero");
      const lateral = ((v * v) / 0.64) * (2 / 1e6); // γ²v²L/b₀², L = 2 m, b₀ = 1 km
      near(readNumber(await value(T, "Side-to-side tide at the throat")), lateral, 1e-3, "lateral");
      const g = /\(([^)]*) g\)/.exec(await value(T, "Side-to-side tide at the throat"))?.[1];
      near(readNumber(g ?? ""), lateral / G0, 1e-3, "lateral in g");
      near(
        readNumber(await value(T, "Side-to-side tide at the start")),
        lateral / 4,
        1e-3,
        "lateral at l = b₀ (r² = 2b₀²)",
      );
    });

    await step("TASK-0059: axe finds no violations on the wormhole page", async () => {
      await page.evaluate(axeSource);
      const result = await page.evaluate(async () =>
        (await window.axe.run(document)).violations.map((v) => `${v.id} (${v.nodes.length})`),
      );
      assert(result.length === 0, `axe: ${result.join(", ")}`);
    });

    await step(
      "TASK-0059: the Labs link reaches the wormhole page from the black hole lab",
      async () => {
        await page.goto(`${url}#/relativity`, { waitUntil: "load" });
        await page.getByRole("heading", { level: 1, name: /black hole up close/i }).waitFor();
        const link = page
          .getByRole("navigation", { name: "Labs" })
          .getByRole("link", { name: "Wormholes (hypothetical)" });
        await link.focus();
        await page.keyboard.press("Enter");
        await page
          .getByRole("heading", { level: 1, name: /wormholes \(hypothetical\)/i })
          .waitFor();
        await lensing().waitFor();
        assert(page.url().endsWith("#/wormhole"), page.url());
      },
    );

    await step("TASK-0059: no console errors on the wormhole page", async () => {
      assert(errors.length === 0, errors.join(" | "));
    });
  } finally {
    await context.close();
  }
}
