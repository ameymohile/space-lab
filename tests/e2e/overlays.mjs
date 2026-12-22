// TASK-0033: science overlays (worker-v1.4). In-viewport toggles, legend labelling text, that the
// toggles change the drawn plate, and axe with every overlay on. Called from smoke.mjs with its
// browser, URL and step(); runs against the real lab.wasm in Chrome.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const axeSource = readFileSync(
  createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
  "utf8",
);

export async function runOverlayTests({ browser, url, step }) {
  const assert = (ok, message) => {
    if (!ok) throw new Error(message);
  };
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    reducedMotion: "reduce",
  });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  try {
    await page.goto(url);
    await page.locator("#play-button:enabled").waitFor({ timeout: 15_000 });
    const group = page.getByRole("group", { name: "Overlays", exact: true });
    const box = (name) => group.getByRole("checkbox", { name, exact: true });
    const legend = page.getByRole("list", { name: "View legend" });
    // Pixels of the drawn plate (WebGL and label canvases), read from the composited page.
    const shot = async () => {
      const clip = await page.locator(".orbit-plate canvas").first().boundingBox();
      assert(clip && clip.width > 0, "plate canvas has no size");
      return page.screenshot({ clip, animations: "disabled" });
    };

    await step("TASK-0033: three overlay checkboxes, habitable zone on by default", async () => {
      assert((await group.getByRole("checkbox").count()) === 3, "expected three checkboxes");
      assert(await box("Habitable zone").isChecked(), "habitable zone should start on");
      assert(!(await box("Roche limit").isChecked()), "Roche limit should start off");
      assert(!(await box("Lagrange points").isChecked()), "Lagrange points should start off");
      const text = await legend.innerText();
      assert(
        text.includes("Kopparapu et al. 2014 conservative habitable zone (estimate)"),
        "HZ label missing",
      );
      // The Sun at 5772 K: 0.951 to 1.68 au (wasm-v1.6 reference values).
      assert(/Sun 0\.95\d? au to 1\.68 au/.test(text), `HZ values missing: ${text}`);
    });

    await step("TASK-0033: keyboard toggles change the plate and the legend", async () => {
      // The default selection is Earth: its own pair is shown.
      const before = await shot();
      await box("Habitable zone").focus();
      await page.keyboard.press("Space");
      assert(!(await box("Habitable zone").isChecked()), "Space did not toggle HZ off");
      await page.waitForTimeout(100);
      const without = await shot();
      assert(!before.equals(without), "turning the habitable zone off did not change the plate");
      assert(!(await legend.innerText()).includes("Kopparapu"), "HZ legend still shown when off");

      await page.keyboard.press("Tab");
      assert(
        await box("Roche limit").evaluate((el) => el === document.activeElement),
        "Tab did not reach the Roche checkbox",
      );
      await page.keyboard.press("Space");
      await page.keyboard.press("Tab");
      await page.keyboard.press("Space");
      assert(await box("Roche limit").isChecked(), "Roche did not toggle on");
      assert(await box("Lagrange points").isChecked(), "Lagrange did not toggle on");
      const text = await legend.innerText();
      assert(text.includes("Fluid Roche limit (approximation)"), "Roche label missing");
      assert(/Earth about Sun, fluid/.test(text), `Roche values missing: ${text}`);
      assert(
        text.includes(
          "L1\u2013L5, circular restricted three-body approximation at the current separation",
        ),
        "Lagrange label missing",
      );
      assert(/Earth and Sun; L4 and L5 filled, linearly stable/.test(text), text);
      await box("Habitable zone").check();
    });

    await step(
      "TASK-0033: axe-core finds no serious or critical violations with overlays on",
      async () => {
        await page.evaluate(axeSource);
        const result = await page.evaluate(async () => {
          const r = await window.axe.run(document);
          return r.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length }));
        });
        for (const v of result) console.log(`  axe ${v.impact}: ${v.id} (${v.nodes} nodes)`);
        const blocking = result.filter((v) => v.impact === "serious" || v.impact === "critical");
        assert(blocking.length === 0, `${blocking.length} serious/critical violation(s)`);
      },
    );
  } finally {
    await context.close();
  }
}
