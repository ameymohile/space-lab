// TASK-0024: the all-bodies compare table (HCI-M1a F4) and the remaining HCI items F5, F6, F9,
// F10, F11 plus the generalized Reset wording. Called from smoke.mjs with its browser, URL and
// step(). Written against roles and labels where the requirement is about semantics.
import { runReadoutTests } from "./readout.mjs";

export async function runCompareTests({ browser, url, step }) {
  const open = async (viewport = { width: 1440, height: 900 }) => {
    const context = await browser.newContext({ viewport, reducedMotion: "reduce" });
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    return { context, page };
  };
  const ready = (page) => page.locator("#play-button:enabled").waitFor({ timeout: 15_000 });
  const assert = (ok, message) => {
    if (!ok) throw new Error(message);
  };
  const table = (page) => page.getByRole("table", { name: /bodies side by side/i });
  const openTable = async (page) => {
    await page.getByText("Compare all bodies", { exact: true }).click();
    await table(page).waitFor({ state: "visible" });
  };
  const heading = (page) => page.locator("#body-heading").innerText();
  const firstRowName = (page) => table(page).locator("tbody tr th").first().innerText();
  const play = async (page) => {
    await page.locator("#play-button").click();
    await page.getByRole("button", { name: /Pause$/ }).waitFor();
  };
  const pause = async (page) => {
    await page.locator("#play-button").click();
    await page.getByRole("button", { name: /Play$/ }).waitFor();
  };

  await step("F4: compare table has caption, scoped unit headers, one row per body", async () => {
    const { context, page } = await open();
    try {
      await page.goto(url);
      await ready(page);
      await openTable(page);
      const t = table(page);
      const headers = await t.locator('thead th[scope="col"]').allInnerTexts();
      assert(headers.length === 5, `headers: ${headers.join(" | ")}`);
      for (const unit of ["(AU)", "(km/s)", "(M☉ or M⊕)"])
        assert(
          headers.some((h) => h.includes(unit)),
          `no ${unit} header in ${headers.join(" | ")}`,
        );
      const bodies = await page.locator('.picker input[type="radio"]').count();
      const rows = await t.locator('tbody th[scope="row"]').count();
      assert(rows === bodies && rows > 1, `${rows} rows for ${bodies} bodies`);
      assert(
        await t.evaluate((el) => el.closest("[aria-live]") === null),
        "table inside a live region",
      );
    } finally {
      await context.close();
    }
  });

  await step("F4: sort buttons set aria-sort; row click and Enter select the body", async () => {
    const { context, page } = await open();
    try {
      await page.goto(url);
      await ready(page);
      await openTable(page);
      const t = table(page);
      const speed = t.getByRole("button", { name: /^Speed/ });
      const speedTh = t.locator("thead th").filter({ hasText: /^Speed/ });
      assert((await t.locator("thead th[aria-sort]").count()) === 0, "sorted before any choice");
      await speed.click();
      assert((await speedTh.getAttribute("aria-sort")) === "descending", "not descending");
      assert((await firstRowName(page)) === "Mercury", `fastest is ${await firstRowName(page)}`);
      await speed.click();
      assert((await speedTh.getAttribute("aria-sort")) === "ascending", "not ascending");
      assert((await t.locator("thead th[aria-sort]").count()) === 1, "several sorted columns");
      const speeds = (await t.locator("tbody tr td:nth-of-type(2)").allInnerTexts()).map(Number);
      assert(
        speeds.every((v, i) => i === 0 || v >= speeds[i - 1]),
        `not ascending: ${speeds.join(", ")}`,
      );

      await t.locator("tbody tr").filter({ hasText: "Mars" }).locator("td").first().click();
      assert((await heading(page)).startsWith("Mars"), `row click selected ${await heading(page)}`);
      await t.getByRole("button", { name: /^Venus/ }).focus();
      await page.keyboard.press("Enter");
      assert((await heading(page)).startsWith("Venus"), `Enter selected ${await heading(page)}`);
      assert(
        (await t.getByRole("button", { name: /^Venus/ }).getAttribute("aria-current")) === "true",
        "selected row not marked",
      );
    } finally {
      await context.close();
    }
  });

  await step(
    "F4: table refreshes at most 2 Hz while running and is current when paused",
    async () => {
      const { context, page } = await open();
      try {
        await page.goto(url);
        await ready(page);
        // Eccentric observed orbits, so the 3-decimal readings visibly change at 60 days/s.
        await page.getByRole("button", { name: /^Load Solar System/ }).click();
        await page.getByRole("button", { name: "Load and restart" }).click();
        await page.waitForFunction(
          () => document.querySelectorAll('.picker input[type="radio"]').length === 11,
        );
        await openTable(page);
        await page.getByText("60 days/s", { exact: true }).click();
        const body = table(page).locator("tbody");
        await play(page);
        const seen = [];
        const start = Date.now();
        while (Date.now() - start < 2500) {
          const text = await body.innerText();
          if (text !== seen.at(-1)) seen.push(text);
          await page.waitForTimeout(30);
        }
        await pause(page);
        console.log(`  distinct tables in 2.5 s running: ${seen.length}`);
        // The first sample is the starting state; 2.5 s at 2 Hz allows up to 6 values in all.
        assert(seen.length >= 3, `only ${seen.length} distinct tables while running`);
        assert(seen.length <= 7, `${seen.length} distinct tables in 2.5 s, faster than 2 Hz`);
        await page.waitForTimeout(100);
        const readout = await page
          .locator(".fact")
          .filter({ has: page.locator("dt", { hasText: /^Speed/ }) })
          .locator("dd .num")
          .first()
          .innerText();
        const row = await table(page)
          .locator("tbody tr")
          // By the row's name button: mass cells now say "Earth masses" to screen readers.
          .filter({ has: page.getByRole("button", { name: "Earth", exact: true }) })
          .locator("td")
          .nth(1)
          .innerText();
        assert(row === readout, `paused table speed ${row} differs from readout ${readout}`);
      } finally {
        await context.close();
      }
    },
  );

  await step("F5: at 320 px the clock and the selected readings show together", async () => {
    const { context, page } = await open({ width: 320, height: 640 });
    try {
      await page.goto(url);
      await ready(page);
      await page.locator("#play-button").focus();
      await page.locator("#play-button").scrollIntoViewIfNeeded();
      const boxes = await page.evaluate(() =>
        [".clock", ".transport-selection", "#play-button"].map((s) => {
          const r = document.querySelector(s)?.getBoundingClientRect();
          return r ? { s, top: r.top, bottom: r.bottom, h: r.height } : { s, missing: true };
        }),
      );
      for (const b of boxes)
        assert(!b.missing && b.h > 0 && b.top >= 0 && b.bottom <= 640, JSON.stringify(b));
      const summary = await page.locator(".transport-selection").innerText();
      assert(/Earth/.test(summary) && /km\/s/.test(summary), `summary: ${summary}`);
      const position = await page.evaluate(
        () => getComputedStyle(document.querySelector(".transport")).position,
      );
      assert(position !== "sticky" && position !== "fixed", `transport is ${position}`);
      await page.locator("#body-Mars").check();
      assert(/Mars/.test(await page.locator(".transport-selection").innerText()), "not Mars");
    } finally {
      await context.close();
    }
  });

  await step("F6: at 200 % text the view legend does not cover the orbital view", async () => {
    const { context, page } = await open();
    try {
      await page.goto(url);
      await ready(page);
      await page.evaluate(() => {
        document.documentElement.style.fontSize = "200%";
      });
      await page.waitForTimeout(150);
      const overlap = await page.evaluate(() => {
        const a = document.querySelector(".plate-legend")?.getBoundingClientRect();
        const b = document.querySelector(".orbit-plate canvas")?.getBoundingClientRect();
        if (!a || !b) return "missing";
        const x = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const y = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        return x > 0 && y > 0 ? `${Math.round(x)}x${Math.round(y)} px` : null;
      });
      assert(overlap === null, `legend overlaps the view: ${overlap}`);
    } finally {
      await context.close();
    }
  });

  await step("F9 and wording: Reset to the starting system stays put when running", async () => {
    const { context, page } = await open();
    try {
      await page.goto(url);
      await ready(page);
      const reset = page.getByRole("button", { name: /^Reset to the starting system/ }).last();
      const paused = (await reset.boundingBox())?.x;
      await play(page);
      const running = (await reset.boundingBox())?.x;
      await pause(page);
      assert(paused !== undefined && paused === running, `Reset moved ${paused} -> ${running}`);
    } finally {
      await context.close();
    }
  });

  await step("F10: no rate shows as checked before the engine reports one", async () => {
    const { context, page } = await open();
    try {
      await page.route("**/lab.wasm", (r) => r.fulfill({ status: 404 }));
      await page.goto(url);
      await page.getByRole("heading", { name: /engine unavailable/i }).waitFor();
      const checked = await page.locator("[name=rate]:checked").count();
      assert(checked === 0, `${checked} rate(s) checked before load`);
    } finally {
      await context.close();
    }
  });

  await step("F11: the body picker is one column, so arrows match the layout", async () => {
    const { context, page } = await open();
    try {
      await page.goto(url);
      await ready(page);
      const xs = await page
        .locator(".picker .pick")
        .evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().left)));
      assert(new Set(xs).size === 1, `picker columns at x = ${xs.join(", ")}`);
    } finally {
      await context.close();
    }
  });

  // TASK-0101: inspector and Compare identity (WALKTHROUGH-0100 H1, H2, M7).
  await runReadoutTests({ browser, url, step });
}
