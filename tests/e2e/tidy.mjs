// TASK-0063: the view's Center control names what the plate is actually centred on (the frame
// origin of scene/scale.ts originOf: the heaviest star or black hole, else body 0, else the
// coordinate origin). Called from smoke.mjs with its browser, URL and step(), in Chrome
// against the real lab.wasm. Checks the button text and the follow legend against the newest
// worker snapshot, never only against a hard-coded name.
const RECORD = () => {
  window.__snapshot = null;
  window.Worker = class extends Worker {
    constructor(...args) {
      super(...args);
      this.addEventListener("message", (e) => {
        if (e.data?.type === "snapshot") window.__snapshot = e.data.snapshot;
      });
    }
  };
};

export async function runTidyTests({ browser, url, step }) {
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
  await page.addInitScript(RECORD);
  const button = (name) => page.getByRole("button", { name });
  const view = () => page.locator('fieldset[aria-label="View"]');
  const centreButton = () => view().getByRole("button").first();
  /** Waits until the Center button reads `name`, then checks the follow legend says the same. */
  const centredOn = async (name) => {
    await page.waitForFunction(
      (n) =>
        document.querySelector('fieldset[aria-label="View"] button')?.textContent?.trim() === n,
      name,
    );
    const label = await view().locator(".option-label").innerText();
    assert(label.trim() === "Center", `option label "${label}"`);
    // "Selected" follows the selected body; with the origin selected (or nothing drawable) it
    // falls back to the origin, and the legend names the origin the same way.
    await view().getByRole("button", { name: "Selected", exact: true }).click();
    // TASK-0109: on a later visit the legend starts collapsed; open it to read the frame line.
    const legendToggle = page.getByRole("button", { name: "Legend", exact: true });
    if ((await legendToggle.getAttribute("aria-expanded")) === "false") await legendToggle.click();
    const item = page.getByRole("list", { name: "View legend" }).getByText(/^Centered on /);
    await item.waitFor();
    const said = /^Centered on (.+?)( \(select another body to follow it\))?$/.exec(
      (await item.innerText()).trim(),
    );
    assert(said, `legend "${await item.innerText()}"`);
    assert(said[2] ? said[1] === name : said[1] !== name, `legend "${said[0]}" vs "${name}"`);
    if (name === "Origin" || name === "Star 1") assert(said[2], `no fallback: "${said[0]}"`);
    await centreButton().click();
    assert((await centreButton().getAttribute("aria-pressed")) === "true", "origin not pressed");
  };
  /** The frame origin of the newest snapshot, by the same rule as scene/scale.ts originOf. */
  const snapshotOrigin = () =>
    page.evaluate(() => {
      const bodies = window.__snapshot?.bodies ?? [];
      let best = 0;
      let mass = -1;
      bodies.forEach((b, i) => {
        const primary = b.kind ? b.kind === "star" || b.kind === "blackHole" : i === 0;
        if (!primary || !b.positionM.every(Number.isFinite)) return;
        const m = Number.isFinite(b.massKg) ? b.massKg : 0;
        if (m > mass) [best, mass] = [i, m];
      });
      return bodies[best] ? { name: bodies[best].name, kind: bodies[best].kind } : null;
    });

  try {
    const solar = await step(
      "TASK-0063: Center names the Sun in the solar system preset",
      async () => {
        await page.goto(url);
        await page.locator("#play-button:enabled").waitFor({ timeout: 15_000 });
        await centredOn("Sun");
        const origin = await snapshotOrigin();
        assert(origin?.name === "Sun", `snapshot origin ${JSON.stringify(origin)}`);
      },
    );

    if (solar)
      await step("TASK-0063: Empty space centres on the origin, then on a new star", async () => {
        await button("Load Empty space…").click();
        await button("Load and restart").click();
        await page.getByRole("heading", { name: "Start with a star" }).waitFor();
        assert((await snapshotOrigin()) === null, "Empty space has bodies");
        await centredOn("Origin");
        await button("Add a star…").first().click();
        await button(/^Add Sun-like star at these coordinates/).click();
        await page.locator("#body-Star-1:focus").waitFor();
        const origin = await snapshotOrigin();
        assert(origin?.name === "Star 1" && origin.kind === "star", JSON.stringify(origin));
        await centredOn("Star 1");
        assert(
          !(await view().innerText()).includes("Sun"),
          `View controls still name the Sun: "${await view().innerText()}"`,
        );
      });

    await step("TASK-0063: the black-hole swap centres on Sun (black hole)", async () => {
      await page.goto(url);
      await page.locator("#play-button:enabled").waitFor({ timeout: 15_000 });
      const card = page
        .locator('section[aria-labelledby="experiments-h"] details.experiment')
        .filter({ hasText: "Replace the Sun with a black hole" });
      await card.locator("summary").click();
      await card.getByRole("radio").first().check();
      await card.getByRole("button", { name: "Run experiment" }).click();
      await card.getByRole("heading", { name: "What happened" }).waitFor();
      await page.waitForFunction(() => window.__snapshot?.bodies[0]?.kind === "blackHole");
      const origin = await snapshotOrigin();
      assert(
        origin?.name === "Sun (black hole)" && origin.kind === "blackHole",
        `snapshot origin ${JSON.stringify(origin)}`,
      );
      await centredOn("Sun (black hole)");
    });

    await step("TASK-0063: no console errors on the Center checks", async () => {
      assert(errors.length === 0, errors.join(" | "));
    });
  } finally {
    await context.close();
  }
}
