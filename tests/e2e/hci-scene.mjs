// TASK-0040: HCI-M1b viewport remediation. 200 % text keeps the orbital view (N1 / F6), canvas
// labels follow the root font size (F6), camera controls have visible text (F8), placement
// arrows announce a short debounced delta (S1), and 320 px shows the view first (F5 / N9, the
// viewport part). Called from smoke.mjs with its browser, URL and step(); runs in Chrome.
import "./ts-hooks.mjs";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const { annotate, textScale } = await import("../../apps/web/src/scene/labels.ts");

const axeSource = readFileSync(
  createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
  "utf8",
);

const assert = (ok, message) => {
  if (!ok) throw new Error(message);
};

/** Boxes of the plate's parts, in CSS px of the page. */
const layout = (page) =>
  page.evaluate(() => {
    const box = (el) => {
      if (!el) return null;
      const b = el.getBoundingClientRect();
      return { x: b.x, y: b.y, w: b.width, h: b.height };
    };
    const plate = document.querySelector(".orbit-plate");
    return {
      vh: innerHeight,
      plate: box(plate),
      canvas: box(plate?.querySelector("canvas")),
      legend: box(document.querySelector('[aria-label="View legend"]')),
      groups: [...(plate?.querySelectorAll(".plate-dock > *") ?? [])].map((el) => ({
        name: el.getAttribute("aria-label") ?? el.querySelector("legend")?.textContent ?? "scale",
        ...box(el),
      })),
      tiltFont: Number.parseFloat(
        getComputedStyle(document.querySelector(".tilt-state") ?? document.body).fontSize,
      ),
    };
  });

/** Overlap area of two boxes (0 when they only touch). */
const overlap = (a, b) =>
  Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) *
  Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));

async function axeViolations(page) {
  await page.evaluate(axeSource);
  return page.evaluate(async () => {
    const r = await window.axe.run(document, {
      runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"],
    });
    return r.violations.map((v) => `${v.impact} ${v.id} (${v.nodes.length})`);
  });
}

async function open(browser, url, options) {
  const context = await browser.newContext({ reducedMotion: "reduce", ...options });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  page.on("console", (msg) => msg.type() === "error" && errors.push(msg.text()));
  await page.goto(url);
  await page.getByRole("group", { name: "Camera" }).waitFor();
  return { context, page, errors };
}

