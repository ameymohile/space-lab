// Builder flow (TASK-0030). Called from smoke.mjs with its browser, URL and step().
// Empty space → Play refusal → add a Sun-like star → super-Earth by the form alternative →
// a second planet by a canvas click → play → the derived period shows → reset.
const RECORD = () => {
  window.__sent = [];
  window.Worker = class extends Worker {
    postMessage(cmd) {
      window.__sent.push(cmd);
      super.postMessage(cmd);
    }
  };
};

export async function runBuilderTests({ browser, url, step }) {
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
  const live = () => page.locator('[aria-live="polite"].sr-only').innerText();
  const waitLive = (pattern) =>
    page.waitForFunction(
      (src) =>
        [...document.querySelectorAll('.sr-only[aria-live="polite"]')].some((n) =>
          new RegExp(src).test(n.textContent ?? ""),
        ),
      pattern.source,
    );
  const focused = () => page.evaluate(() => document.activeElement?.id ?? "");
  const sent = (type) => page.evaluate((t) => window.__sent.filter((c) => c.type === t), type);

  try {
    let ok = await step("builder: Empty space shows the guided start", async () => {
      await page.goto(url);
      await page.locator("#play-button:enabled").waitFor({ timeout: 15_000 });
      await page.getByRole("button", { name: "Load Empty space…" }).click();
      await button("Load and restart").click();
      await page.getByRole("heading", { name: "Empty space", level: 2 }).waitFor();
      await page.getByRole("heading", { name: "Start with a star" }).waitFor();
      assert((await button(/^Add a star/).count()) === 1, "one primary Add a star action");
    });

    ok &&= await step("builder: Play with no bodies shows the friendly refusal", async () => {
      await page.locator("#play-button").click();
      await page.getByRole("heading", { name: "Add another body to run" }).waitFor();
      assert(
        (await page.getByRole("heading", { name: /^Run halted/ }).count()) === 0,
        "the generic halt panel is shown for a Play refusal",
      );
    });

    ok &&= await step("builder: add a Sun-like star by the form; focus on its radio", async () => {
      await button("Add a star…").first().click();
      const sunLike = page.getByRole("radio", { name: /Sun-like star/ });
      assert(await sunLike.isChecked(), "Sun-like star is not the default kind");
      await button(/^Add Sun-like star at these coordinates/).click();
      await page.locator("#body-Star-1:focus").waitFor();
      assert(await page.locator("#body-Star-1").isChecked(), "Star 1 is not selected");
      await waitLive(/Star 1 added/);
      assert(
        (await page.getByRole("heading", { name: "Add another body to run" }).count()) === 0,
        "the refusal stays after a successful edit",
      );
    });

    ok &&= await step("builder: place a super-Earth with the form alternative", async () => {
      await button("Add a planet, moon or small body…").click();
      const body = page.getByLabel("Body", { exact: true });
      assert((await body.locator("option:checked").innerText()) === "Super-Earth", "default");
      assert(
        (
          await page.getByLabel("Orbits", { exact: true }).locator("option:checked").innerText()
        ).startsWith("Star 1"),
        "host does not default to the selected star",
      );
      await page.getByLabel(/^Circular orbit radius in au/).fill("1");
      await button("Place on circular orbit at 1 au").click();
      await page.locator("#body-Super-Earth-1:focus").waitFor();
      await waitLive(/Super-Earth 1 added/);
      const add = (await sent("addBody")).at(-1);
      assert(add?.host === 0 && Math.abs(add.orbitM / 1.495978707e11 - 1) < 1e-9, "addBody");
      assert(add.massKg === null, `untouched default mass should send null, got ${add.massKg}`);
    });

    ok &&= await step("builder: place a second planet by a canvas click", async () => {
      await button("Add a planet, moon or small body…").click();
      await page.getByLabel("Body", { exact: true }).selectOption({ label: "Mini-Neptune" });
      await page.getByLabel("Orbits", { exact: true }).selectOption({ label: "Star 1 (star)" });
      await button("Place in view instead…").click();
      await page.getByRole("region", { name: "Place Mini-Neptune" }).waitFor();
      await page.getByText(/^Placing Mini-Neptune in the view/).waitFor();
      const overlay = page.locator(".viewport-frame canvas").nth(1);
      const box = await overlay.boundingBox();
      assert(box, "no view canvas");
      // Left of the star, away from the super-Earth: a click places on a circular orbit.
      await page.mouse.click(box.x + box.width * 0.3, box.y + box.height * 0.5);
      await page.locator("#body-Mini-Neptune-1:focus").waitFor();
      await waitLive(/Mini-Neptune 1 placed .* au from Star 1/);
      const add = (await sent("addBody")).at(-1);
      const set = (await sent("setState")).at(-1);
      assert(add?.template !== undefined && add.host === 0, "no addBody for the placement");
      assert(set?.index === 2, `setState should target the new body (index 2), got ${set?.index}`);
      // orbitM is |r - r_host| from the snapshot; the announcement reports the same distance.
      const said = /placed ([\d.]+) au from Star 1/.exec(await live());
      assert(said, "placement outcome not announced");
      const au = add.orbitM / 1.495978707e11;
      assert(Math.abs(Number(said[1]) - au) / au < 0.01, `orbitM ${au} au vs said ${said[1]}`);
      assert(
        (await page.getByRole("region", { name: "Place Mini-Neptune" }).count()) === 0,
        "placement panel left open",
      );
    });

    ok &&= await step("builder: play, the derived period shows, then pause", async () => {
      await page.locator("#play-button").click();
      await button(/^\W*pause$/i).waitFor();
      await page.waitForTimeout(600);
      await button(/^\W*pause$/i).click();
      await button(/^\W*play$/i).waitFor();
      const text = await page.locator(".build-built").innerText();
      const m = /Super-Earth 1\s+orbits Star 1, a ([\d.]+) au, period ([\d,.]+) days/.exec(text);
      assert(m, `no derived period for Super-Earth 1: ${text}`);
      const period = Number(m[2].replaceAll(",", ""));
      // A 1 au circular orbit about a ~1 solar-mass star: about one year.
      assert(period > 250 && period < 500, `period ${period} d is not about a year`);
      console.log(`  Super-Earth 1: a ${m[1]} au, period ${period} d`);
    });

    ok &&= await step("builder: reset returns to empty space", async () => {
      await button("Reset to the starting system…").first().click();
      await button("Reset and restart").click();
      await page.getByRole("heading", { name: "Start with a star" }).waitFor();
      await waitLive(/Starting system restored/);
    });

    await step("builder: Escape cancels a placement and returns focus", async () => {
      if (!ok) throw new Error("skipped: an earlier builder step failed");
      await button("Add a star…").first().click();
      await button("Place in view…").click();
      await page.getByRole("region", { name: "Place Sun-like star" }).waitFor();
      await page.keyboard.press("Escape");
      await page
        .getByRole("region", { name: "Place Sun-like star" })
        .waitFor({ state: "detached" });
      assert((await focused()) === "build-star-place", `focus on ${await focused()}`);
      assert((await sent("addStar")).length === 1, "a cancelled placement sent addStar");
      assert(/cancelled/i.test(await live()), "cancel not announced");
    });

    await step(
      "builder: a binary warns about a wide S-type orbit and announces an escape (TASK-0103 M2)",
      async () => {
        if (!ok) throw new Error("skipped: an earlier builder step failed");
        // The star form is still open from the Escape step.
        await button(/^Add Sun-like star at these coordinates/).click();
        await waitLive(/Star 1 added/);
        await button("Add a companion star…").click();
        await page.getByRole("radio", { name: /Sun-like star/ }).check();
        await page.getByLabel("Separation in au").fill("1");
        await button("Add companion and restart").click();
        await waitLive(/Star 2/);
        await button("Add a planet, moon or small body…").click();
        await page.getByLabel("Body", { exact: true }).selectOption({ label: "Earth" });
        await page.getByLabel("Orbits", { exact: true }).selectOption({ label: "Star 1 (star)" });
        const orbit = page.getByLabel(/^Circular orbit radius in au/);
        await orbit.fill("0.2");
        assert((await page.locator(".build-warning").count()) === 0, "warning at 0.2 au");
        await orbit.fill("1");
        const warning = page.locator(".build-warning");
        await warning.waitFor();
        const text = await warning.innerText();
        assert(/^Warning: Star 2 is 1 au from Star 1\./.test(text), `warning: ${text}`);
        assert(/about a third/.test(text) && /Holman & Wiegert 1999/.test(text), text);
        // Read with the field: the hint is part of its description.
        const described = await orbit.getAttribute("aria-describedby");
        const hintId = await warning.evaluate((el) => el.closest("[id]")?.id ?? "");
        assert(
          described?.split(" ").includes(hintId),
          `aria-describedby ${described} lacks ${hintId}`,
        );
        await button("Place on circular orbit at 1 au").click();
        await waitLive(/Earth 1 added/);
        // A real engine scan puts this escape at about 40 simulated days.
        await page
          .getByRole("group", { name: /^Rate, simulated time per real second/ })
          .getByRole("radio", { name: /^20 days\/s/ })
          .check();
        await page.locator("#play-button").click();
        await page.waitForFunction(
          () =>
            [...document.querySelectorAll('.sr-only[aria-live="polite"]')].some((n) =>
              /Earth 1 is no longer bound to any star/.test(n.textContent ?? ""),
            ),
          null,
          { timeout: 20_000 },
        );
        await button(/^\W*pause$/i).click();
      },
    );

    await step(
      "builder: a body placed around both stars of a binary; one Undo removes it (TASK-0103 M2, TASK-0106)",
      async () => {
        await page.goto(url);
        await page.locator("#play-button:enabled").waitFor({ timeout: 15_000 });
        await page.getByRole("button", { name: "Load Empty space…" }).click();
        await button("Load and restart").click();
        await page.getByRole("heading", { name: "Start with a star" }).waitFor();
        await button(/^Add a star/)
          .first()
          .click();
        await button(/^Add Sun-like star at these coordinates/).click();
        await waitLive(/Star 1 added/);
        await button("Add a companion star…").click();
        await page.getByRole("radio", { name: /Sun-like star/ }).check();
        await page.getByLabel("Separation in au").fill("1");
        await button("Add companion and restart").click();
        await waitLive(/Star 2/);
        await button("Add a planet, moon or small body…").click();
        await page.getByLabel("Body", { exact: true }).selectOption({ label: "Earth" });
        const host = page.getByLabel("Orbits", { exact: true });
        const options = await host.locator("option").allInnerTexts();
        assert(
          options.includes("Both stars (circumbinary)"),
          `no circumbinary host: ${options.join(" | ")}`,
        );
        await host.selectOption({ label: "Both stars (circumbinary)" });
        const orbit = page.getByLabel(/^Circular orbit radius in au/);
        assert((await orbit.inputValue()) === "4", `default ${await orbit.inputValue()} au`);
        await button(/^Place on circular orbit at 4 au/).click();
        await waitLive(/Earth 1 placed on a circular orbit 4 au from the centre of mass of Star 1/);
        await page.locator("#body-Earth-1").waitFor();
        const undo = page.locator("#undo-button");
        const undoLabel = async () => (await undo.innerText()).replace(/\s+/g, " ").trim();
        const label = await undoLabel();
        assert(/\bUndo place Earth 1$/.test(label), `Undo label: ${label}`);
        await undo.click();
        await page.locator("#body-Earth-1").waitFor({ state: "detached" });
        await page.locator("#body-Star-2").waitFor();
        assert(
          !/Undo place Earth 1$/.test(await undoLabel()),
          "placement needed more than one Undo",
        );
      },
    );

    await step(
      "builder: a circumbinary body names both stars as host, with barycentric a, period and distance (TASK-0110)",
      async () => {
        // Same system as the step above, still on the page after its Undo: place again.
        await button("Add a planet, moon or small body…").click();
        await page.getByLabel("Body", { exact: true }).selectOption({ label: "Earth" });
        await page
          .getByLabel("Orbits", { exact: true })
          .selectOption({ label: "Both stars (circumbinary)" });
        await button(/^Place on circular orbit at 4 au/).click();
        await waitLive(/Earth 1 placed on a circular orbit 4 au from the centre of mass/);
        await page.locator("#body-Earth-1").waitFor();
        // "Bodies you added": the pair, a ≈ 4 au and P ≈ √(4³/2) yr ≈ 2,066 d, not 6 au / 5,389 d.
        const built = page.locator(".build-built li", { hasText: "Earth 1" });
        await built.waitFor();
        const line = (await built.innerText()).replace(/\s+/g, " ");
        const m =
          /orbits Star 1 and Star 2 \(both stars\), a ([\d.]+) au, period ([\d,.]+) days/.exec(
            line,
          );
        assert(m, `built list: ${line}`);
        const a = Number(m[1]);
        const days = Number(m[2].replace(/,/g, ""));
        assert(Math.abs(a - 4) < 0.01, `a ${a} au`);
        assert(Math.abs(days - 2066) < 15, `period ${days} days`);
        // Readout: host and distance follow the pair.
        await page.locator("#body-Earth-1").check();
        await page.locator("#body-heading", { hasText: "Earth 1" }).waitFor();
        const host = page.locator(".fact", { has: page.locator("dt", { hasText: /^Host/ }) });
        const hostText = await host.first().innerText();
        assert(/Star 1 and Star 2 \(both stars\)/.test(hostText), `host: ${hostText}`);
        const dist = page.locator("dl.facts .fact", {
          has: page.locator("dt", { hasText: "Distance from Star 1 and Star 2 (both stars) now" }),
        });
        const distText = (await dist.first().innerText()).replace(/\s+/g, " ");
        const au = Number(/([\d.]+) AU/.exec(distText)?.[1]);
        assert(Math.abs(au - 4) < 0.01, `distance: ${distText}`);
        assert(/from their centre of mass/.test(distText), `distance note: ${distText}`);
        const period = await page
          .locator(".fact", { has: page.locator("dt", { hasText: /^Orbital period/ }) })
          .first()
          .innerText();
        assert(/around Star 1 and Star 2 \(both stars\)/.test(period), `period: ${period}`);
        // Compare: the same barycentric distance and reference.
        await page.getByText("Compare all bodies", { exact: true }).click();
        const table = page.getByRole("table", { name: /bodies side by side/i });
        await table.waitFor({ state: "visible" });
        const cells = await table
          .locator("tbody tr", { has: page.getByRole("button", { name: /^Earth 1\b/ }) })
          .locator("td")
          .allInnerTexts();
        const joined = cells.join(" | ");
        assert(/\b4\.00\d\b/.test(joined), `compare row: ${joined}`);
        assert(/Star 1 and Star 2 \(both stars\)/.test(joined), `compare reference: ${joined}`);
      },
    );

    await step("builder: no console errors", async () => {
      assert(errors.length === 0, errors.join(" | "));
    });
  } finally {
    await context.close();
  }
}
