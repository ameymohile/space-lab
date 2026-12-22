// TASK-0074: undo and redo of experiment edits. Called from smoke.mjs with its browser, URL,
// step() and the axe-core source. Undo rebuilds the run from the preset and replays every edit
// but the last (scenario-v2 recipe); Redo sends the undone edit again.

// Records commands, and keeps the worker's message handler so a test can deliver an event the
// UI cannot stage quickly (a contact merge). Same pattern as state-fixes-ui.mjs. `__mangle`
// rewrites an outgoing command, so a test can make the worker refuse a step for real.
const INSTRUMENT = () => {
  window.__sent = [];
  window.__mangle = null;
  window.Worker = class extends Worker {
    set onmessage(fn) {
      window.__deliver = (data) => fn(new MessageEvent("message", { data }));
      super.onmessage = fn;
    }
    postMessage(cmd) {
      if (window.__mangle) cmd = window.__mangle(cmd);
      window.__sent.push(cmd);
      super.postMessage(cmd);
    }
  };
};

const NOTHING_UNDO =
  "Nothing to undo. Changes are counted from the last Reset or change of starting system.";
const NOTHING_REDO = "Nothing to redo.";
const MERGED = /Undo and redo are off: this run includes a collision/;
const EDIT_TYPES = [
  "loadPreset",
  "setMass",
  "addPlanet",
  "removeBody",
  "addStar",
  "addCompanion",
  "addBody",
  "setState",
  "setStarAge",
  "replaceStar",
];

