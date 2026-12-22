// TASK-0046: Nearby stars page. Called from smoke.mjs with its browser, URL and step().
// Until main.tsx routes #/stars (orchestrator, after TASK-0042), the page is mounted through the
// test-only entry apps/web/src/stars/harness.html on a Vite dev server started here. Once the
// route exists in the production build, `${url}#/stars` is used instead and no dev server runs.
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export async function runStarsTests({ browser, url, step, axeSource }) {
  const assert = (ok, message) => {
    if (!ok) throw new Error(message);
  };
  const heading = (page) => page.getByRole("heading", { level: 1, name: "Nearby stars" });

  // Prefer the real route; fall back to the harness on a dev server.
  let pageUrl = `${url}#/stars`;
  let devServer = null;
  {
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.goto(pageUrl);
    const routed = await heading(page)
      .waitFor({ timeout: 2500 })
      .then(() => true)
      .catch(() => false);
    await context.close();
    if (!routed) {
      const { createServer } = await import("vite");
      devServer = await createServer({
        configFile: fileURLToPath(new URL("../../vite.config.ts", import.meta.url)),
        logLevel: "warn",
        cacheDir: join(tmpdir(), "space-lab-stars-vite"),
        server: { port: 0, strictPort: false, hmr: false, open: false },
        // Pre-bundle up front so the first load never triggers a dependency reload.
        optimizeDeps: {
          noDiscovery: true,
          include: [
            "react",
            "react/jsx-runtime",
            "react/jsx-dev-runtime",
            "react-dom/client",
            "three",
          ],
        },
      });
      await devServer.listen();
      pageUrl = `${devServer.resolvedUrls?.local[0]}src/stars/harness.html`;
      console.log("  stars: #/stars not routed yet; using the dev-server test harness");
    }
  }

  const open = async () => {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 1000 },
      reducedMotion: "reduce",
    });
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    const errors = [];
    page.on("console", (m) => {
      if (m.type() === "error") errors.push(m.text());
    });
    page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
    await page.goto(pageUrl);
    await heading(page).waitFor();
    await table(page).waitFor();
    return { context, page, errors };
  };
  const table = (page) => page.getByRole("table", { name: /star systems within 5 parsecs/i });
  const rowNames = (page) => table(page).locator("tbody th[scope=row] button").allInnerTexts();
  const map = (page) => page.getByRole("application", { name: /star map/i });
  const detailsHeading = (page) => page.locator("#stars-details-heading");

  try {
    await step("stars: table lists every object, sorted by distance by default", async () => {
      const { context, page } = await open();
      try {
        const names = await rowNames(page);
        assert(names.length >= 50 && names.length <= 60, `${names.length} rows`);
        assert(names[0] === "Proxima Centauri", `first row ${names[0]}`);
        const sorted = await table(page).locator('th[aria-sort="ascending"]').innerText();
        assert(/Distance \(ly\)/.test(sorted), `ascending column: ${sorted}`);
        const proxima = await table(page).locator("tbody tr").first().innerText();
        assert(/4\.246/.test(proxima) && /1\.3020/.test(proxima), `Proxima row: ${proxima}`);
        const unverified = await table(page).getByText("Cited by index (unverified)").count();
        assert(unverified > 0, "no unverified rows labelled");
      } finally {
        await context.close();
      }
    });

    await step("TASK-0104 L3: the Sun's label always wins label space on the map", async () => {
      // WALKTHROUGH-0100 L3: at the default view the "Sun" label lost the collision contest.
      for (const viewport of [
        { width: 1440, height: 1000 },
        { width: 1280, height: 720 },
      ]) {
        const context = await browser.newContext({ viewport, reducedMotion: "reduce" });
        try {
          const page = await context.newPage();
          await page.goto(pageUrl);
          await heading(page).waitFor();
          await page.waitForFunction(
            () => document.querySelector(".stars-canvas")?.getAttribute("data-sun-label") !== null,
          );
          const shown = await map(page).getAttribute("data-sun-label");
          assert(shown === "shown", `Sun label ${shown} at ${viewport.width}×${viewport.height}`);
        } finally {
          await context.close();
        }
      }
    });

    await step("stars: column buttons sort the table both ways", async () => {
      const { context, page } = await open();
      try {
        const nameHeader = table(page).getByRole("button", { name: /^Name/ });
        await nameHeader.click();
        const asc = await rowNames(page);
        const want = [...asc].sort((a, b) => a.localeCompare(b));
        assert(asc.join("|") === want.join("|"), "not sorted by name ascending");
        assert(
          (await table(page).locator("thead th").first().getAttribute("aria-sort")) === "ascending",
          "aria-sort not ascending",
        );
        await nameHeader.click();
        const desc = await rowNames(page);
        assert(desc.join("|") === [...want].reverse().join("|"), "not sorted descending");
        await table(page)
          .getByRole("button", { name: /^V mag/ })
          .click();
        const first = await rowNames(page);
        assert(first[0] === "Sirius A", `brightest first, got ${first[0]}`);
        // Missing magnitudes sort last, never first.
        const lastRow = await table(page).locator("tbody tr").last().innerText();
        assert(/not listed|J band/.test(lastRow), `last row should lack V: ${lastRow}`);
      } finally {
        await context.close();
      }
    });

    await step("stars: table selection syncs with map and details", async () => {
      const { context, page } = await open();
      try {
        await table(page).getByRole("button", { name: "Sirius A", exact: true }).click();
        await page.waitForFunction(
          () => document.querySelector(".stars-canvas")?.getAttribute("data-selected") === "sirius",
        );
        assert((await detailsHeading(page).innerText()) === "Sirius A", "details heading");
        const label = await map(page).getAttribute("aria-label");
        assert(/Selected: Sirius A/.test(label ?? ""), `map label: ${label}`);
        const note = page.getByText(/You can build a star of this mass in the Lab/);
        assert((await note.count()) === 1, "Lab note missing for Sirius A");
        await table(page).getByRole("button", { name: "Proxima Centauri", exact: true }).click();
        await page.waitForFunction(
          () =>
            document.querySelector(".stars-canvas")?.getAttribute("data-selected") ===
            "proxima-centauri",
        );
        assert((await note.count()) === 0, "Lab note shown for a system member");
        assert(
          (await table(page)
            .getByRole("button", { name: "Proxima Centauri", exact: true })
            .getAttribute("aria-pressed")) === "true",
          "table row not pressed",
        );
      } finally {
        await context.close();
      }
    });

    await step("stars: map pointer and keyboard selection sync with the table", async () => {
      const { context, page } = await open();
      try {
        // With the 25 pc Gaia layer loaded, Home frames 25 pc (CLAUDE-0092 L8), where the 5 pc
        // index is small and its labels overlap: zoom back in to about the 5 pc framing first.
        await page
          .locator(".stars-v2-status [role=status]")
          .filter({ hasText: /Loaded|not installed|could not/ })
          .waitFor();
        for (let i = 0; i < 11; i++) await page.getByRole("button", { name: "Zoom in" }).click();
        // Find Lalande 21185 on screen through its reticle position, then select something else.
        await table(page).getByRole("button", { name: "Lalande 21185", exact: true }).click();
        const canvas = page.locator(".stars-canvas");
        await page.waitForFunction(
          () => document.querySelector(".stars-canvas")?.getAttribute("data-selected-x") !== "",
        );
        const x = Number(await canvas.getAttribute("data-selected-x"));
        const y = Number(await canvas.getAttribute("data-selected-y"));
        assert(Number.isFinite(x) && Number.isFinite(y), "no projected position");
        await table(page).getByRole("button", { name: "Tau Ceti", exact: true }).click();
        await canvas.click({ position: { x, y } });
        await page.waitForFunction(
          () =>
            document.querySelector(".stars-canvas")?.getAttribute("data-selected") ===
            "lalande-21185",
        );
        assert(
          (await table(page)
            .getByRole("button", { name: "Lalande 21185", exact: true })
            .getAttribute("aria-pressed")) === "true",
          "map click did not select the table row",
        );
        // Keyboard: N steps to the next object by distance (Lalande 21185 → Sirius A).
        await map(page).focus();
        await page.keyboard.press("n");
        await page.waitForFunction(
          () => document.querySelector(".stars-canvas")?.getAttribute("data-selected") === "sirius",
        );
        assert((await detailsHeading(page).innerText()) === "Sirius A", "N did not step");
        // Camera keys change the view, never the selection.
        await page.keyboard.press("ArrowLeft");
        await page.keyboard.press("+");
        assert(
          (await canvas.getAttribute("data-selected")) === "sirius",
          "camera changed selection",
        );
      } finally {
        await context.close();
      }
    });

    await step("stars: axe-core clean and no console errors", async () => {
      const { context, page, errors } = await open();
      try {
        await table(page).getByRole("button", { name: "Barnard's Star", exact: true }).click();
        await page.evaluate(axeSource);
        const result = await page.evaluate(async () => {
          const r = await window.axe.run(document);
          return r.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length }));
        });
        for (const v of result) console.log(`  axe ${v.impact}: ${v.id} (${v.nodes} nodes)`);
        const blocking = result.filter((v) => v.impact === "serious" || v.impact === "critical");
        assert(blocking.length === 0, `${blocking.length} serious/critical violation(s)`);
        if (result.length === 0) console.log("  axe: 0 violations");
        assert(errors.length === 0, errors.join(" | "));
      } finally {
        await context.close();
      }
    });
  } finally {
    await devServer?.close();
  }
}
