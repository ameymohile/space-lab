// TASK-0101 readout identity (WALKTHROUGH-0100 H1, H2, M7, L5). Called from compare.mjs with the
// smoke browser, URL and step().
// - H1: bodies made with Build get their own radius and orbit text, never Nova's; masses use a
//   fixed Earth-mass unit (no body named "Earth" needed) and stars show M☉; the Nova panel does
//   not claim a Nova that is not there.
// - H2: "Distance from …" measures from the top of the body's host chain and names it, in the
//   inspector and in Compare, including after "Replace the Sun with a black hole".
// - M7: after a merge the energy drift says that it includes the merge.

/** Keeps the worker's message handler and the newest snapshot event, to stage a merge. */
const INSTRUMENT = () => {
  window.__last = null;
  window.Worker = class extends Worker {
    set onmessage(fn) {
      window.__deliver = (data) => fn(new MessageEvent("message", { data }));
      super.onmessage = (e) => {
        if (e.data?.type === "snapshot") window.__last = e.data;
        fn(e);
      };
    }
  };
};

export async function runReadoutTests({ browser, url, step }) {
  const open = async () => {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      reducedMotion: "reduce",
    });
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    const errors = [];
    page.on("pageerror", (err) => errors.push(err.message));
    page.on("console", (msg) => msg.type() === "error" && errors.push(msg.text()));
    await page.addInitScript(INSTRUMENT);
    await page.goto(url);
    await page.locator("#play-button:enabled").waitFor({ timeout: 15_000 });
    return { context, page, errors };
  };
  const assert = (ok, message) => {
    if (!ok) throw new Error(message);
  };
  const button = (page, name) => page.getByRole("button", { name });
  /** The inspector's text facts (the Readout list, which alone has a Position row). */
  const readout = (page) => page.locator("dl.facts", { hasText: "Position" }).first().innerText();
  const fact = async (page, label) => {
    const dt = page
      .locator("dl.facts", { hasText: "Position" })
      .first()
      .locator(".fact", {
        has: page.locator("dt", { hasText: label }),
      });
    return (await dt.count()) === 0 ? null : dt.first().innerText();
  };
  /** As App's radioId: the picker radio of a body. */
  const radioId = (name) => `body-${name.replace(/\W+/g, "-")}`;
  const select = async (page, name) => {
    await page.locator(`#${radioId(name)}`).check();
    await page.locator("#body-heading", { hasText: name }).waitFor();
  };
  const table = (page) => page.getByRole("table", { name: /bodies side by side/i });
  const openTable = async (page) => {
    await page.getByText("Compare all bodies", { exact: true }).click();
    await table(page).waitFor({ state: "visible" });
  };
  const row = (page, name) =>
    table(page)
      .locator("tbody tr", { has: page.getByRole("button", { name: new RegExp(`^${name}\\b`) }) })
      .locator("td")
      .allInnerTexts();

  await step("readout H1/H2/L5: builder star and Earth get their own text and units", async () => {
    const { context, page, errors } = await open();
    try {
      await button(page, "Load Empty space…").click();
      await button(page, "Load and restart").click();
      await page.getByRole("heading", { name: "Start with a star" }).waitFor();
      await button(page, "Add a star…").first().click();
      await button(page, /^Add Sun-like star at these coordinates/).click();
      await page.locator("#body-Star-1:focus").waitFor();
      await button(page, "Add a planet, moon or small body…").click();
      await page.getByLabel("Body", { exact: true }).selectOption({ label: "Earth" });
      await page.getByLabel(/^Circular orbit radius in au/).fill("1");
      await button(page, "Place on circular orbit at 1 au").click();
      await page.locator("#body-Earth-1:focus").waitFor();

      // Earth 1: catalog template, Earth-mass unit from the constant, distance from Star 1.
      await select(page, "Earth 1");
      const earth = await readout(page);
      assert(!/Nova/.test(earth), `Earth 1's readout mentions Nova: ${earth}`);
      const mass = await fact(page, "Mass");
      assert(/\b1\.000 Earth masses/.test(mass), `Earth 1 mass: ${mass}`);
      const radius = await fact(page, "Radius");
      assert(/Earth's catalog radius/.test(radius), `Earth 1 radius: ${radius}`);
      assert(/added with Build/.test(earth), `Earth 1 orbit source: ${earth}`);
      const now = await fact(page, "Distance from Star 1 now");
      assert(now && /1\.0\d{3}\s*AU/.test(now), `Earth 1 distance from Star 1: ${now}`);
      // TASK-0106: the narrow-layout selection line beside the clock names the same reference
      // (hidden at this width, so read its text content).
      const line = await page.locator(".transport-selection").textContent();
      assert(/1\.0\d\d AU from Star 1/.test(line ?? ""), `selection line: ${line}`);

      // Star 1: the dominant body. Solar masses, star-model radius, no distance rows.
      await select(page, "Star 1");
      const star = await readout(page);
      assert(!/Nova/.test(star), `Star 1's readout mentions Nova: ${star}`);
      assert(
        /1\.000 M☉/.test(await fact(page, "Mass")),
        `Star 1 mass: ${await fact(page, "Mass")}`,
      );
      assert(/Tout et al\. 1996/.test(await fact(page, "Radius")), "Star 1 radius source");
      assert(
        !/Distance from [^|]* now/.test(star.replaceAll("\n", " | ")),
        `Star 1 has a distance row: ${star.replaceAll("\n", " | ")}`,
      );
      assert(!/Starting orbit radius/.test(star), `Star 1 has an orbit row: ${star}`);

      // Nova panel: no phantom Nova and no "one added planet" claim.
      const nova = await page.locator("#add-planet").innerText();
      assert(!/Nova is already in the system/.test(nova), `phantom Nova: ${nova}`);
      assert(!/keeps to one added planet/.test(nova), "one-added-planet sentence");
      assert(/added with Build/.test(nova), `Nova panel does not explain Build: ${nova}`);

      // Compare: distance header names Star 1; masses are filled, in M☉ and M⊕.
      await openTable(page);
      const headers = await table(page).locator('thead th[scope="col"]').allInnerTexts();
      assert(
        headers.some((h) => /Distance from Star 1/.test(h)),
        `headers: ${headers.join(" | ")}`,
      );
      const earthRow = await row(page, "Earth 1");
      const starRow = await row(page, "Star 1");
      assert(/^1\.0\d\d$/.test(earthRow[0]), `Earth 1 distance cell ${earthRow[0]}`);
      assert(/1\.000\s*M⊕/.test(earthRow[2]), `Earth 1 mass cell ${earthRow[2]}`);
      assert(/1\.000\s*M☉/.test(starRow[2]), `Star 1 mass cell ${starRow[2]}`);
      assert(errors.length === 0, errors.join(" | "));
    } finally {
      await context.close();
    }
  });

  await step(
    "readout H2: after the black-hole swap, distances are from Sun (black hole)",
    async () => {
      const { context, page, errors } = await open();
      try {
        const card = page.locator("details.experiment", {
          hasText: "Replace the Sun with a black hole",
        });
        await card.locator("summary").click();
        await card.getByRole("radio").first().check();
        await card.getByRole("button", { name: "Run experiment" }).click();
        await card.getByRole("heading", { name: "What happened" }).waitFor();
        await page.locator(`#${radioId("Sun (black hole)")}`).waitFor();
        await select(page, "Earth");
        const now = await fact(page, "Distance from Sun (black hole) now");
        assert(now && /0\.9\d{3}\s*AU|1\.0\d{3}\s*AU/.test(now), `Earth distance: ${now}`);
        await openTable(page);
        const headers = await table(page).locator('thead th[scope="col"]').allInnerTexts();
        assert(
          headers.some((h) => /Distance from Sun \(black hole\)/.test(h)),
          `headers: ${headers.join(" | ")}`,
        );
        const earthRow = await row(page, "Earth");
        assert(/^(0\.9|1\.0)\d\d$/.test(earthRow[0]), `Earth distance cell ${earthRow[0]}`);
        assert(errors.length === 0, errors.join(" | "));
      } finally {
        await context.close();
      }
    },
  );

  await step(
    "readout (TASK-0106): Select Nova picks Nova, not an earlier generated body",
    async () => {
      const { context, page, errors } = await open();
      try {
        await page.getByLabel(/Orbit radius in AU/).fill("1.3");
        await page.getByLabel(/Mass in Earth masses/).fill("2");
        await button(page, /Add Nova and restart/).click();
        await page.locator(`#${radioId("Nova")}`).waitFor();
        await page.waitForFunction(() =>
          window.__last?.snapshot?.bodies?.some((b) => b.name === "Nova"),
        );
        // Stage a Build body listed before Nova (the engine's add rules prevent this today; the
        // lookup must not rely on that order).
        await page.evaluate(() => {
          const e = structuredClone(window.__last);
          const bodies = e.snapshot.bodies;
          const nova = bodies.find((b) => b.name === "Nova");
          const built = { ...nova, name: "Earth 1", originId: 3 };
          const rest = bodies.filter((b) => b !== nova);
          window.__deliver({
            ...e,
            snapshot: {
              ...e.snapshot,
              bodies: [...rest.slice(0, 3), built, ...rest.slice(3), nova],
            },
          });
        });
        await page.locator(`#${radioId("Earth 1")}`).waitFor();
        await select(page, "Mercury");
        await button(page, "Select Nova").click();
        await page.locator("#body-heading", { hasText: "Nova" }).waitFor();
        assert(errors.length === 0, errors.join(" | "));
      } finally {
        await context.close();
      }
    },
  );

  await step("readout M7: energy drift after a merge says it includes the merge", async () => {
    const { context, page, errors } = await open();
    try {
      const diag = page.locator("details.diagnostics");
      await diag.locator("summary").click();
      assert(!/merge/i.test(await diag.innerText()), "merge note before any merge");
      await page.waitForFunction(() => window.__last !== null);
      // Stage what the worker posts after a contact merge: one body fewer, later in the run.
      await page.evaluate(() => {
        const e = structuredClone(window.__last);
        const s = e.snapshot;
        window.__deliver({
          ...e,
          snapshot: { ...s, elapsedS: s.elapsedS + 42.9 * 86_400, bodies: s.bodies.slice(0, -1) },
        });
      });
      await diag.getByText(/Includes a merge by day 42\.9/).waitFor();
      const text = await diag.innerText();
      assert(/measured from day 0/i.test(text), `drift baseline not stated: ${text}`);
      assert(/Collisions and merging/.test(text), `no pointer to Learn: ${text}`);
      // A restart at day 0 starts a new run, with no merge in it.
      await page.evaluate(() => {
        const e = structuredClone(window.__last);
        window.__deliver({ ...e, snapshot: { ...e.snapshot, elapsedS: 0 } });
      });
      await diag.getByText(/Includes a merge/).waitFor({ state: "detached" });
      assert(errors.length === 0, errors.join(" | "));
    } finally {
      await context.close();
    }
  });
}
