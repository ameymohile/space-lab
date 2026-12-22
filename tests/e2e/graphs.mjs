// TASK-0060 graphs over time. Called from smoke.mjs with its browser, URL, step() and axe source.
// Keyboard only: open the Graphs section from the section index, play a few seconds, check the
// panels have points, the table matches the readout, the CSV downloads with a header, the sample
// slider moves the readout, axe is clean, and a Reset starts the graphs over.
import { readFileSync } from "node:fs";

export async function runGraphsTests({ browser, url, step, axeSource }) {
  const assert = (ok, message) => {
    if (!ok) throw new Error(message);
  };
  await step(
    "TASK-0060: graphs record while playing; table, CSV, slider, axe, Reset clears (keyboard)",
    async () => {
      const context = await browser.newContext({
        viewport: { width: 1440, height: 900 },
        reducedMotion: "reduce",
        acceptDownloads: true,
      });
      const page = await context.newPage();
      page.setDefaultTimeout(8000);
      try {
        await page.goto(url);
        await page.locator("#play-button:enabled").waitFor({ timeout: 15_000 });
        // The JPL Horizons system has the Moon, so Earth's label names it.
        await page.getByRole("button", { name: /^Load .*JPL Horizons/ }).click();
        await page.getByRole("dialog").waitFor();
        await page.getByRole("button", { name: "Load and restart" }).click();
        // TASK-0109: the plain label; "Initial state: JPL Horizons …" is in its Help.
        await page.getByText(/^Starts where NASA JPL's data put every body on/).waitFor();
        await page.locator("#play-button:enabled").waitFor();
        await page.locator("#body-heading", { hasText: "Earth" }).waitFor();

        // Section index link -> heading -> the disclosure, all by keyboard.
        const link = page
          .getByRole("navigation", { name: "Inspector sections" })
          .getByRole("link", {
            name: "Graphs",
          });
        await link.focus();
        await page.keyboard.press("Enter");
        assert(
          await page.evaluate(() => document.activeElement?.id === "graphs-heading"),
          "section link did not focus the Graphs heading",
        );
        await page.keyboard.press("Tab");
        const summary = page.locator(".graphs > details > summary");
        assert(
          await summary.evaluate((el) => el === document.activeElement),
          "Tab from the heading does not reach the Graphs disclosure",
        );
        await page.keyboard.press("Enter");
        const section = page.getByRole("region", { name: "Graphs over time" });
        await section
          .getByText(
            /Simulated values \(osculating elements; the Moon makes Earth's a wobble — that is physics, not noise\)/,
          )
          .waitFor();

        await page.locator("#play-button").focus();
        await page.keyboard.press("Space");
        await page.getByRole("button", { name: /^\W*Pause$/ }).waitFor();
        await page.waitForTimeout(3000);
        await page.getByRole("button", { name: /^\W*Pause$/ }).focus();
        await page.keyboard.press("Space");
        await page.locator("#play-button:enabled").waitFor();
        await page.waitForTimeout(600); // the trailing sample after the last snapshot

        const status = await section.getByText(/^\d+ samples?, /).innerText();
        const n = Number(/^(\d+)/.exec(status)?.[1]);
        assert(n >= 8 && n <= 2000, `expected ≥ 8 samples after 3 s at ≤ 4 Hz, got ${status}`);
        assert(n <= 3.5 * 4 + 3, `more samples than the 4 Hz cap allows: ${n}`);
        const panels = section.locator("svg.graph-panel");
        assert((await panels.count()) === 3, "expected 3 graph panels");
        for (let i = 0; i < 3; i++) {
          const d = (await panels.nth(i).locator("path").first().getAttribute("d")) ?? "";
          const points = (d.match(/[ML]/g) ?? []).length;
          // The energy panel skips the t = 0 sample (|ΔE/E₀| = 0 has no logarithm).
          assert(points >= n - 1, `panel ${i} has ${points} points for ${n} samples`);
        }
        for (const name of [
          /Semi-major axis .* of Earth/,
          /Eccentricity of Earth/,
          /logarithmic axis/,
        ])
          assert(
            (await section.getByRole("img", { name }).count()) === 1,
            `no chart named ${name}`,
          );

        // The readout follows the latest sample; the table's last row is that sample.
        const readout = await section.getByTestId("graph-readout").innerText();
        const m =
          /^day ([\d.,]+): semi-major axis ([\d.,]+) AU, distance from host ([\d.,]+) AU, eccentricity ([\d.]+)/.exec(
            readout,
          );
        assert(m, `readout format: ${readout}`);
        const a = Number(m[2].replaceAll(",", ""));
        assert(Math.abs(a - 1) < 0.02, `Earth a ${a} AU`);
        const tableSummary = section.getByText("Show as table", { exact: true });
        await tableSummary.focus();
        await page.keyboard.press("Enter");
        const table = section.getByRole("table");
        await table.waitFor();
        const rows = table.locator("tbody tr");
        assert(
          (await rows.count()) === Math.min(50, n),
          `table rows ${await rows.count()} vs ${n}`,
        );
        const lastRow = (await rows.last().innerText()).split(/\t|\n/).map((s) => s.trim());
        assert(lastRow[0] === m[1], `table day ${lastRow[0]} vs readout ${m[1]}`);
        assert(
          lastRow[1] === m[2] && lastRow[2] === m[3] && lastRow[3] === m[4],
          `row ${lastRow} vs ${readout}`,
        );

        // The slider inspects older samples by keyboard; its value text is the readout.
        const slider = section.getByRole("slider", { name: "Inspect a sample" });
        await slider.focus();
        await page.keyboard.press("Home");
        const oldest = await section.getByTestId("graph-readout").innerText();
        assert(oldest !== readout, "Home did not move the readout");
        assert((await slider.getAttribute("aria-valuetext")) === oldest, "slider value text");
        await page.keyboard.press("End");
        assert(
          (await section.getByTestId("graph-readout").innerText()) === readout,
          "End returns to latest",
        );

        // CSV download (a local blob, no network) by keyboard.
        const download = page.waitForEvent("download");
        await section.getByRole("button", { name: "Download CSV" }).focus();
        await page.keyboard.press("Enter");
        const file = await download;
        assert(/\.csv$/.test(file.suggestedFilename()), file.suggestedFilename());
        const csv = readFileSync(await file.path(), "utf8")
          .trimEnd()
          .split("\n");
        assert(
          csv[0] ===
            "day,semi_major_axis_au,eccentricity,distance_from_host_au,abs_energy_drift,event",
          `CSV header: ${csv[0]}`,
        );
        assert(csv.length === n + 1, `CSV rows ${csv.length - 1} vs ${n} samples`);

        await page.evaluate(axeSource);
        const violations = await page.evaluate(async () =>
          (await window.axe.run(document.querySelector(".graphs"))).violations.map(
            (v) => `${v.id}:${v.impact} (${v.nodes.length})`,
          ),
        );
        assert(violations.length === 0, `axe in Graphs: ${violations.join(", ")}`);
        const all = await page.evaluate(async () =>
          (await window.axe.run(document)).violations
            .filter((v) => v.impact === "serious" || v.impact === "critical")
            .map((v) => v.id),
        );
        assert(all.length === 0, `axe page with Graphs open: ${all.join(", ")}`);

        // Any rebuild starts the graphs over: Reset leaves only the new t = 0 sample.
        await page.getByRole("button", { name: /^Reset to the starting system/ }).focus();
        await page.keyboard.press("Enter");
        if (
          await page
            .getByRole("dialog")
            .isVisible()
            .catch(() => false)
        )
          await page.getByRole("button", { name: "Reset and restart" }).click();
        await section.getByText(/^(1 sample, day 0|Nothing recorded yet)/).waitFor();
        assert((await table.locator("tbody tr").count()) <= 1, "table not cleared by Reset");
      } finally {
        await context.close();
      }
    },
  );
}
