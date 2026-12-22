// TASK-0038: star age (worker-v1.5) and scenario v2 save/restore in Chrome. Called from smoke.mjs
// with its browser, URL and step(). Empty space → Play refusal (transport says why) → a Sun-like
// star and a super-Earth → age the star (L changes, the run restarts) → turn on an overlay →
// save → reload → load → same bodies by name, the age and the overlay restored → axe.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const axeSource = readFileSync(
  createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
  "utf8",
);

const RECORD = () => {
  window.__sent = [];
  window.Worker = class extends Worker {
    postMessage(cmd) {
      window.__sent.push(cmd);
      super.postMessage(cmd);
    }
  };
};

export async function runAgeTests({ browser, url, step }) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    reducedMotion: "reduce",
  });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  page.on("console", (msg) => msg.type() === "error" && errors.push(msg.text()));
  await page.addInitScript(RECORD);
  const button = (name) => page.getByRole("button", { name });
  const assert = (ok, message) => {
    if (!ok) throw new Error(message);
  };
  const ready = () => page.locator("#play-button:enabled").waitFor({ timeout: 15_000 });
  const waitLive = (pattern) =>
    page.waitForFunction(
      (src) =>
        [...document.querySelectorAll('.sr-only[aria-live="polite"]')].some((n) =>
          new RegExp(src).test(n.textContent ?? ""),
        ),
      pattern.source,
    );
  const waitStatus = (pattern) =>
    page.waitForFunction(
      (src) => new RegExp(src).test(document.getElementById("library-status")?.textContent ?? ""),
      pattern.source,
    );
  const starSection = () => page.locator('section[aria-labelledby="derived-star-h"]');
  const luminosity = async () => {
    const text = await starSection().locator(".fact dd").first().innerText();
    const m = /([\d.]+)\s*L☉/.exec(text);
    assert(m, `no luminosity in "${text}"`);
    return Number(m[1]);
  };
  const days = async () => {
    const text = await page.locator(".clock-days .num").first().innerText();
    return Number(text.replaceAll(",", ""));
  };
  const bodyNames = () =>
    page
      .getByRole("group", { name: /^bodies$/i })
      .getByRole("radio")
      .evaluateAll((els) => els.map((e) => e.closest("label")?.innerText.split("\n")[0].trim()));

  try {
    let ok = await step("age: Empty space Play refusal is named in the transport", async () => {
      await page.goto(url);
      await ready();
      await page.getByRole("button", { name: "Load Empty space…" }).click();
      await button("Load and restart").click();
      await page.getByRole("heading", { name: "Start with a star" }).waitFor();
      await page.locator("#play-button").click();
      await page.getByRole("heading", { name: "Add another body to run" }).waitFor();
      const state = (await page.locator(".clock-state").textContent()) ?? "";
      assert(/Add another body to run/.test(state), `transport says "${state}"`);
      assert(!/Halted/.test(state), "transport shows the generic halt text");
    });

    ok &&= await step("age: build a star and a super-Earth", async () => {
      await button("Add a star…").first().click();
      await button(/^Add Sun-like star at these coordinates/).click();
      await page.locator("#body-Star-1:focus").waitFor();
      await button("Add a planet, moon or small body…").click();
      await page.getByLabel(/^Circular orbit radius in au/).fill("1");
      await button("Place on circular orbit at 1 au").click();
      await page.locator("#body-Super-Earth-1:focus").waitFor();
    });

    ok &&= await step("age: aging the star changes L and restarts the run", async () => {
      await page.locator("#play-button").click();
      await button(/^\W*pause$/i).waitFor();
      await page.waitForTimeout(500);
      await button(/^\W*pause$/i).click();
      await button(/^\W*play$/i).waitFor();
      assert((await days()) > 0, "the run did not advance");
      await page.locator("#body-Star-1").check();
      const before = await luminosity();
      const section = starSection();
      await section
        .getByText(
          /^Likely end: white dwarf \(approximation; Heger et al\. 2003, Doherty et al\. 2015\)/,
        )
        .waitFor();
      await section.getByText(/Changing the age restarts the run/).waitFor();
      const lifetime = await section
        .locator(".fact", { hasText: "Main-sequence lifetime" })
        .innerText();
      assert(/11(\.0+)?\s*Gyr/.test(lifetime), `t_MS text: ${lifetime}`);
      await page.locator("#star-age-gyr").fill("4.57");
      await page.locator("#star-age-gyr").press("Enter");
      await waitLive(/Star 1's age applied\. Run restarted at day 0/);
      const sent = await page.evaluate(() => window.__sent.filter((c) => c.type === "setStarAge"));
      assert(sent.length === 1 && sent[0].index === 0, `setStarAge sent ${JSON.stringify(sent)}`);
      assert(Math.abs(sent[0].ageS / (1e9 * 365.25 * 86400) - 4.57) < 1e-9, "age in seconds");
      const after = await luminosity();
      assert(after > before * 1.2, `L did not rise: ${before} -> ${after} L☉`);
      assert((await days()) === 0, "the run did not restart at day 0");
      await section.getByText("Evolved (Hurley et al. 2000)").first().waitFor();
      console.log(`  Star 1 luminosity: ${before} L☉ (zero age) -> ${after} L☉ (4.57 Gyr)`);
      // A too-old age is refused with the reason, and nothing is sent.
      await page.locator("#star-age-gyr").fill("20");
      await button("Apply age and restart").click();
      await section.getByText(/Older than this star's main-sequence lifetime/).waitFor();
      const again = await page.evaluate(() => window.__sent.filter((c) => c.type === "setStarAge"));
      assert(again.length === 1, "an out-of-range age was sent");
    });

    ok &&= await step("age: save, reload, restore: same bodies, age and overlay", async () => {
      const roche = page.getByRole("checkbox", { name: "Roche limit" });
      if (!(await roche.isChecked())) await roche.check();
      const names = await bodyNames();
      await page.getByLabel(/Scenario name/).fill("Aged binary test");
      await button("Save current experiment").click();
      await waitStatus(/Saved “Aged binary test”/);
      await page.reload();
      await ready();
      assert(!(await page.getByRole("checkbox", { name: "Roche limit" }).isChecked()), "default");
      const row = page
        .getByRole("list", { name: "Saved scenarios" })
        .getByRole("listitem")
        .filter({ hasText: "Aged binary test" });
      await row.waitFor();
      await row.getByRole("button", { name: "Load Aged binary test" }).click();
      await waitStatus(/Loaded “Aged binary test”/);
      const restored = await bodyNames();
      assert(
        JSON.stringify(restored) === JSON.stringify(names),
        `bodies ${restored.join(", ")} vs ${names.join(", ")}`,
      );
      assert(
        await page.getByRole("checkbox", { name: "Roche limit" }).isChecked(),
        "the Roche overlay was not restored",
      );
      const sent = await page.evaluate(() =>
        window.__sent
          .filter((c) => ["loadPreset", "addStar", "addBody", "setStarAge"].includes(c.type))
          .map((c) => c.type),
      );
      assert(
        sent.join(",") === "loadPreset,addStar,addBody,setStarAge",
        `replay sent ${sent.join(",")}`,
      );
      await page.locator("#body-Star-1").check();
      await starSection().getByText("Evolved (Hurley et al. 2000)").first().waitFor();
    });

    await step("age: axe-core clean with the star age section open", async () => {
      if (!ok) throw new Error("skipped: an earlier age step failed");
      await page.evaluate(axeSource);
      const result = await page.evaluate(async () => {
        const r = await window.axe.run(document);
        return r.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length }));
      });
      for (const v of result) console.log(`  axe ${v.impact}: ${v.id} (${v.nodes} nodes)`);
      const blocking = result.filter((v) => v.impact === "serious" || v.impact === "critical");
      assert(blocking.length === 0, `${blocking.length} serious/critical violation(s)`);
    });

    await step("age: no console errors", async () => {
      assert(errors.length === 0, errors.join(" | "));
    });
  } finally {
    await context.close();
  }
}