export async function runHciSceneTests({ browser, url, step }) {
  await step("TASK-0040: canvas label size follows the root font size (F6)", async () => {
    assert(textScale(16) === 1 && textScale(32) === 2, "textScale should be root px / 16");
    assert(textScale(Number.NaN) === 1 && textScale(8) === 1, "textScale should clamp at 1");
    const fonts = [];
    const ctx = new Proxy(
      { measureText: (t) => ({ width: 7 * t.length }) },
      {
        get: (target, key) => (key in target ? target[key] : () => {}),
        set: (target, key, value) => {
          if (key === "font") fonts.push(value);
          target[key] = value;
          return true;
        },
      },
    );
    const marker = { index: 0, name: "Earth", x: 300, y: 200, radius: 4, massKg: 6e24 };
    const at = (scale) => {
      fonts.length = 0;
      annotate(ctx, 600, 400, [marker], [[marker]], -1, scale);
      return fonts.at(-1);
    };
    assert(/ 14px /.test(at(1)), `default label font: ${at(1)}`);
    assert(/ 28px /.test(at(2)), `200 % label font: ${at(2)}`);
  });

  {
    const { context, page, errors } = await open(browser, url, {
      viewport: { width: 1280, height: 800 },
    });
    try {
      await page.evaluate(() => {
        document.documentElement.style.fontSize = "200%";
      });
      await page.waitForTimeout(300);
      await step(
        "TASK-0040: 1280x800 at 200 % text: canvas >= 40vh, nothing overlaps the legend or the view (N1)",
        async () => {
          const l = await layout(page);
          assert(l.canvas && l.legend, "canvas or legend missing");
          console.log(
            `  canvas ${Math.round(l.canvas.h)} px of ${l.vh} px viewport; legend ${Math.round(l.legend.h)} px; ${l.groups.length} dock groups`,
          );
          assert(l.canvas.h >= 0.4 * l.vh, `canvas ${l.canvas.h} px < 40vh (${0.4 * l.vh})`);
          for (const g of l.groups) {
            assert(overlap(g, l.legend) === 0, `${g.name} overlaps the legend`);
            assert(overlap(g, l.canvas) === 0, `${g.name} overlaps the canvas`);
          }
          assert(overlap(l.legend, l.canvas) === 0, "legend overlaps the canvas");
          assert(l.tiltFont >= 24, `tilt state did not scale: ${l.tiltFont}px`);
        },
      );
      await step("TASK-0040: axe-core clean at 200 % text", async () => {
        const v = await axeViolations(page);
        assert(v.length === 0, v.join("; "));
      });
      await step("TASK-0040: no console errors at 200 % text", async () => {
        assert(errors.length === 0, errors.join(" | "));
      });
    } finally {
      await context.close();
    }
  }

  {
    const { context, page } = await open(browser, url, {
      viewport: { width: 320, height: 640 },
      hasTouch: true,
      isMobile: true,
    });
    try {
      await step(
        "TASK-0040: 320 px: the view comes first in the plate and starts on the first screen (F5 / N9)",
        async () => {
          const l = await layout(page);
          console.log(
            `  plate top ${Math.round(l.plate.y)} px, canvas ${Math.round(l.canvas.y)} to ${Math.round(l.canvas.y + l.canvas.h)} px, screen ${l.vh} px`,
          );
          assert(
            Math.abs(l.canvas.y - l.plate.y) < 1,
            "the canvas is not the first part of the plate",
          );
          assert(l.canvas.y < l.vh, `canvas starts below the first screen (${l.canvas.y})`);
          assert(l.canvas.h >= 240, `canvas only ${l.canvas.h} px tall`);
          for (const g of [...l.groups, { name: "legend", ...l.legend }])
            assert(overlap(g, l.canvas) === 0, `${g.name} overlaps the canvas`);
          const broken = await page.evaluate(() =>
            [...document.querySelectorAll(".plate-dock button, .plate-dock label")]
              .filter((el) => {
                const words = el.textContent.trim().split(/\s+/).filter(Boolean).length;
                const r = document.createRange();
                r.selectNodeContents(el);
                const lines = new Set([...r.getClientRects()].map((b) => Math.round(b.top)));
                return words === 1 && lines.size > 1;
              })
              .map((el) => el.textContent.trim()),
          );
          assert(broken.length === 0, `words broken across lines: ${broken.join(", ")}`);
        },
      );
      await step("TASK-0040: axe-core clean at 320 px", async () => {
        const v = await axeViolations(page);
        assert(v.length === 0, v.join("; "));
      });
    } finally {
      await context.close();
    }
  }

  {
    const { context, page, errors } = await open(browser, url, {
      viewport: { width: 1440, height: 900 },
    });
    try {
      await step(
        "TASK-0040: camera controls have visible text, tilt steps a visible description (F8)",
        async () => {
          const camera = page.getByRole("group", { name: "Camera" });
          const buttons = camera.getByRole("button");
          const n = await buttons.count();
          assert(n === 5, `expected 5 camera buttons, found ${n}`);
          for (let i = 0; i < n; i++) {
            const b = buttons.nth(i);
            const visible = (await b.innerText()).trim();
            const name = (await b.getAttribute("aria-label")) ?? visible;
            assert(visible.length > 0, `camera button ${i} has no visible text`);
            const words = visible.toLowerCase().replace("−", "").replace("+", "").trim();
            assert(
              words === "" ? /zoom/i.test(name) : name.toLowerCase().includes(words),
              `label not in name: "${visible}" vs "${name}"`,
            );
            assert((await b.getAttribute("title")) === null, `"${name}" relies on a title`);
          }
          await camera.getByText("Zoom", { exact: true }).waitFor();
          for (const name of ["Tilt toward top-down", "Tilt toward edge-on"]) {
            const b = camera.getByRole("button", { name, exact: true });
            const id = await b.getAttribute("aria-describedby");
            const desc = page.locator(`[id="${id}"]`);
            assert(await desc.isVisible(), `${name}: description not visible`);
            const text = (await desc.innerText()).replace(/\s+/g, " ");
            assert(/^Tilt \d+° from top-down$/.test(text), `${name}: description "${text}"`);
          }
          await camera.getByRole("button", { name: "Tilt toward top-down" }).click();
          await camera.getByText(/Tilt 40°/).waitFor();
          await camera.getByRole("button", { name: "Reset camera" }).click();
          await camera.getByText(/Tilt 50°/).waitFor();
        },
      );

      await step(
        "TASK-0040: held placement arrows announce once, then one short delta (S1)",
        async () => {
          await page.getByRole("button", { name: "Add a planet, moon or small body…" }).click();
          await page.getByRole("button", { name: "Place in view instead…" }).click();
          const region = page.getByRole("region", { name: /^Place / });
          await region.waitFor();
          await page.evaluate(() => {
            const live = document.querySelector(".plate-live");
            window.__said = [];
            new MutationObserver(() => {
              const t = live.textContent;
              if (t && t !== window.__said.at(-1)) window.__said.push(t);
            }).observe(live, { subtree: true, childList: true, characterData: true });
          });
          const readout = page.locator(".place-readout dd").first();
          const before = await readout.innerText();
          // A held key: 12 repeats about 33 ms apart (30 Hz auto-repeat).
          for (let i = 0; i < 12; i++) {
            await page.keyboard.press("ArrowRight");
            await page.waitForTimeout(33);
          }
          assert((await readout.innerText()) !== before, "visible readout did not follow the keys");
          await page.waitForTimeout(700);
          const said = await page.evaluate(() => window.__said);
          console.log(`  announced ${said.length}: ${said.map((s) => `"${s}"`).join(" then ")}`);
          assert(said.length === 2, `expected 2 announcements for 12 presses, got ${said.length}`);
          assert(/^Cursor x /.test(said[0] ?? ""), `first announcement not full: "${said[0]}"`);
          const last = said[1] ?? "";
          assert(last.length <= 60 && /\d (au|km)\b/.test(last), `delta not short: "${last}"`);
          await page.keyboard.press("Escape");
          await region.waitFor({ state: "detached" });
        },
      );
      await step("TASK-0040: no console errors on the camera and placement page", async () => {
        assert(errors.length === 0, errors.join(" | "));
      });
    } finally {
      await context.close();
    }
  }
}
