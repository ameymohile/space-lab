// TASK-0031: derived values in the inspector (orbit, climate, star), the compare period column,
// Learn's builder topics and the merge notice. Called from smoke.mjs with its browser, URL and
// step(). The merge reducer is checked in Node. The climate test imports a collision scenario
// and runs it against the real lab.wasm in Chrome.
import "./ts-hooks.mjs";

export async function runDerivedTests({ browser, url, step }) {
  const assert = (ok, message) => {
    if (!ok) throw new Error(message);
  };
  const open = async () => {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      reducedMotion: "reduce",
    });
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    await page.goto(url);
    await page.locator("#play-button:enabled").waitFor({ timeout: 15_000 });
    return { context, page };
  };
  const loadHorizons = async (page) => {
    // HCI-M1b N2: each other starting system is a "Load …" button that opens the dialog.
    await page.getByRole("button", { name: /^Load .*JPL Horizons/ }).click();
    await page.getByRole("dialog").waitFor();
    await page.getByRole("button", { name: "Load and restart" }).click();
    // TASK-0109: the plain label; "Initial state: JPL Horizons …" is in its Help.
    await page.getByText(/^Starts where NASA JPL's data put every body on/).waitFor();
    await page.locator("#play-button:enabled").waitFor();
  };
  const select = async (page, name) => {
    await page.locator(".picker").getByRole("radio", { name, exact: true }).check();
    await page.locator("#body-heading", { hasText: name }).waitFor();
  };
  /** The visible text of one derived fact's value, found by its label. */
  const fact = (page, label) =>
    page
      .locator(".derived .fact")
      .filter({ has: page.locator("dt", { hasText: label }) })
      .locator("dd")
      .first()
      .innerText();
  const firstNumber = (text) => Number(/-?[\d,]+(?:\.\d+)?/.exec(text)?.[0].replaceAll(",", ""));

  await step(
    "TASK-0031: preset 1 Earth shows a ≈ 1.00 au, P ≈ 365 d, T_eq ≈ 255 K, inside",
    async () => {
      const { context, page } = await open();
      try {
        await loadHorizons(page);
        await select(page, "Earth");
        const orbit = page.getByRole("region", { name: "Orbit", exact: true });
        await orbit.waitFor();
        assert(
          (await orbit.getByText("Osculating, simulated").count()) >= 3,
          "orbit values are not tagged osculating",
        );
        assert((await fact(page, "Host")).startsWith("Sun"), `host: ${await fact(page, "Host")}`);
        const a = firstNumber(await fact(page, "Semi-major axis"));
        assert(Math.abs(a - 1.0) < 0.02, `semi-major axis ${a} au`);
        const period = firstNumber(await fact(page, "Orbital period"));
        assert(Math.abs(period - 365.25) < 5, `period ${period} d`);
        const e = firstNumber(await fact(page, "Eccentricity"));
        assert(e >= 0 && e < 0.05, `eccentricity ${e}`);
        const teqText = await fact(page, "Equilibrium temperature");
        const teq = firstNumber(teqText);
        assert(Math.abs(teq - 255) <= 3, `T_eq ${teq} K`);
        assert(/°C/.test(teqText) && /f = 1\/4/.test(teqText), `T_eq assumptions: ${teqText}`);
        assert(/albedo/i.test(teqText) && /greenhouse/i.test(teqText), "T_eq assumptions missing");
        const hz = await fact(page, "Habitable zone");
        assert(hz.startsWith("Inside the conservative habitable zone"), `HZ: ${hz}`);
        assert(/Kopparapu et al\. 2014/.test(hz), "HZ does not cite Kopparapu 2014");
        console.log(`  Earth: a ${a} au, P ${period} d, e ${e}, T_eq ${teq} K`);
      } finally {
        await context.close();
      }
    },
  );

  await step(
    "TASK-0031: the Moon's host is Earth; Venus is too hot; the Sun is observed",
    async () => {
      const { context, page } = await open();
      try {
        await loadHorizons(page);
        await select(page, "Moon");
        const host = await fact(page, "Host");
        assert(host.startsWith("Earth"), `Moon host: ${host}`);
        const moonP = firstNumber(await fact(page, "Orbital period"));
        assert(moonP > 25 && moonP < 30, `Moon period ${moonP} d`);
        await select(page, "Venus");
        const hz = await fact(page, "Habitable zone");
        assert(hz.startsWith("Too hot"), `Venus HZ: ${hz}`);
        await select(page, "Sun");
        const star = page.getByRole("region", { name: "Star", exact: true });
        await star.waitFor();
        assert(
          (await star.getByText("Observed", { exact: true }).count()) === 2,
          "Sun not observed",
        );
        assert(Math.abs(firstNumber(await fact(page, "Luminosity")) - 1) < 1e-3, "Sun L ≠ 1 L☉");
        assert(firstNumber(await fact(page, "Effective temperature")) === 5772, "Sun T_eff");
        assert((await fact(page, "Spectral class")).startsWith("G"), "Sun not class G");
        const hostText = await fact(page, "Host");
        assert(hostText.includes("—") && /dominant/.test(hostText), `Sun host: ${hostText}`);
        assert(/No host/.test(await fact(page, "Orbital period")), "Sun period has no reason");
        assert(
          (await page.getByRole("region", { name: "Climate", exact: true }).count()) === 0,
          "star climate",
        );
      } finally {
        await context.close();
      }
    },
  );

  await step(
    "TASK-0073: a merger outside the luminosity model explains both missing climate values",
    async () => {
      const { context, page } = await open();
      try {
        const star = (kind, x) => ({
          type: "addStar",
          kind,
          positionM: [x, 0, 0],
          velocityMS: [0, 0, 0],
        });
        const massKg = 1.59e32; // Just under 80 solar masses per star.
        const recipe = {
          schema: "space-lab/scenario",
          version: 2,
          name: "Massive merger",
          createdAt: "2026-12-22T00:00:00.000Z",
          appVersion: "test",
          preset: 2,
          view: { selected: "Earth 1" },
          edits: [
            star(3, 0),
            star(3, 1e11),
            { type: "setMass", name: "Star 1", massKg },
            { type: "setMass", name: "Star 2", massKg },
            star(1, 3e13),
            { type: "addBody", template: 2, host: "Star 1", orbitM: 3e12, massKg: null },
          ],
        };
        await page.locator('.library input[type="file"]').setInputFiles({
          name: "merger.json",
          mimeType: "application/json",
          buffer: Buffer.from(JSON.stringify(recipe)),
        });
        await page.getByRole("button", { name: "Load Massive merger" }).click();
        await page.locator("#body-heading", { hasText: "Earth 1" }).waitFor();
        const before = await fact(page, "Equilibrium temperature");
        assert(firstNumber(before) > 2000, `before merger: ${before}`);
        await page.locator("#play-button").click();
        await page
          .locator(".picker")
          .getByRole("radio", { name: "Star 2" })
          .waitFor({ state: "detached" });
        for (const label of ["Equilibrium temperature", "Habitable zone"]) {
          const text = await fact(page, label);
          assert(
            text.includes("Unknown: a star here is outside the luminosity model"),
            `${label}: ${text}`,
          );
        }
      } finally {
        await context.close();
      }
    },
  );

  await step("TASK-0031: compare table period column sorts; Learn has builder topics", async () => {
    const { context, page } = await open();
    try {
      await loadHorizons(page);
      await page.getByText("Compare all bodies", { exact: true }).click();
      const table = page.getByRole("table", { name: /bodies side by side/i });
      const sort = table.getByRole("button", { name: /^Orbital period/ });
      await sort.click();
      const th = table.locator("thead th").filter({ hasText: /^Orbital period/ });
      assert((await th.getAttribute("aria-sort")) === "descending", "period not descending");
      const names = await table.locator("tbody tr th").allInnerTexts();
      assert(names[0] === "Pluto", `longest period: ${names[0]}`);
      assert(names.at(-1) === "Sun", `Sun (no period) not last: ${names.at(-1)}`);
      const earth = table
        .locator("tbody tr")
        .filter({ hasText: /^Earth/ })
        .locator("td")
        .nth(3);
      assert(Math.abs(firstNumber(await earth.innerText()) - 365.25) < 5, "Earth period cell");

      const learn = page.locator(".learn");
      // HCI-M1b N8: the topic list is folded under "More topics (n)".
      await learn.getByText(/^More topics \(\d+\)$/).click();
      for (const topic of ["Habitable zone", "Equilibrium temperature", "Collisions and merging"])
        assert(
          (await learn.getByRole("button", { name: topic, exact: true }).count()) === 1,
          `no Learn topic ${topic}`,
        );
      await learn.getByRole("button", { name: "Habitable zone", exact: true }).click();
      await page.getByRole("heading", { name: "Learn: Habitable zone" }).waitFor();
      assert((await learn.getByRole("link", { name: /Kopparapu/ }).count()) === 1, "no citation");
    } finally {
      await context.close();
    }
  });

  await step(
    "TASK-0031: merge reducer keeps a notice, announces once, clears on dismiss",
    async () => {
      const { reducer, initialState } = await import("../../apps/web/src/ui/useSim.ts");
      const merges = [{ survivor: "Earth", absorbed: "Moon", timeS: 86_400 * 12 }];
      let s = reducer(initialState, { type: "event", event: { type: "merged", merges } });
      assert(s.merges.list.length === 1 && s.merges.seq === 1, "merge not kept");
      assert(
        s.announcement.text === "By day 12.0: the Moon hit Earth and merged into it.",
        s.announcement.text,
      );
      const seq = s.announcement.seq;
      s = reducer(s, { type: "event", event: { type: "merged", merges: [] } });
      assert(s.announcement.seq === seq && s.merges.seq === 1, "empty merge event changed state");
      s = reducer(s, { type: "dismissMerges" });
      assert(s.merges.list.length === 0 && s.announcement.seq === seq, "dismiss failed");
    },
  );
}
