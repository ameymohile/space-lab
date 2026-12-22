// TASK-0062: panel render cost, page scroll and focus after an experiment. Called from smoke.mjs
// with its browser, URL and step().
// - While the run plays, no snapshot re-renders the inspector's, the mode bar's, the rate
//   control's or the view's overlay inputs (React re-sets the name and type attributes of every
//   input it re-renders, so a re-render shows as attribute mutations). TASK-0066 added the view.
// - At 1440x900 the document does not scroll; the inspector scrolls inside itself.
// - An experiment that cancels a placement moves focus to its result heading, and the
//   announcement still says the placement was cancelled.

export async function runUiPerfTests({ browser, url, step }) {
  const open = async (viewport = { width: 1440, height: 900 }) => {
    const context = await browser.newContext({ viewport, reducedMotion: "reduce" });
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    const errors = [];
    page.on("pageerror", (err) => errors.push(err.message));
    page.on("console", (msg) => msg.type() === "error" && errors.push(msg.text()));
    await page.goto(url);
    await page.locator("#play-button:enabled").waitFor({ timeout: 15_000 });
    return { context, page, errors };
  };
  const button = (page, name) => page.getByRole("button", { name });
  const assert = (ok, message) => {
    if (!ok) throw new Error(message);
  };

  await step(
    "TASK-0062/0066: playing re-renders no inspector, mode bar, rate or view inputs",
    async () => {
      const { context, page, errors } = await open();
      try {
        await page.getByText("60 days/s", { exact: true }).click();
        await page.locator("#play-button").click();
        await button(page, /^\W*pause$/i).waitFor();
        await page.waitForTimeout(500);
        const result = await page.evaluate(async () => {
          const counts = {};
          let snapshots = 0;
          const clock = document.querySelector(".clock-days .num");
          const viewInputs = document.querySelectorAll(".viewport-frame input").length;
          const mo = new MutationObserver((records) => {
            for (const r of records) {
              if (r.target === clock || r.target.parentNode === clock) snapshots++;
              const el = r.target;
              if (r.type !== "attributes" || el.tagName !== "INPUT") continue;
              const where = el.closest("section, fieldset, .modebar")?.className ?? "?";
              const key = `${where} ${r.attributeName}`;
              counts[key] = (counts[key] ?? 0) + 1;
            }
          });
          mo.observe(document.body, {
            subtree: true,
            attributes: true,
            childList: true,
            characterData: true,
          });
          await new Promise((r) => setTimeout(r, 2000));
          mo.disconnect();
          return { counts, snapshots, viewInputs };
        });
        assert(result.snapshots >= 10, `only ${result.snapshots} clock updates in 2 s of play`);
        assert(result.viewInputs >= 3, `only ${result.viewInputs} view overlay inputs observed`);
        assert(
          Object.keys(result.counts).length === 0,
          `inputs re-rendered while playing: ${JSON.stringify(result.counts)}`,
        );
        assert(errors.length === 0, errors.join(" | "));
      } finally {
        await context.close();
      }
    },
  );

  await step("TASK-0062: at 1440x900 only the inspector scrolls, not the page", async () => {
    const { context, page, errors } = await open();
    try {
      const sizes = () =>
        page.evaluate(() => {
          const inspector = document.querySelector(".inspector");
          return {
            page: document.documentElement.scrollHeight,
            window: window.innerHeight,
            inspector: inspector.scrollHeight,
            inspectorBox: inspector.clientHeight,
            pageScroll: window.scrollY,
          };
        });
      const before = await sizes();
      assert(before.page <= before.window, `the page scrolls: ${JSON.stringify(before)}`);
      assert(before.inspector > before.inspectorBox, "the inspector has nothing to scroll");
      // The section index still moves focus and the inspector's own scroll (HCI-M1b N8).
      await page
        .getByRole("navigation", { name: "Inspector sections" })
        .getByRole("link", { name: "Sound" })
        .click();
      await page.waitForFunction(() => document.activeElement?.id === "sound-heading");
      const after = await sizes();
      const top = await page.evaluate(() => {
        const heading = document.getElementById("sound-heading").getBoundingClientRect();
        return { top: heading.top, bottom: heading.bottom };
      });
      assert(after.pageScroll === 0, `the page scrolled to ${after.pageScroll}`);
      assert(
        top.top >= 0 && top.bottom <= after.window,
        `Sound heading off screen: ${JSON.stringify(top)}`,
      );
      assert(errors.length === 0, errors.join(" | "));
    } finally {
      await context.close();
    }
  });

  await step("TASK-0062: an experiment that cancels a placement focuses its result", async () => {
    const { context, page, errors } = await open();
    try {
      await button(page, "Add a planet, moon or small body…").click();
      await page.getByLabel("Body", { exact: true }).selectOption({ label: "Moon" });
      await page.getByLabel("Orbits", { exact: true }).selectOption({ label: "Earth" });
      await button(page, "Place in view instead…").click();
      await page.getByRole("region", { name: "Place Moon" }).waitFor();
      // The rogue-planet experiment loads the Inner System, where the placement trigger is still
      // enabled afterwards; before TASK-0062 focus moved on to it (an epoch preset hides it).
      const card = page
        .locator('section[aria-labelledby="experiments-h"] details.experiment')
        .filter({ hasText: "rogue planet" })
        .first();
      await card.locator("summary").click();
      await card.getByRole("button", { name: "Run experiment" }).click();
      await page.getByRole("region", { name: "Place Moon" }).waitFor({ state: "detached" });
      await page.waitForFunction(
        () => document.activeElement?.id === "experiment-result-rogue-planet",
        null,
        { timeout: 15_000 },
      );
      // Focus stays on the result once the placement's own focus handling has run.
      await page.waitForTimeout(300);
      const focused = await page.evaluate(() => document.activeElement?.id);
      assert(focused === "experiment-result-rogue-planet", `focus moved to ${focused}`);
      const said = await page.locator('.sr-only[aria-live="polite"]').first().textContent();
      assert(/^Experiment ready: /.test(said ?? ""), `announcement: ${said}`);
      assert(
        /Placement of Moon cancelled because the system changed\./.test(said ?? ""),
        `cancellation missing from the announcement: ${said}`,
      );
      assert(errors.length === 0, errors.join(" | "));
    } finally {
      await context.close();
    }
  });
}
