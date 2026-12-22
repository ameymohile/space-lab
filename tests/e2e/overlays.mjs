// TASK-0033: science overlays (worker-v1.4). In-viewport toggles, legend labelling text, that the
// toggles change the drawn plate, and axe with every overlay on. Called from smoke.mjs with its
// browser, URL and step(); runs against the real lab.wasm in Chrome.
// TASK-0039: overlay planes and controlled state (pure helpers in Node), the Roche "inside the
// enlarged marker" note, and placement keys from the first frame (in Chrome).
import "./ts-hooks.mjs";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const { hzNormal, invariableNormal, overlayControl, pairNormal, rocheNormal, Z_NORMAL } =
  await import("../../apps/web/src/scene/overlays.ts");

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
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  page.on("console", (msg) => msg.type() === "error" && errors.push(msg.text()));
  try {
    await step("TASK-0039: overlay planes follow r x v, invariable plane, z = 0", async () => {
      const AU = 1.495978707e11;
      const near = (a, b, what) =>
        assert(
          a.every((x, k) => Math.abs(x - b[k]) < 1e-12),
          `${what}: [${a.join(", ")}] vs [${b.join(", ")}]`,
        );
      const body = (massKg, positionM, velocityMS, host = null) => ({
        massKg,
        positionM,
        velocityMS,
        derived: { host },
      });
      // A satellite inclined 30 degrees about the x axis: normal (0, -sin 30, cos 30).
      const i = Math.PI / 6;
      const star = body(2e30, [AU, 2 * AU, 0], [100, 200, 0]);
      const v = 3e4;
      const planet = body(
        6e24,
        [2 * AU, 2 * AU, 0],
        [100, 200 + v * Math.cos(i), v * Math.sin(i)],
        0,
      );
      near(pairNormal([star, planet], 0, 1), [0, -Math.sin(i), Math.cos(i)], "pair");
      near(rocheNormal([star, planet], 0, 1), [0, -Math.sin(i), Math.cos(i)], "roche");
      near(hzNormal([star, planet], 0), [0, -Math.sin(i), Math.cos(i)], "HZ, own planet");
      // Radial motion (degenerate): Roche falls back to z = 0.
      const radial = body(6e24, [2 * AU, 2 * AU, 0], [100 + v, 200, 0], 0);
      assert(pairNormal([star, radial], 0, 1) === null, "radial pair should be degenerate");
      near(rocheNormal([star, radial], 0, 1), Z_NORMAL, "degenerate roche");
      // A star with no orbiting body: the invariable plane of the rest of the system.
      const lone = body(1e30, [-5 * AU, 0, 0], [0, 0, 0]);
      const other = body(6e24, [-5 * AU, 0, AU], [0, 3e4, 0], null);
      const sys = [lone, star, { ...planet, derived: { host: 1 } }, other];
      const inv = invariableNormal(sys);
      assert(inv !== null, "invariable plane missing");
      near(hzNormal(sys, 0), inv, "HZ, no orbiting body");
      assert(Math.abs(Math.hypot(...inv) - 1) < 1e-12, "invariable normal is not unit");
      // Nothing moving: z = 0.
      near(hzNormal([body(2e30, [0, 0, 0], [0, 0, 0])], 0), Z_NORMAL, "HZ, degenerate");
    });

    await step(
      "TASK-0039: controlled overlay state uses the prop and reports toggles",
      async () => {
        const own = { hz: true, roche: false, lagrange: false };
        const given = { hz: false, roche: true, lagrange: false };
        const internal = [];
        const reported = [];
        const c = overlayControl(
          given,
          own,
          (o) => internal.push(o),
          (o) => reported.push(o),
        );
        assert(c.layers === given, "controlled: layers should come from the prop");
        c.toggle("lagrange");
        assert(internal.length === 0, "controlled: internal state must not change");
        assert(
          JSON.stringify(reported) === JSON.stringify([{ hz: false, roche: true, lagrange: true }]),
          `controlled: reported ${JSON.stringify(reported)}`,
        );
        const u = overlayControl(undefined, own, (o) => internal.push(o));
        assert(u.layers === own && own.hz, "uncontrolled: internal default (HZ on)");
        u.toggle("hz");
        assert(internal.length === 1 && internal[0].hz === false, "uncontrolled: internal update");
      },
    );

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
      // TASK-0109: plain words in the legend; the contract label is in the row's Help.
      const text = await legend.innerText();
      assert(
        text.includes("Green band: where an Earth-like planet could have liquid water (estimate)"),
        "HZ label missing",
      );
      assert(
        (await legend.textContent()).includes(
          "Kopparapu et al. 2014 conservative habitable zone (estimate)",
        ),
        "HZ contract label missing from Help",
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
      assert(!(await legend.textContent()).includes("Kopparapu"), "HZ legend still shown when off");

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
      const all = await legend.textContent();
      assert(text.includes("Dashed ring: closer in"), "Roche plain label missing");
      assert(all.includes("Fluid Roche limit (approximation)"), "Roche label missing");
      assert(/Earth about Sun, fluid/.test(text), `Roche values missing: ${text}`);
      assert(text.includes("Lagrange points, where a small object"), "Lagrange plain label");
      assert(
        all.includes(
          "L1\u2013L5, circular restricted three-body approximation at the current separation",
        ),
        "Lagrange label missing",
      );
      assert(/Earth and Sun; L4 and L5 filled, linearly stable/.test(text), text);
      await box("Habitable zone").check();
    });

    const hidden = "inside the enlarged marker; switch to true scale to see it";
    await step(
      "TASK-0039: Roche ring inside the enlarged Sun is noted; true scale clears it",
      async () => {
        // Earth's Roche limit about the Sun (about 0.007 au) is well inside the enlarged Sun.
        await page.waitForFunction(
          (t) => document.querySelector('[aria-label="View legend"]')?.textContent?.includes(t),
          hidden,
        );
        await page.getByRole("radio", { name: "True scale" }).check();
        await page.waitForFunction(
          (t) => !document.querySelector('[aria-label="View legend"]')?.textContent?.includes(t),
          hidden,
        );
        assert(
          (await legend.textContent()).includes("Fluid Roche limit (approximation)"),
          "Roche legend lost in true scale",
        );
        await page.getByRole("radio", { name: "Enhanced" }).check();
        await page.waitForFunction(
          (t) => document.querySelector('[aria-label="View legend"]')?.textContent?.includes(t),
          hidden,
        );
      },
    );

    await step("TASK-0039: placement arrows and Escape work from the first frame", async () => {
      const liveText = () => page.locator(".plate-live").innerText();
      await page.getByRole("button", { name: "Add a planet, moon or small body…" }).click();
      await page.getByRole("button", { name: "Place in view instead…" }).click();
      const region = page.getByRole("region", { name: /^Place / });
      await region.waitFor();
      // No wait for the readout: the very first key must reach the cursor.
      await page.keyboard.press("ArrowRight");
      assert(/^Cursor x /.test(await liveText()), `arrow ignored: "${await liveText()}"`);
      await page.keyboard.press("Escape");
      await region.waitFor({ state: "detached" });
    });

    await step("TASK-0039: no console errors on the overlay page", async () => {
      assert(errors.length === 0, errors.join(" | "));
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
