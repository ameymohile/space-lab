// Library and Sound panels (TASK-0023). Called from smoke.mjs with its browser, URL and step().
// Each step uses a fresh browser context, so IndexedDB starts empty and survives page reloads.
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";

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

const NO_IDB = () => {
  Object.defineProperty(window, "indexedDB", {
    configurable: true,
    get() {
      throw new DOMException("blocked for the test", "SecurityError");
    },
  });
};

export async function runLibraryTests({ browser, url, step }) {
  const open = async (init = []) => {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      reducedMotion: "reduce",
      acceptDownloads: true,
    });
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    const errors = [];
    page.on("pageerror", (err) => errors.push(err.message));
    page.on("console", (msg) => msg.type() === "error" && errors.push(msg.text()));
    await page.addInitScript(RECORD);
    for (const script of init) await page.addInitScript(script);
    return { context, page, errors };
  };
  const ready = (page) => page.locator("#play-button:enabled").waitFor({ timeout: 15_000 });
  const button = (page, name) => page.getByRole("button", { name });
  const assert = (ok, message) => {
    if (!ok) throw new Error(message);
  };
  const status = (page) => page.locator("#library-status");
  const waitStatus = (page, pattern) =>
    page.waitForFunction(
      (src) => new RegExp(src).test(document.getElementById("library-status")?.textContent ?? ""),
      pattern.source,
    );
  const rows = (page) => page.getByRole("list", { name: "Saved scenarios" }).getByRole("listitem");
  const massText = async (page, name) => {
    await page.locator(`#body-${name}`).check();
    return page.locator(".fact dd").first().innerText();
  };
  const importError = (page, pattern) =>
    page.locator(".library .field-error", { hasText: pattern }).waitFor();
  const fileInput = (page) => page.locator('.library input[type="file"]');
  const importText = async (page, text, name = "scenario.json") => {
    await fileInput(page).setInputFiles({
      name,
      mimeType: "application/json",
      buffer: Buffer.from(text),
    });
  };
  /** Remove Mercury, then double Venus's mass, through the normal editors. */
  const makeEdits = async (page) => {
    await page.locator("#body-Mercury").check();
    await button(page, /^Remove Mercury…/).click();
    await button(page, /Remove Mercury and restart/).click();
    await page.locator("#body-Mercury").waitFor({ state: "detached" });
    await page.locator("#body-Venus").check();
    await page.locator("#mass-trigger:enabled").waitFor();
    await button(page, /Change Venus's starting mass/).click();
    await button(page, /^× 2$/).click();
    await button(page, /Apply and restart/).click();
    await page.locator("#mass-trigger:enabled").waitFor();
  };

  // Replaced by the real export in the round-trip step; this keeps later steps independent.
  let exported = {
    schema: "space-lab/scenario",
    version: 1,
    name: "Fallback",
    createdAt: "2026-01-01T00:00:00.000Z",
    appVersion: "test",
    preset: 0,
    edits: [{ type: "removeBody", name: "Mercury" }],
  };

  await step(
    "library (CLAUDE-0093 L3): Reset and Load dialogs say Undo brings changes back, only when it can",
    async () => {
      const { context, page, errors } = await open();
      const UNDO_NOTE = "Undo can bring your changes back afterwards, at day 0.";
      const dialogText = async (opener, title) => {
        await opener();
        const dialog = page.getByRole("dialog", { name: title });
        await dialog.waitFor();
        const text = (await dialog.innerText()).replace(/\s+/g, " ");
        await dialog.getByRole("button", { name: "Cancel" }).click();
        await dialog.waitFor({ state: "hidden" });
        return text;
      };
      const reset = () => button(page, "Reset to the starting system…").first().click();
      const loadEmpty = () => button(page, "Load Empty space…").click();
      const loadSaved = () =>
        rows(page)
          .first()
          .getByRole("button", { name: /^Load / })
          .click();
      try {
        await page.goto(url);
        await ready(page);
        await makeEdits(page);
        await page.getByLabel(/Scenario name/).fill("Undo note");
        await button(page, "Save current experiment").click();
        await rows(page).filter({ hasText: "Undo note" }).waitFor();
        const withEdits = [
          await dialogText(reset, "Reset to the starting system?"),
          await dialogText(loadEmpty, /^Load Empty space/),
          await dialogText(loadSaved, "Load “Undo note”?"),
        ];
        for (const text of withEdits) {
          assert(text.includes(UNDO_NOTE), `no Undo note: ${text}`);
          assert(!/added planet and removed bodies/.test(text), `stale edit list: ${text}`);
        }
        // With no changes (only elapsed time) there is nothing for Undo to bring back.
        await reset();
        await button(page, "Reset and restart").click();
        await page.locator("#body-Mercury").waitFor();
        await page.locator("#play-button").click();
        await page.waitForTimeout(400);
        await page.locator("#play-button").click();
        await page.locator("#play-button", { hasText: /play/i }).waitFor();
        const noEdits = [
          await dialogText(loadEmpty, /^Load Empty space/),
          await dialogText(loadSaved, "Load “Undo note”?"),
        ];
        for (const text of noEdits) assert(!/Undo can/.test(text), `Undo promised: ${text}`);
        assert(errors.length === 0, errors.join(" | "));
      } finally {
        await context.close();
      }
    },
  );

  await step("library: save, reload, restore last session (replayed in order)", async () => {
    const { context, page, errors } = await open();
    try {
      await page.goto(url);
      await ready(page);
      assert(
        (await button(page, "Restore last session").count()) === 0,
        "restore offered on a fresh profile",
      );
      await makeEdits(page);
      await page.getByLabel(/Scenario name/).fill("Test run");
      await button(page, "Save current experiment").click();
      await rows(page).filter({ hasText: "Test run" }).waitFor();
      assert(/Saved “Test run”/.test(await status(page).innerText()), "save not reported");

      await page.reload();
      await ready(page);
      await rows(page).filter({ hasText: "Test run" }).waitFor();
      const restore = button(page, "Restore last session");
      await restore.waitFor();
      await restore.click();
      await waitStatus(page, /Loaded “Last session”/);
      const sent = await page.evaluate(() =>
        window.__sent
          .filter((c) => ["loadPreset", "removeBody", "setMass"].includes(c.type))
          .map((c) => c.type),
      );
      assert(sent.join(",") === "loadPreset,removeBody,setMass", `replay sent ${sent.join(",")}`);
      assert((await page.locator("#body-Mercury").count()) === 0, "Mercury still present");
      assert(/9\.735/.test(await massText(page, "Venus")), "Venus mass not restored");
      assert((await restore.count()) === 0, "restore banner still shown");
      assert(errors.length === 0, errors.join(" | "));
    } finally {
      await context.close();
    }
  });

  await step("library: export and import round trip, corrupted imports rejected", async () => {
    const { context, page, errors } = await open();
    try {
      await page.goto(url);
      await ready(page);
      await makeEdits(page);
      await page.getByLabel(/Scenario name/).fill("Round trip");
      await button(page, "Save current experiment").click();
      await rows(page).filter({ hasText: "Round trip" }).waitFor();

      const [download] = await Promise.all([
        page.waitForEvent("download"),
        button(page, "Export Round trip").click(),
      ]);
      assert(download.suggestedFilename() === "Round-trip.json", download.suggestedFilename());
      const path = join(tmpdir(), `space-lab-${process.pid}-${Date.now()}.json`);
      await download.saveAs(path);
      exported = JSON.parse(readFileSync(path, "utf8"));
      assert(exported.schema === "space-lab/scenario" && exported.version === 2, "bad header");
      assert(
        JSON.stringify(exported.edits.map((e) => e.type)) === '["removeBody","setMass"]',
        `exported edits ${JSON.stringify(exported.edits)}`,
      );

      // Import the exported file under a new name: it joins the library unchanged otherwise.
      writeFileSync(path, JSON.stringify({ ...exported, name: "Imported copy" }));
      await fileInput(page).setInputFiles(path);
      await rows(page).filter({ hasText: "Imported copy" }).waitFor();
      await button(page, "Load Imported copy").click();
      await button(page, "Load and restart").click(); // the current run is customized
      await waitStatus(page, /Loaded “Imported copy”/);
      assert(/9\.735/.test(await massText(page, "Venus")), "Venus mass not loaded");

      const before = await rows(page).count();
      await importText(page, '{"schema":"space-lab/scenario","version":1,');
      await importError(page, /^Import failed\. The file is not valid JSON\.$/);
      await importText(
        page,
        JSON.stringify({ ...exported, edits: [{ type: "removeBody", name: "Sun" }] }),
      );
      await importError(page, /^Import failed\. Edit 1 removes the Sun/);
      await importText(page, JSON.stringify({ ...exported, version: 9 }));
      await importError(page, /saved by a newer version of Space Lab/);
      assert((await rows(page).count()) === before, "a corrupted import was added");
      assert(errors.length === 0, errors.join(" | "));
    } finally {
      await context.close();
    }
  });

  await step("library: a rejected step stops replay with a message and a valid run", async () => {
    const { context, page } = await open();
    try {
      await page.goto(url);
      await ready(page);
      const recipe = {
        schema: "space-lab/scenario",
        version: 1,
        name: "Too far",
        createdAt: "2026-01-01T00:00:00.000Z",
        appVersion: "test",
        preset: 0,
        edits: [
          { type: "removeBody", name: "Mars" },
          { type: "addPlanet", orbitM: 1e16, massKg: 6e24 },
        ],
      };
      await importText(page, JSON.stringify(recipe));
      await rows(page).filter({ hasText: "Too far" }).waitFor();
      await button(page, "Load Too far").click();
      await waitStatus(page, /Stopped at step 3 of 3\. Could not add Nova\./);
      const text = await status(page).innerText();
      assert(/first 2 of 3 steps/.test(text), `status: ${text}`);
      await ready(page); // paused, playable
      assert((await page.locator("#body-Mars").count()) === 0, "step 2 was not kept");
      assert((await page.locator("#body-Nova").count()) === 0, "rejected Nova appeared");
    } finally {
      await context.close();
    }
  });

  await step("library: rename, duplicate and confirmed delete", async () => {
    const { context, page } = await open();
    try {
      await page.goto(url);
      await ready(page);
      await page.getByLabel(/Scenario name/).fill("Alpha");
      await button(page, "Save current experiment").click();
      await rows(page).filter({ hasText: "Alpha" }).waitFor();
      await button(page, "Rename Alpha").click();
      const field = page.getByLabel(/New name/);
      await field.fill("   ");
      await button(page, "Save name").click();
      await page
        .getByText(/Give the scenario a name/)
        .first()
        .waitFor();
      await field.fill("Beta");
      await button(page, "Save name").click();
      await rows(page).filter({ hasText: "Beta" }).waitFor();
      await page.waitForFunction(() => document.activeElement?.id?.startsWith("lib-rename-"));
      await button(page, "Duplicate Beta").click();
      await rows(page).filter({ hasText: "Beta (copy)" }).waitFor();
      await button(page, "Delete Beta (copy)").click();
      const dialog = page.getByRole("dialog");
      await dialog.getByRole("button", { name: "Cancel" }).click();
      assert((await rows(page).count()) === 2, "cancel deleted");
      await button(page, "Delete Beta (copy)").click();
      await dialog.getByRole("button", { name: "Delete", exact: true }).click();
      await rows(page).filter({ hasText: "Beta (copy)" }).waitFor({ state: "detached" });
      assert((await rows(page).count()) === 1, "delete removed the wrong count");
      await page.waitForFunction(() => document.activeElement?.id === "library-heading");
    } finally {
      await context.close();
    }
  });

  await step("library: without IndexedDB, export and import still work", async () => {
    const { context, page } = await open([NO_IDB]);
    try {
      await page.goto(url);
      await ready(page);
      await page
        .getByText(/Local storage is unavailable/)
        .first()
        .waitFor();
      assert(await button(page, "Save current experiment").isDisabled(), "save enabled");
      const [download] = await Promise.all([
        page.waitForEvent("download"),
        button(page, "Export current as JSON").click(),
      ]);
      assert(/\.json$/.test(download.suggestedFilename()), "no json download");
      // Import loads directly when there is no library to add it to.
      await importText(page, JSON.stringify({ ...exported, name: "Direct" }));
      await waitStatus(page, /Loaded “Direct”/);
      assert((await page.locator("#body-Mercury").count()) === 0, "direct import not loaded");
    } finally {
      await context.close();
    }
  });

  await step(
    "sound: off by default, note shown, toggles from a click, pause silences",
    async () => {
      const { context, page, errors } = await open();
      try {
        await page.goto(url);
        await ready(page);
        await page
          .getByText("Space is silent. This maps orbital periods to pitch (data sonification).")
          .waitFor();
        const toggle = page.getByRole("checkbox", { name: "Orbital sonification" });
        assert(!(await toggle.isChecked()), "sonification on by default");
        await page.waitForTimeout(300);
        assert(
          (await page.evaluate(() => document.querySelector("audio, video"))) === null,
          "media element present",
        );
        await toggle.click();
        assert(await toggle.isChecked(), "toggle did not turn on");
        await page.getByLabel("Master volume").fill("40");
        await page.getByLabel("Sonification volume").fill("60");
        await page.getByRole("checkbox", { name: "Mute" }).check();
        await page.getByRole("checkbox", { name: "Mute" }).uncheck();
        await page.locator("#play-button").click();
        await page.waitForTimeout(500);
        await page.locator("#play-button").click();
        await page.locator("#play-button", { hasText: /play/i }).waitFor();
        await toggle.click();
        assert(!(await toggle.isChecked()), "toggle did not turn off");
        assert(errors.length === 0, errors.join(" | "));
      } finally {
        await context.close();
      }
    },
  );

  await step(
    "sound: cockpit ambience is labelled art, off by default, toggles by keyboard, axe clean",
    async () => {
      const { context, page, errors } = await open();
      try {
        await page.goto(url);
        await ready(page);
        const cockpit = page.getByRole("checkbox", { name: "Cockpit ambience" });
        const orbital = page.getByRole("checkbox", { name: "Orbital sonification" });
        assert(!(await cockpit.isChecked()), "cockpit on by default");
        const described = await cockpit.evaluate((el) =>
          (el.getAttribute("aria-describedby") ?? "")
            .split(" ")
            .map((id) => document.getElementById(id)?.textContent ?? "")
            .join(" "),
        );
        assert(/Art: ambient sound, not a measurement\./.test(described), `note: ${described}`);
        assert(/Space is silent/.test(described), "cockpit note does not say space is silent");
        // Reduced motion (this context) still allows it but nothing autoplays.
        await page.waitForTimeout(300);
        assert(!(await cockpit.isChecked()), "cockpit started by itself");
        await cockpit.focus();
        await page.keyboard.press("Space");
        assert(await cockpit.isChecked(), "Space did not turn the cockpit on");
        assert(!(await orbital.isChecked()), "cockpit turned sonification on");
        await page.waitForFunction(() =>
          [...document.querySelectorAll("[aria-live]")].some((el) =>
            /Cockpit ambience on/.test(el.textContent ?? ""),
          ),
        );
        const vol = page.getByLabel("Cockpit volume");
        await vol.focus();
        await page.keyboard.press("ArrowLeft");
        assert((await vol.inputValue()) === "45", `volume ${await vol.inputValue()}`);
        await page.locator("#play-button").click();
        await page.waitForTimeout(400);
        const ctxState = await page.evaluate(() => typeof AudioContext);
        assert(ctxState === "function", "no Web Audio in the test browser");
        await page.locator("#play-button").click();
        await page.locator("#play-button", { hasText: /play/i }).waitFor();
        await page.evaluate(axeSource);
        const result = await page.evaluate(async () => {
          const r = await window.axe.run(document.querySelector(".sound") ?? document);
          return r.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length }));
        });
        for (const v of result) console.log(`  axe ${v.impact}: ${v.id} (${v.nodes} nodes)`);
        assert(result.length === 0, `${result.length} axe violation(s) in the Sound panel`);
        await cockpit.focus();
        await page.keyboard.press("Space");
        assert(!(await cockpit.isChecked()), "Space did not turn the cockpit off");
        assert(errors.length === 0, errors.join(" | "));
      } finally {
        await context.close();
      }
    },
  );
}