export async function runUndoTests({ browser, url, step, axeSource }) {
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
  const button = (page, name) => page.getByRole("button", { name });
  const undoBtn = (page) => page.locator("#undo-button");
  const redoBtn = (page) => page.locator("#redo-button");
  const assert = (ok, message) => {
    if (!ok) throw new Error(message);
  };
  const live = (page) => page.locator('.sr-only[aria-live="polite"]').innerText();
  const waitLive = async (page, pattern, timeout = 8000) => {
    try {
      await page.waitForFunction(
        (src) =>
          [...document.querySelectorAll('.sr-only[aria-live="polite"]')].some((n) =>
            new RegExp(src).test(n.textContent ?? ""),
          ),
        pattern.source,
        { timeout },
      );
    } catch {
      throw new Error(`live region never said ${pattern}; it says "${await live(page)}"`);
    }
  };
  /** Edit commands sent since `from` (an index into the record). */
  const editsSince = (page, from) =>
    page.evaluate(
      ({ from, types }) =>
        window.__sent
          .slice(from)
          .filter((c) => types.includes(c.type))
          .map((c) => c.type),
      { from, types: EDIT_TYPES },
    );
  const mark = (page) => page.evaluate(() => window.__sent.length);
  const names = (page) =>
    page.evaluate(() =>
      [...document.querySelectorAll('.picker input[type="radio"]')].map((r) =>
        r.id.replace(/^body-/, ""),
      ),
    );
  /** The visible text that describes a button (aria-describedby), in order. */
  const description = (locator) =>
    locator.evaluate((el) =>
      (el.getAttribute("aria-describedby") ?? "")
        .split(/\s+/)
        .map((id) => document.getElementById(id)?.textContent ?? "")
        .join(" "),
    );
  const disabled = async (locator) => (await locator.getAttribute("aria-disabled")) === "true";
  const label = async (locator) => (await locator.innerText()).replace(/^[↶↷]\s*/, "").trim();
  /** The autosaved recipe's edit types, read straight from IndexedDB. */
  const autosaved = (page) =>
    page.evaluate(
      () =>
        new Promise((resolve, reject) => {
          const req = indexedDB.open("space-lab");
          req.onerror = () => reject(req.error);
          req.onsuccess = () => {
            const db = req.result;
            const get = db.transaction("scenarios").objectStore("scenarios").get("autosave");
            get.onsuccess = () => {
              db.close();
              const s = get.result?.scenario;
              resolve(s ? { preset: s.preset, edits: s.edits.map((e) => e.type) } : null);
            };
            get.onerror = () => reject(get.error);
          };
        }),
    );
  const waitAutosave = async (page, preset, types) => {
    const want = JSON.stringify({ preset, edits: types });
    let got = null;
    for (let i = 0; i < 40; i++) {
      got = JSON.stringify(await autosaved(page));
      if (got === want) return;
      await page.waitForTimeout(100);
    }
    throw new Error(`autosave holds ${got}, expected ${want}`);
  };
  const focusedId = (page) => page.evaluate(() => document.activeElement?.id ?? "");
  const massText = (page) => page.locator(".fact dd").first().innerText();
  const removeBody = async (page, name) => {
    await page.locator(`#body-${name}`).check();
    await button(page, new RegExp(`^Remove ${name}…`)).click();
    await button(page, new RegExp(`Remove ${name} and restart`)).click();
    await page.locator(`#body-${name}`).waitFor({ state: "detached" });
  };
  const doubleMass = async (page, name) => {
    await page.locator(`#body-${name}`).check();
    await page.locator("#mass-trigger:enabled").waitFor();
    await button(page, new RegExp(`Change ${name}'s starting mass`)).click();
    await button(page, /^× 2$/).click();
    await button(page, /Apply and restart/).click();
    await waitLive(page, new RegExp(`${name} mass applied`));
  };
  const addNova = async (page) => {
    await page.getByLabel(/Orbit radius in AU/).fill("1.3");
    await page.getByLabel(/Mass in Earth masses/).fill("2");
    await button(page, /Add Nova and restart/).click();
    await page.locator("#body-Nova").waitFor();
  };
  const clickUndo = async (page, said) => {
    await undoBtn(page).click();
    await waitLive(page, said);
  };

  await step("undo: fresh run shows both reasons; buttons and shortcuts say why", async () => {
    const { context, page, errors } = await open();
    try {
      assert(await disabled(undoBtn(page)), "Undo available on a fresh run");
      assert(await disabled(redoBtn(page)), "Redo available on a fresh run");
      assert((await label(undoBtn(page))) === "Undo", "fresh Undo label");
      const why = await description(undoBtn(page));
      assert(why.includes(NOTHING_UNDO), `Undo reason: ${why}`);
      assert(why.includes("restarts at day 0"), `Undo note: ${why}`);
      assert((await description(redoBtn(page))).includes(NOTHING_REDO), "Redo reason");
      await page.locator(".undo-bar").getByText(NOTHING_UNDO).waitFor();
      await page.locator(".undo-bar").getByText(NOTHING_REDO).waitFor();
      const from = await mark(page);
      await page.locator("#play-button").focus();
      await page.keyboard.press("Control+z");
      await waitLive(page, /Can't undo\. Nothing to undo/);
      await page.keyboard.press("Control+Shift+z");
      await waitLive(page, /Can't redo\. Nothing to redo/);
      await undoBtn(page).click({ force: true });
      await waitLive(page, /Can't undo\. Nothing to undo/);
      assert((await editsSince(page, from)).length === 0, "an unavailable undo sent edits");
      assert(errors.length === 0, errors.join(" | "));
    } finally {
      await context.close();
    }
  });

  await step(
    "undo: remove, mass and Nova undo and redo in order; focus stays; autosave follows",
    async () => {
      const { context, page, errors } = await open();
      try {
        await page.locator("#body-Venus").check();
        const venusKg = await massText(page);
        await removeBody(page, "Mercury");
        await doubleMass(page, "Venus");
        await page.locator("#body-Venus").check();
        const doubledKg = await massText(page);
        assert(doubledKg !== venusKg, "Venus's mass did not change");
        await addNova(page);
        await waitAutosave(page, 0, ["removeBody", "setMass", "addPlanet"]);
        assert((await label(undoBtn(page))) === "Undo add Nova", "Undo names the edit");
        assert(!(await disabled(undoBtn(page))), "Undo unavailable after edits");

        // Undo add Nova: rebuilt from the preset with the other two edits.
        let from = await mark(page);
        await undoBtn(page).focus();
        await clickUndo(page, /Undid: add Nova\. The run restarted from day 0 with 2 changes\./);
        let sent = await editsSince(page, from);
        assert(sent.join() === "loadPreset,removeBody,setMass", `undo sent ${sent}`);
        assert(!(await names(page)).includes("Nova"), "Nova is still there");
        assert(!(await names(page)).includes("Mercury"), "Mercury came back");
        assert((await focusedId(page)) === "undo-button", "focus left the Undo button");
        assert((await label(redoBtn(page))) === "Redo add Nova", "Redo names the edit");
        assert((await label(undoBtn(page))) === "Undo change Venus's mass", "next Undo label");
        await waitAutosave(page, 0, ["removeBody", "setMass"]);

        // Undo the mass change; Venus's mass returns.
        await clickUndo(page, /Undid: change Venus's mass\. .* with 1 change\./);
        await page.locator("#body-Venus").check();
        assert((await massText(page)) === venusKg, "Venus's mass not restored");
        assert((await label(redoBtn(page))) === "Redo change Venus's mass", "redo top");
        await waitAutosave(page, 0, ["removeBody"]);

        // Redo twice, in order, by the button.
        from = await mark(page);
        await redoBtn(page).click();
        await waitLive(
          page,
          /Redid: change Venus's mass\. The run restarted from day 0 with 2 changes\./,
        );
        await redoBtn(page).click();
        await waitLive(page, /Redid: add Nova\. .* with 3 changes\./);
        sent = await editsSince(page, from);
        assert(sent.join() === "setMass,addPlanet", `redo sent ${sent}`);
        assert((await focusedId(page)) === "redo-button", "focus left the Redo button");
        assert((await names(page)).includes("Nova"), "Nova not back");
        await page.locator("#body-Venus").check();
        assert((await massText(page)) === doubledKg, "Venus's doubled mass not back");
        assert(await disabled(redoBtn(page)), "Redo still available with an empty stack");
        await waitAutosave(page, 0, ["removeBody", "setMass", "addPlanet"]);

        // A new edit clears the redo stack.
        await clickUndo(page, /Undid: add Nova/);
        assert(!(await disabled(redoBtn(page))), "Redo unavailable after undo");
        await removeBody(page, "Mars");
        assert(await disabled(redoBtn(page)), "a new edit kept the redo stack");
        assert((await description(redoBtn(page))).includes(NOTHING_REDO), "Redo reason");
        assert((await label(undoBtn(page))) === "Undo remove Mars", "Undo after a new edit");
        // Undoing the last remaining edit returns to the preset; then nothing is left.
        await clickUndo(page, /Undid: remove Mars\. .* with 2 changes\./);
        await clickUndo(page, /Undid: change Venus's mass/);
        await clickUndo(
          page,
          /Undid: remove Mercury\. The run restarted from day 0 with 0 changes\./,
        );
        assert((await names(page)).includes("Mercury"), "Mercury not restored");
        assert(await disabled(undoBtn(page)), "Undo available with no edits left");
        await waitAutosave(page, 0, []);
        assert(errors.length === 0, errors.join(" | "));
      } finally {
        await context.close();
      }
    },
  );

  await step(
    "undo: every builder edit type undoes by Ctrl+Z and redoes by Shift+Ctrl+Z and Ctrl+Y",
    async () => {
      const { context, page, errors } = await open();
      try {
        const recipe = {
          schema: "space-lab/scenario",
          version: 2,
          name: "Builder edits",
          createdAt: "2026-01-01T00:00:00.000Z",
          appVersion: "test",
          preset: 2,
          edits: [
            { type: "addStar", kind: 1, positionM: [0, 0, 0], velocityMS: [0, 0, 0] },
            { type: "addCompanion", kind: 2, host: "Star 1", separationM: 3e12 },
            { type: "addBody", template: 10, host: "Star 1", orbitM: 1.5e11, massKg: null },
            {
              type: "setState",
              name: "Super-Earth 1",
              positionM: [1.4e11, 0, 0],
              velocityMS: [0, 30000, 0],
            },
            { type: "setStarAge", name: "Star 1", ageS: 1.5e17 },
            { type: "replaceStar", name: "Star 2", kind: 5 },
          ],
        };
        await page.locator('.library input[type="file"]').setInputFiles({
          name: "builder.json",
          mimeType: "application/json",
          buffer: Buffer.from(JSON.stringify(recipe)),
        });
        await button(page, "Load Builder edits").click();
        await waitLive(page, /Loaded “Builder edits”/);
        assert(
          (await names(page)).join() === "Star-1,Star-2-black-hole-,Super-Earth-1",
          `loaded bodies ${await names(page)}`,
        );
        await page.locator("#play-button").focus();
        // Ctrl+Z from a non-text control, one edit at a time, newest first.
        const steps = [
          ["replace Star 2", "Star-1,Star-2,Super-Earth-1", "replaceStar"],
          ["set Star 1's age", "Star-1,Star-2,Super-Earth-1", "setStarAge"],
          ["place Super-Earth 1", "Star-1,Star-2,Super-Earth-1", "setState"],
          ["add a body around Star 1", "Star-1,Star-2", "addBody"],
          ["add a companion star to Star 1", "Star-1", "addCompanion"],
          ["add a star", "", "addStar"],
        ];
        let left = 6;
        for (const [what, bodies, type] of steps) {
          assert((await label(undoBtn(page))) === `Undo ${what}`, `Undo label for ${what}`);
          const from = await mark(page);
          left -= 1;
          await page.keyboard.press("Control+z");
          await waitLive(
            page,
            new RegExp(
              `Undid: ${what.replace(/'/g, "'")}\\. The run restarted from day 0 with ${left} change`,
            ),
          );
          const sent = await editsSince(page, from);
          assert(sent.length === left + 1 && sent[0] === "loadPreset", `undo sent ${sent}`);
          assert(!sent.includes(type), `the undone ${type} was replayed`);
          assert((await names(page)).join() === bodies, `after undo ${what}: ${await names(page)}`);
          assert((await focusedId(page)) === "play-button", "the shortcut moved focus");
        }
        await waitAutosave(page, 2, []);
        assert(await disabled(undoBtn(page)), "Undo available in empty space");

        // A text field keeps Ctrl/Cmd+Z for itself.
        const scenarioName = page.getByLabel(/Scenario name/);
        await scenarioName.fill("draft");
        const before = await mark(page);
        await scenarioName.focus();
        await page.keyboard.press("Control+Shift+z");
        await page.waitForTimeout(300);
        assert((await editsSince(page, before)).length === 0, "redo ran inside a text field");

        // Redo by Shift+Ctrl+Z and Ctrl+Y: each sends exactly the undone edit.
        await page.locator("#play-button").focus();
        const redo = [
          ["Control+Shift+z", "add a star", "addStar", "Star-1"],
          ["Control+y", "add a companion star to Star 1", "addCompanion", "Star-1,Star-2"],
          ["Meta+Shift+z", "add a body around Star 1", "addBody", "Star-1,Star-2,Super-Earth-1"],
        ];
        let count = 0;
        for (const [keys, what, type, bodies] of redo) {
          assert((await label(redoBtn(page))) === `Redo ${what}`, `Redo label for ${what}`);
          const from = await mark(page);
          count += 1;
          await page.keyboard.press(keys);
          await waitLive(
            page,
            new RegExp(`Redid: ${what}\\. The run restarted from day 0 with ${count} change`),
          );
          const sent = await editsSince(page, from);
          assert(sent.join() === type, `${keys} sent ${sent}`);
          assert((await names(page)).join() === bodies, `after redo ${what}: ${await names(page)}`);
        }
        await waitAutosave(page, 2, ["addStar", "addCompanion", "addBody"]);
        assert(
          (await label(redoBtn(page))) === "Redo place Super-Earth 1",
          "the rest of the stack",
        );
        assert(errors.length === 0, errors.join(" | "));
      } finally {
        await context.close();
      }
    },
  );

  await step("undo: a running run pauses first; buttons say Undoing meanwhile", async () => {
    const { context, page, errors } = await open();
    try {
      await removeBody(page, "Mercury");
      await page.evaluate(() => {
        window.__seen = new Set();
        const bar = document.querySelector(".undo-bar");
        new MutationObserver(() => window.__seen.add(bar.textContent ?? "")).observe(bar, {
          childList: true,
          subtree: true,
          characterData: true,
        });
      });
      await page.locator("#play-button").click();
      await button(page, /^\W*pause$/i).waitFor();
      await page.waitForTimeout(400);
      await clickUndo(
        page,
        /Undid: remove Mercury\. The run restarted from day 0 with 0 changes\./,
      );
      await button(page, /^\W*play$/i).waitFor();
      assert((await names(page)).includes("Mercury"), "Mercury not restored");
      const day = await page.locator(".clock-days .num").first().innerText();
      assert(Number(day.replace(/[^\d.]/g, "")) === 0, `run did not restart at day 0: ${day}`);
      const seen = await page.evaluate(() => [...window.__seen].join(" | "));
      assert(/Undoing the last change…/.test(seen), `no busy reason shown: ${seen}`);
      assert(!(await disabled(redoBtn(page))), "Redo unavailable after undoing");
      assert(errors.length === 0, errors.join(" | "));
    } finally {
      await context.close();
    }
  });

  await step("undo: a merged run turns undo and redo off with the reason until Reset", async () => {
    const { context, page, errors } = await open();
    try {
      await removeBody(page, "Mercury");
      await removeBody(page, "Venus");
      await clickUndo(page, /Undid: remove Venus/);
      await page.evaluate(() =>
        window.__deliver({
          type: "merged",
          merges: [{ survivor: "Earth", absorbed: "Mars", timeS: 86_400 }],
        }),
      );
      await page.locator(".undo-bar").getByText(MERGED).waitFor();
      assert(await disabled(undoBtn(page)), "Undo available after a merge");
      assert(await disabled(redoBtn(page)), "Redo available after a merge");
      assert(MERGED.test(await description(undoBtn(page))), "Undo not described by the reason");
      assert(MERGED.test(await description(redoBtn(page))), "Redo not described by the reason");
      const from = await mark(page);
      await undoBtn(page).click({ force: true });
      await waitLive(page, /Can't undo\. Undo and redo are off/);
      await page.locator("#play-button").focus();
      await page.keyboard.press("Control+Shift+z");
      await waitLive(page, /Can't redo\. Undo and redo are off/);
      assert((await editsSince(page, from)).length === 0, "a merged run sent undo edits");
      await button(page, "Reset to the starting system…").first().click();
      await button(page, "Reset and restart").click();
      await waitLive(page, /Starting system restored/);
      assert((await page.locator(".undo-bar").getByText(MERGED).count()) === 0, "reason left");
      assert((await description(undoBtn(page))).includes(NOTHING_UNDO), "after Reset");
      assert(errors.length === 0, errors.join(" | "));
    } finally {
      await context.close();
    }
  });

  const importAndLoad = async (page, recipe) => {
    await page.locator('.library input[type="file"]').setInputFiles({
      name: "scenario.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(recipe)),
    });
    await button(page, `Load ${recipe.name}`).click();
    await waitLive(page, new RegExp(`Loaded “${recipe.name}”`), 30_000);
  };
  const scenario = (name, preset, edits) => ({
    schema: "space-lab/scenario",
    version: 2,
    name,
    createdAt: "2026-01-01T00:00:00.000Z",
    appVersion: "test",
    preset,
    edits,
  });

  await step(
    "undo (CODEX-0074 M1): a run over 64 changes can undo back under the cap",
    async () => {
      const { context, page, errors } = await open();
      try {
        const edits = Array.from({ length: 64 }, (_, k) => ({
          type: "setMass",
          name: "Venus",
          massKg: 4.8e24 + k * 1e21,
        }));
        await importAndLoad(page, scenario("Sixty-four", 0, edits));
        // Wording: a library load's own edits can be undone one by one.
        assert((await label(undoBtn(page))) === "Undo change Venus's mass", "after a library load");
        await removeBody(page, "Mercury");
        await removeBody(page, "Mars");
        assert(!(await disabled(undoBtn(page))), `66 changes: ${await description(undoBtn(page))}`);
        assert((await label(undoBtn(page))) === "Undo remove Mars", "Undo label at 66 changes");
        await page
          .locator(".library")
          .getByText(/more than 64 changes/)
          .first()
          .waitFor();
        await clickUndo(page, /Undid: remove Mars\. .* with 65 changes\./);
        await clickUndo(page, /Undid: remove Mercury\. .* with 64 changes\./);
        // Back under the cap: autosave writes the 64-edit recipe again.
        await waitAutosave(page, 0, Array(64).fill("setMass"));
        assert((await names(page)).includes("Mars"), "Mars not restored");
        assert(errors.length === 0, errors.join(" | "));
      } finally {
        await context.close();
      }
    },
  );

  await step("undo (CODEX-0074 L1): two activations in one task start one replay", async () => {
    const { context, page, errors } = await open();
    try {
      await removeBody(page, "Mercury");
      await removeBody(page, "Venus");
      await addNova(page);
      const from = await mark(page);
      await page.evaluate(() => {
        const u = document.getElementById("undo-button");
        u.click();
        u.click();
      });
      await waitLive(page, /Undid: add Nova/);
      await page.waitForTimeout(500);
      const sent = await editsSince(page, from);
      assert(sent.join() === "loadPreset,removeBody,removeBody", `sent ${sent}`);
      const bodies = await names(page);
      assert(bodies.includes("Earth") && !bodies.includes("Nova"), `bodies ${bodies}`);
      assert((await label(undoBtn(page))) === "Undo remove Venus", "next Undo label");
      assert((await label(redoBtn(page))) === "Redo add Nova", "Redo label");
      assert(errors.length === 0, errors.join(" | "));
    } finally {
      await context.close();
    }
  });

  await step(
    "undo (CODEX-0074 L2): Undo while Play is pending pauses, keeps the stack",
    async () => {
      const { context, page, errors } = await open();
      try {
        await removeBody(page, "Mercury");
        await addNova(page);
        await clickUndo(page, /Undid: add Nova/);
        const from = await mark(page);
        await page.evaluate(() => {
          document.getElementById("play-button").click();
          document.getElementById("undo-button").click();
        });
        await waitLive(page, /Undid: remove Mercury\. .* with 0 changes\.|Could not undo/);
        const said = await live(page);
        assert(/Undid: remove Mercury/.test(said), `undo failed: ${said}`);
        const sent = await page.evaluate((f) => window.__sent.slice(f).map((c) => c.type), from);
        assert(sent.slice(0, 3).join() === "play,pause,loadPreset", `sent ${sent}`);
        await button(page, /^\W*play$/i).waitFor();
        assert((await label(redoBtn(page))) === "Redo remove Mercury", "redo stack dropped");
        assert(errors.length === 0, errors.join(" | "));
      } finally {
        await context.close();
      }
    },
  );

  await step("undo (CODEX-0074 L3): focus lands on the picker when undo removes it", async () => {
    const { context, page, errors } = await open();
    try {
      await addNova(page);
      await page.locator("#body-Nova").focus();
      await page.keyboard.press("Control+z");
      await waitLive(page, /Undid: add Nova/);
      await page.waitForTimeout(200);
      const where = await page.evaluate(() => {
        const a = document.activeElement;
        return { tag: a?.tagName, id: a?.id, checked: a?.checked === true };
      });
      assert(
        where.tag === "INPUT" && where.id.startsWith("body-") && where.checked,
        `focus on ${where.tag}#${where.id}`,
      );
      assert(errors.length === 0, errors.join(" | "));
    } finally {
      await context.close();
    }
  });

  await step(
    "undo (CODEX-0074 L4, L2): a failed undo or redo is shown in the bar; nothing applied keeps redo",
    async () => {
      const { context, page, errors } = await open();
      try {
        await removeBody(page, "Mercury");
        await removeBody(page, "Venus");
        await clickUndo(page, /Undid: remove Venus/);
        // A refused preset load: nothing applied, the run and the log are unchanged.
        await page.evaluate(() => {
          window.__mangle = (c) => (c.type === "loadPreset" ? { ...c, preset: 99 } : c);
        });
        await clickUndo(page, /Could not undo remove Mercury/);
        await page.evaluate(() => {
          window.__mangle = null;
        });
        const error = page.locator(".undo-bar .undo-error");
        await error.getByText(/Could not undo remove Mercury/).waitFor();
        assert(await error.isVisible(), "undo failure not visible");
        assert((await label(redoBtn(page))) === "Redo remove Venus", "redo stack dropped");
        // A refused redo is shown too.
        await page.evaluate(() => {
          window.__mangle = (c) => (c.type === "removeBody" ? { ...c, index: 99 } : c);
        });
        await redoBtn(page).click();
        await waitLive(page, /Could not redo remove Venus/);
        await page.evaluate(() => {
          window.__mangle = null;
        });
        await error.getByText(/Could not redo remove Venus/).waitFor();
        // The next successful change clears it.
        await redoBtn(page).click();
        await waitLive(page, /Redid: remove Venus/);
        assert((await error.count()) === 0, "failure text left after a successful redo");
        assert(errors.length === 0, errors.join(" | "));
      } finally {
        await context.close();
      }
    },
  );

  await step("undo: axe-core finds no serious or critical violations", async () => {
    const { context, page, errors } = await open();
    try {
      await removeBody(page, "Mercury");
      await removeBody(page, "Venus");
      await clickUndo(page, /Undid: remove Venus/);
      await page.evaluate(axeSource);
      const result = await page.evaluate(async () => {
        const r = await window.axe.run(document.querySelector(".undo-bar"));
        return r.violations.map((v) => `${v.impact}: ${v.id}`);
      });
      const blocking = result.filter((v) => /^(serious|critical)/.test(v));
      assert(blocking.length === 0, blocking.join(", "));
      assert(/Undid/.test(await live(page)), "live region lost the undo message");
      assert(errors.length === 0, errors.join(" | "));
    } finally {
      await context.close();
    }
  });
}
