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

const NOTHING_UNDO = "Nothing to undo.";
const NOTHING_EITHER = "Nothing to undo or redo yet.";
const NOTHING_REDO = "Nothing to redo.";
const MERGED = /Undo and redo are off: this run includes a collision/;
const EDIT_TYPES = [
  "loadPreset",
  "reset",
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
  // TASK-0085 (HCI-0080 L1): the verb and the edit sit on two lines of the button.
  const label = async (locator) =>
    (await locator.innerText())
      .replace(/^[↶↷]\s*/, "")
      .replace(/\s+/g, " ")
      .trim();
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
      // TASK-0085 (HCI-0080 L3): one line for both when neither has anything to do.
      const why = await description(undoBtn(page));
      assert(why.includes(NOTHING_EITHER), `Undo reason: ${why}`);
      assert((await description(redoBtn(page))).includes(NOTHING_EITHER), "Redo reason");
      await page.locator(".undo-bar").getByText(NOTHING_EITHER).waitFor();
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
    "undo (TASK-0098): a loaded builder recipe undoes by Ctrl+Z as one step and redoes by Shift+Ctrl+Z, Ctrl+Y and Cmd+Shift+Z",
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
        const types = recipe.edits.map((e) => e.type);
        const loaded = "Star-1,Star-2-black-hole-,Super-Earth-1";
        await page.locator('.library input[type="file"]').setInputFiles({
          name: "builder.json",
          mimeType: "application/json",
          buffer: Buffer.from(JSON.stringify(recipe)),
        });
        await button(page, "Load Builder edits").click();
        await waitLive(page, /Loaded “Builder edits”/);
        assert((await names(page)).join() === loaded, `loaded bodies ${await names(page)}`);
        await page.locator("#play-button").focus();
        const undoLoad = async () => {
          assert(
            (await label(undoBtn(page))) === "Undo load “Builder edits”",
            `Undo label after the load: ${await label(undoBtn(page))}`,
          );
          const from = await mark(page);
          await page.keyboard.press("Control+z");
          await waitLive(
            page,
            /Undid: load “Builder edits”\. The run restarted from day 0 with 0 changes\./,
          );
          const sent = await editsSince(page, from);
          assert(sent.join() === "loadPreset", `undoing the load sent ${sent}`);
          assert((await names(page)).includes("Earth"), `after undo: ${await names(page)}`);
          assert((await focusedId(page)) === "play-button", "the shortcut moved focus");
          assert((await label(redoBtn(page))) === "Redo load “Builder edits”", "Redo label");
          assert(
            (await description(undoBtn(page))).includes(NOTHING_UNDO),
            "the load restored more than the fresh run",
          );
        };
        // Ctrl+Z from a non-text control undoes the whole load in one replay.
        await undoLoad();
        await waitAutosave(page, 0, []);

        // A text field keeps Ctrl/Cmd+Z for itself.
        const scenarioName = page.getByLabel(/Scenario name/);
        await scenarioName.fill("draft");
        const before = await mark(page);
        await scenarioName.focus();
        await page.keyboard.press("Control+Shift+z");
        await page.waitForTimeout(300);
        assert((await editsSince(page, before)).length === 0, "redo ran inside a text field");

        // Each redo shortcut loads the recipe again: its preset, then every builder edit type.
        await page.locator("#play-button").focus();
        for (const keys of ["Control+Shift+z", "Control+y", "Meta+Shift+z"]) {
          const from = await mark(page);
          await page.keyboard.press(keys);
          await waitLive(
            page,
            /Redid: load “Builder edits”\. The run restarted from day 0 with 6 changes\./,
          );
          const sent = await editsSince(page, from);
          assert(sent.join() === ["loadPreset", ...types].join(), `${keys} sent ${sent}`);
          assert((await names(page)).join() === loaded, `after ${keys}: ${await names(page)}`);
          assert((await label(redoBtn(page))) === "Redo", "the redo stack after the load");
          if (keys !== "Meta+Shift+z") await undoLoad();
        }
        await waitAutosave(page, 2, types);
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
      // TASK-0085: the Reset is undoable in general, but not back into a run with a collision.
      assert(
        /Can't undo the reset: the run before it included a collision/.test(
          await description(undoBtn(page)),
        ),
        `after Reset: ${await description(undoBtn(page))}`,
      );
      assert(await disabled(undoBtn(page)), "Undo of the Reset offered into a merged run");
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
        // TASK-0098: a library load is one undo step.
        assert((await label(undoBtn(page))) === "Undo load “Sixty-four”", "after a library load");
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

  await step("undo (TASK-0098): a library load is one undo step; Redo loads it again", async () => {
    const { context, page, errors } = await open();
    try {
      // A name with ” and right-to-left text, shown isolated in <bdi> on the buttons.
      const name = "Two ”stars“ שלום";
      await removeBody(page, "Mercury");
      const recipe = scenario(name, 2, [
        { type: "addStar", kind: 1, positionM: [0, 0, 0], velocityMS: [0, 0, 0] },
        { type: "addCompanion", kind: 0, host: "Star 1", separationM: 3e12 },
      ]);
      await page.locator('.library input[type="file"]').setInputFiles({
        name: "scenario.json",
        mimeType: "application/json",
        buffer: Buffer.from(JSON.stringify(recipe)),
      });
      await button(page, `Load ${name}`).click();
      await button(page, "Load and restart").click(); // the run has a change, so it asks
      await waitLive(page, /Loaded “Two/);
      const undoLoad = `Undo load “${name}”`;
      assert(
        (await label(undoBtn(page))) === undoLoad,
        `after load: ${await label(undoBtn(page))}`,
      );
      const bdi = (b) => b.locator("bdi").allInnerTexts();
      assert(
        (await bdi(undoBtn(page))).join("|") === name,
        `Undo bdi: ${await bdi(undoBtn(page))}`,
      );
      // A learner edit after the load still undoes on its own, then the load as one step.
      await page.locator("#body-Star-2").check();
      await button(page, /^Remove Star 2…/).click();
      await button(page, /Remove Star 2 and restart/).click();
      await page.locator("#body-Star-2").waitFor({ state: "detached" });
      assert((await label(undoBtn(page))) === "Undo remove Star 2", "edit after the load");
      let from = await mark(page);
      await clickUndo(page, /Undid: remove Star 2\. .* with 2 changes\./);
      let sent = await editsSince(page, from);
      assert(sent.join() === "loadPreset,addStar,addCompanion", `undo after load sent ${sent}`);
      assert(
        (await label(undoBtn(page))) === undoLoad,
        `back to the load: ${await label(undoBtn(page))}`,
      );

      from = await mark(page);
      await clickUndo(
        page,
        new RegExp(`Undid: load “${name}”\\. The run restarted from day 0 with 1 change\\.`),
      );
      sent = await editsSince(page, from);
      assert(sent.join() === "loadPreset,removeBody", `undoing the load sent ${sent}`);
      const bodies = await names(page);
      assert(bodies.includes("Earth") && !bodies.includes("Mercury"), `restored ${bodies}`);
      assert((await label(undoBtn(page))) === "Undo remove Mercury", "the edit before the load");
      assert((await label(redoBtn(page))) === `Redo load “${name}”`, "Redo label");
      assert(
        (await bdi(redoBtn(page))).join("|") === name,
        `Redo bdi: ${await bdi(redoBtn(page))}`,
      );
      await waitAutosave(page, 0, ["removeBody"]);

      from = await mark(page);
      await redoBtn(page).click();
      await waitLive(page, new RegExp(`Redid: load “${name}”\\. .* with 2 changes\\.`));
      sent = await editsSince(page, from);
      assert(sent.join() === "loadPreset,addStar,addCompanion", `redoing the load sent ${sent}`);
      assert((await names(page)).join() === "Star-1,Star-2", `after redo: ${await names(page)}`);
      assert((await label(undoBtn(page))) === undoLoad, "the redone load is one step again");
      assert((await label(redoBtn(page))) === "Redo remove Star 2", "the rest of the stack");
      await waitAutosave(page, 2, ["addStar", "addCompanion"]);
      // And the redone load still undoes back to the run before it.
      await clickUndo(page, new RegExp(`Undid: load “${name}”\\. .* with 1 change\\.`));
      assert((await label(undoBtn(page))) === "Undo remove Mercury", "after undoing the redo");
      assert(errors.length === 0, errors.join(" | "));
    } finally {
      await context.close();
    }
  });

  await step(
    "undo (TASK-0105): the Library line drops “Loaded …” after a later edit or an undo of the load; Redo re-applies the saved view",
    async () => {
      const { context, page, errors } = await open();
      try {
        const libStatus = () => page.locator("#library-status").innerText();
        const recipe = {
          ...scenario("Pair", 2, [
            { type: "addStar", kind: 1, positionM: [0, 0, 0], velocityMS: [0, 0, 0] },
            { type: "addCompanion", kind: 0, host: "Star 1", separationM: 3e12 },
          ]),
          view: { selected: "Star 2", trueScale: true },
        };
        await importAndLoad(page, recipe);
        assert(/^Loaded “Pair”/.test(await libStatus()), `after load: "${await libStatus()}"`);
        // A later edit: the line no longer describes the run.
        await page.locator("#body-Star-2").check();
        await button(page, /^Remove Star 2…/).click();
        await button(page, /Remove Star 2 and restart/).click();
        await page.locator("#body-Star-2").waitFor({ state: "detached" });
        assert(!/Loaded/.test(await libStatus()), `after an edit: "${await libStatus()}"`);
        await clickUndo(page, /^Undid: /);
        // Load again (the run is the loaded one, so it asks first), then undo the load itself.
        await page.locator('.library input[type="file"]').setInputFiles({
          name: "scenario.json",
          mimeType: "application/json",
          buffer: Buffer.from(JSON.stringify(recipe)),
        });
        // TASK-0106: each import adds a library row, so wait for the second "Load Pair" (else the
        // click races the list refresh and is ambiguous on a loaded machine); both are the same.
        const loads = button(page, "Load Pair");
        await page.waitForFunction(
          () => document.querySelectorAll('button[aria-label="Load Pair"]').length === 2,
        );
        await loads.first().click();
        await button(page, "Load and restart").click();
        await page.waitForFunction(() =>
          /^Loaded “Pair”/.test(document.getElementById("library-status")?.textContent ?? ""),
        );
        await clickUndo(page, /Undid: load “Pair”/);
        assert(!/Loaded/.test(await libStatus()), `after undoing the load: "${await libStatus()}"`);
        // Undoing the second load restores the first (the same bodies). Change the view, then
        // redo the load: its saved view comes back.
        await page.locator("#body-Star-1").check();
        await page.getByRole("radio", { name: "Enhanced" }).check();
        await redoBtn(page).click();
        await waitLive(page, /Redid: load “Pair”/);
        await page.locator("#body-Star-2").waitFor();
        assert(await page.locator("#body-Star-2").isChecked(), "Redo did not select Star 2");
        assert(
          await page.getByRole("radio", { name: "True scale" }).isChecked(),
          "Redo did not restore True scale",
        );
        assert(errors.length === 0, errors.join(" | "));
      } finally {
        await context.close();
      }
    },
  );

  await step(
    "undo (TASK-0098): a load that stopped part way undoes as one step; Redo loads what applied",
    async () => {
      const { context, page, errors } = await open();
      try {
        // The worker refuses the companion for real (no body 99), so the load stops at step 3.
        await page.evaluate(() => {
          window.__mangle = (c) => (c.type === "addCompanion" ? { ...c, host: 99 } : c);
        });
        await page.locator('.library input[type="file"]').setInputFiles({
          name: "scenario.json",
          mimeType: "application/json",
          buffer: Buffer.from(
            JSON.stringify({
              ...scenario("Half", 2, [
                { type: "addStar", kind: 1, positionM: [0, 0, 0], velocityMS: [0, 0, 0] },
                { type: "addCompanion", kind: 0, host: "Star 1", separationM: 3e12 },
              ]),
              // TASK-0105: a load that stopped part way applies no view, nor does its Redo.
              view: { trueScale: true },
            }),
          ),
        });
        await button(page, "Load Half").click();
        await waitLive(page, /Stopped at step 3 of 3\./);
        await page.evaluate(() => {
          window.__mangle = null;
        });
        assert((await names(page)).join() === "Star-1", `partial load: ${await names(page)}`);
        assert(
          (await label(undoBtn(page))) === "Undo load “Half”",
          `after a partial load: ${await label(undoBtn(page))}`,
        );
        let from = await mark(page);
        await clickUndo(page, /Undid: load “Half”\. .* with 0 changes\./);
        let sent = await editsSince(page, from);
        assert(sent.join() === "loadPreset", `undoing the partial load sent ${sent}`);
        assert((await names(page)).includes("Earth"), "solar system not back");
        // TASK-0105: the Library line about the partial run goes with it.
        const libLine = await page.locator("#library-status").textContent();
        assert(!/Stopped at step/.test(libLine), `after undoing the partial load: "${libLine}"`);
        from = await mark(page);
        await redoBtn(page).click();
        await waitLive(page, /Redid: load “Half”\. .* with 1 change\./);
        sent = await editsSince(page, from);
        assert(sent.join() === "loadPreset,addStar", `redo sent ${sent}`);
        assert((await names(page)).join() === "Star-1", `after redo: ${await names(page)}`);
        assert(
          await page.getByRole("radio", { name: "Enhanced" }).isChecked(),
          "Redo of a partial load applied its view",
        );
        assert(errors.length === 0, errors.join(" | "));
      } finally {
        await context.close();
      }
    },
  );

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

  // ---------- TASK-0085: one undo step per learner action; HCI-0080 M6, L1-L3 ----------
  const loadEmpty = async (page) => {
    await button(page, "Load Empty space…").click();
    await button(page, "Load and restart").click();
    await page.getByRole("heading", { name: "Empty space", level: 2 }).waitFor();
  };
  const placeByCanvas = async (page) => {
    await button(page, "Add a planet, moon or small body…").click();
    await page.getByLabel("Body", { exact: true }).selectOption({ label: "Mini-Neptune" });
    await page.getByLabel("Orbits", { exact: true }).selectOption({ label: "Star 1 (star)" });
    await button(page, "Place in view instead…").click();
    await page.getByRole("region", { name: "Place Mini-Neptune" }).waitFor();
    const box = await page.locator(".viewport-frame canvas").nth(1).boundingBox();
    assert(box, "no view canvas");
    await page.mouse.click(box.x + box.width * 0.3, box.y + box.height * 0.5);
    await waitLive(page, /Mini-Neptune 1 placed .* au from Star 1/);
  };

  await step("undo (TASK-0085): a canvas placement undoes and redoes as one step", async () => {
    const { context, page, errors } = await open();
    try {
      await loadEmpty(page);
      await button(page, "Add a star…").first().click();
      await button(page, /^Add Sun-like star at these coordinates/).click();
      await waitLive(page, /Star 1 added/);
      await placeByCanvas(page);
      assert((await label(undoBtn(page))) === "Undo place Mini-Neptune 1", "Undo label");
      let from = await mark(page);
      await clickUndo(page, /Undid: place Mini-Neptune 1\. .* with 1 change\./);
      let sent = await editsSince(page, from);
      assert(sent.join() === "loadPreset,addStar", `one undo sent ${sent}`);
      assert((await names(page)).join() === "Star-1", `after one undo: ${await names(page)}`);
      assert((await label(redoBtn(page))) === "Redo place Mini-Neptune 1", "Redo label");
      assert((await label(undoBtn(page))) === "Undo add a star", "next Undo label");
      await waitAutosave(page, 2, ["addStar"]);

      from = await mark(page);
      await redoBtn(page).click();
      await waitLive(page, /Redid: place Mini-Neptune 1\. .* with 3 changes\./);
      sent = await editsSince(page, from);
      assert(sent.join() === "addBody,setState", `one redo sent ${sent}`);
      assert((await names(page)).includes("Mini-Neptune-1"), "placement not redone");
      assert((await label(undoBtn(page))) === "Undo place Mini-Neptune 1", "redo kept one step");
      await waitAutosave(page, 2, ["addStar", "addBody", "setState"]);

      // A later edit's undo rebuilds the log; the placement stays one step.
      await page.locator("#body-Star-1").check();
      await button(page, /^Remove Star 1…/).click();
      await button(page, /Remove Star 1 and restart/).click();
      await page.locator("#body-Star-1").waitFor({ state: "detached" });
      await clickUndo(page, /Undid: remove Star 1\. .* with 3 changes\./);
      assert(
        (await label(undoBtn(page))) === "Undo place Mini-Neptune 1",
        `after a rebuild: ${await label(undoBtn(page))}`,
      );
      from = await mark(page);
      await clickUndo(page, /Undid: place Mini-Neptune 1\. .* with 1 change\./);
      sent = await editsSince(page, from);
      assert(sent.join() === "loadPreset,addStar", `undo after rebuild sent ${sent}`);
      assert(errors.length === 0, errors.join(" | "));
    } finally {
      await context.close();
    }
  });

  await step(
    "undo (TASK-0085): Reset and a change of starting system undo as one step each",
    async () => {
      const { context, page, errors } = await open();
      try {
        await removeBody(page, "Mercury");
        await removeBody(page, "Venus");
        await button(page, "Reset to the starting system…").first().click();
        await button(page, "Reset and restart").click();
        await waitLive(page, /Starting system restored/);
        assert((await label(undoBtn(page))) === "Undo reset", "Undo label after Reset");
        let from = await mark(page);
        await clickUndo(page, /Undid: reset\. The run restarted from day 0 with 2 changes\./);
        let sent = await editsSince(page, from);
        assert(sent.join() === "loadPreset,removeBody,removeBody", `undo reset sent ${sent}`);
        const bodies = await names(page);
        assert(!bodies.includes("Mercury") && !bodies.includes("Venus"), `bodies ${bodies}`);
        assert((await label(undoBtn(page))) === "Undo remove Venus", "edits before the Reset");
        assert((await label(redoBtn(page))) === "Redo reset", "Redo label");
        await waitAutosave(page, 0, ["removeBody", "removeBody"]);

        from = await mark(page);
        await redoBtn(page).click();
        await waitLive(page, /Redid: reset\. .* with 0 changes\./);
        sent = await editsSince(page, from);
        assert(sent.join() === "reset", `redo reset sent ${sent}`);
        assert((await names(page)).includes("Mercury"), "Mercury not back after redo");
        assert((await focusedId(page)) === "redo-button", "focus left the Redo button");
        await waitAutosave(page, 0, []);

        // A change of starting system, then undo it and the Reset before it.
        await loadEmpty(page);
        assert(
          (await label(undoBtn(page))) === "Undo change starting system to Empty space",
          `Undo label after a system change: ${await label(undoBtn(page))}`,
        );
        from = await mark(page);
        await clickUndo(page, /Undid: change starting system to Empty space\. .* 0 changes\./);
        sent = await editsSince(page, from);
        assert(sent.join() === "loadPreset", `undo system change sent ${sent}`);
        assert((await names(page)).includes("Earth"), "solar system not back");
        assert((await label(undoBtn(page))) === "Undo reset", "the Reset is next");
        await clickUndo(page, /Undid: reset\. .* with 2 changes\./);
        assert(!(await names(page)).includes("Venus"), "Venus back after undoing the Reset");
        await waitAutosave(page, 0, ["removeBody", "removeBody"]);
        assert(errors.length === 0, errors.join(" | "));
      } finally {
        await context.close();
      }
    },
  );

  await step(
    "undo (HCI-0080 M6): once time has run, labels say restart and the shortcut asks first",
    async () => {
      const { context, page, errors } = await open();
      try {
        await removeBody(page, "Mercury");
        assert((await label(undoBtn(page))) === "Undo remove Mercury", "day 0 label");
        await page.locator("#play-button").click();
        await button(page, /^\W*pause$/i).waitFor();
        await page.waitForTimeout(400);
        assert(
          (await label(undoBtn(page))) === "Undo remove Mercury and restart",
          `running label: ${await label(undoBtn(page))}`,
        );
        const from = await mark(page);
        await page.locator("#play-button").focus();
        await page.keyboard.press("Control+z");
        // TASK-0097 (CLAUDE-0093 L1): on a running run the question pauses it first.
        const ask = /Paused at day [\d.]+\. Undo restarts this run at day 0\. Press Ctrl\+Z again/;
        await waitLive(page, ask);
        await page.locator(".undo-bar .undo-confirm").getByText(ask).waitFor();
        assert((await editsSince(page, from)).length === 0, "the first Ctrl+Z sent edits");
        // Another key withdraws the question; the next Ctrl+Z asks again.
        await page.keyboard.press("Escape");
        await page.locator(".undo-bar .undo-confirm").waitFor({ state: "detached" });
        await page.keyboard.press("Control+z");
        await page.locator(".undo-bar .undo-confirm").waitFor();
        assert((await editsSince(page, from)).length === 0, "a withdrawn question went ahead");
        // The same shortcut again goes ahead.
        await page.keyboard.press("Control+z");
        await waitLive(page, /Undid: remove Mercury\. The run restarted from day 0/);
        assert((await editsSince(page, from))[0] === "loadPreset", "second Ctrl+Z did not undo");
        assert((await page.locator(".undo-bar .undo-confirm").count()) === 0, "question left");
        // At day 0 nothing is lost: plain labels, and the shortcut acts at once.
        assert((await label(redoBtn(page))) === "Redo remove Mercury", "day 0 Redo label");
        const again = await mark(page);
        await page.keyboard.press("Control+Shift+z");
        await waitLive(page, /Redid: remove Mercury/);
        assert((await editsSince(page, again)).join() === "removeBody", "redo at day 0");
        assert(errors.length === 0, errors.join(" | "));
      } finally {
        await context.close();
      }
    },
  );

  // ---------- TASK-0097: CLAUDE-0093 L1, L2 (the shortcut's question) ----------
  const clockDay = async (page) =>
    Number((await page.locator(".clock-days .num").first().innerText()).replace(/[^\d.]/g, ""));
  const askLine = (page) => page.locator("#undo-confirm");
  const withdrawnLine = (page) => page.locator("#undo-withdrawn");
  /** Removes Mercury, runs for a moment and pauses, then arms the question with Ctrl+Z. */
  const armPaused = async (page) => {
    await removeBody(page, "Mercury");
    await page.locator("#play-button").click();
    await button(page, /^\W*pause$/i).waitFor();
    await page.waitForTimeout(400);
    await button(page, /^\W*pause$/i).click();
    await button(page, /^\W*play$/i).waitFor();
    await page.locator("#play-button").focus();
    await page.keyboard.press("Control+z");
    await askLine(page)
      .getByText(/Undo restarts this run at day 0 \(now day [\d.]+\)/)
      .waitFor();
  };

  await step(
    "undo (CLAUDE-0093 L1): the shortcut's question pauses a running run, so its day stays true",
    async () => {
      const { context, page, errors } = await open();
      try {
        await removeBody(page, "Mercury");
        await page.locator("#play-button").click();
        await button(page, /^\W*pause$/i).waitFor();
        await page.waitForTimeout(400);
        const from = await mark(page);
        await page.locator("#play-button").focus();
        await page.keyboard.press("Control+z");
        const ask =
          /Paused at day ([\d.]+)\. Undo restarts this run at day 0\. Press Ctrl\+Z again, or choose Undo, to go ahead, or Play to keep running\./;
        await waitLive(page, ask);
        await button(page, /^\W*play$/i).waitFor();
        const shown = await askLine(page).innerText();
        const day = await clockDay(page);
        await page.waitForTimeout(1000);
        assert((await askLine(page).innerText()) === shown, "the question changed while paused");
        assert((await clockDay(page)) === day, `the run kept going: day ${day}, then later`);
        const said = Number(ask.exec(shown)?.[1]);
        assert(Math.abs(said - day) < 0.06, `question says day ${said}, clock says ${day}`);
        assert((await editsSince(page, from)).length === 0, "arming sent edits");
        await page.keyboard.press("Control+z");
        await waitLive(page, /Undid: remove Mercury\. The run restarted from day 0/);
        assert(errors.length === 0, errors.join(" | "));
      } finally {
        await context.close();
      }
    },
  );

  await step(
    "undo (CLAUDE-0093 L2): a question Undo can no longer honour is withdrawn with the reason",
    async () => {
      // A merge: Undo turns off with no change of revision.
      let { context, page, errors } = await open();
      try {
        await armPaused(page);
        const from = await mark(page);
        await page.evaluate(() =>
          window.__deliver({
            type: "merged",
            merges: [{ survivor: "Earth", absorbed: "Mars", timeS: 86_400 }],
          }),
        );
        const why =
          /The question to undo is withdrawn\. Undo and redo are off: this run includes a collision/;
        await withdrawnLine(page).getByText(why).waitFor();
        await waitLive(page, why);
        await askLine(page).waitFor({ state: "detached" });
        // The next Ctrl+Z refuses with the reason and clears the note.
        await page.keyboard.press("Control+z");
        await waitLive(page, /Can't undo\. Undo and redo are off/);
        await withdrawnLine(page).waitFor({ state: "detached" });
        assert((await editsSince(page, from)).length === 0, "a withdrawn question sent edits");
        assert(errors.length === 0, errors.join(" | "));
      } finally {
        await context.close();
      }

      // Engine loss: Undo is blocked.
      ({ context, page, errors } = await open());
      try {
        await armPaused(page);
        await page.evaluate(() =>
          window.__deliver({ type: "halted", code: "load", message: "Test stop." }),
        );
        const why = /The question to undo is withdrawn\. \S/;
        await withdrawnLine(page).getByText(why).waitFor();
        await waitLive(page, why);
        await askLine(page).waitFor({ state: "detached" });
        // A pointer press clears the note.
        await page.mouse.click(5, 5);
        await withdrawnLine(page).waitFor({ state: "detached" });
      } finally {
        await context.close();
      }

      // An edit made without a key or pointer press (here a synthetic click) moves the log on.
      ({ context, page, errors } = await open());
      try {
        await armPaused(page);
        await page.locator("#body-Venus").dispatchEvent("click");
        await button(page, /^Remove Venus…/).dispatchEvent("click");
        await button(page, /Remove Venus and restart/).dispatchEvent("click");
        await page.locator("#body-Venus").waitFor({ state: "detached" });
        const why =
          /The question to undo is withdrawn\. The run changed after you pressed Ctrl\+Z, so Undo now stands for a different change\./;
        await withdrawnLine(page).getByText(why).waitFor();
        await waitLive(page, why);
        await askLine(page).waitFor({ state: "detached" });
        assert(errors.length === 0, errors.join(" | "));
      } finally {
        await context.close();
      }
    },
  );

  await step(
    "undo (HCI-0080 L1-L3): Redo stays put, keys are shown, a fresh bar is one line",
    async () => {
      const { context, page, errors } = await open();
      try {
        const bar = page.locator(".undo-bar");
        const fresh = await bar.boundingBox();
        assert(fresh && fresh.height < 110, `fresh bar is ${fresh?.height} px tall`);
        assert((await bar.locator("p").count()) === 1, "more than one line on a fresh bar");
        assert((await bar.locator("kbd").count()) === 0, "keys shown with nothing to do");
        const x0 = (await redoBtn(page).boundingBox()).x;
        await removeBody(page, "Mercury");
        const keys = await bar.locator("kbd").allInnerTexts();
        assert(
          keys.length === 2 &&
            /^(Ctrl|Cmd)\+Z$/.test(keys[0]) &&
            /^Shift\+(Ctrl|Cmd)\+Z$/.test(keys[1]),
          `keys shown: ${keys}`,
        );
        assert(await bar.locator("kbd").first().isVisible(), "keys not visible");
        const x1 = (await redoBtn(page).boundingBox()).x;
        await doubleMass(page, "Venus");
        const x2 = (await redoBtn(page).boundingBox()).x;
        assert(x0 === x1 && x1 === x2, `Redo moved: ${x0}, ${x1}, ${x2}`);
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
