// CODEX-APP-M1c #1, #2 and #4 (fixed in TASK-0062). Called from smoke.mjs with its browser, URL and
// step(). Reproductions follow the reviewer's scripts (pw-host.mjs, pw-autosave.mjs).
// - #1: the open Build forms keep their host by name. After a removal they still target the body
//   the learner picked; a host that is gone is said at the field and nothing is sent.
// - #2: when the run cannot be autosaved (over 64 changes), the Library says so until the next
//   autosave succeeds, and the last good autosave is not touched.
// - #4: an autosave this build cannot open (a newer version) is kept until the learner lets
//   autosave replace it.
// - TASK-0069 and its review (CLAUDE-0069 L1–L4): autosave waits for the startup slot read, keeps
//   an offered session until the next change, survives Retry, and still reports a failed save.

const INSTRUMENT = () => {
  window.__sent = [];
  window.Worker = class extends Worker {
    postMessage(cmd) {
      if (cmd.type === "init") window.failWorker = () => this.dispatchEvent(new Event("error"));
      window.__sent.push(cmd);
      super.postMessage(cmd);
    }
  };
};

// Intercept just the first autosave transaction. Delay delivery to the UI, not the
// commit itself, so the test can inspect the real slot while the UI is waiting.
// "get"/"put": hold the completion. "abort": abort the read. "put-abort": abort the write (it
// never commits) and hold delivery of the abort.
const interceptSlot = (mode) => {
  const proto = IDBObjectStore.prototype;
  const method = mode.startsWith("put") ? "put" : "get";
  const original = proto[method];
  proto[method] = function (arg) {
    const request = original.call(this, arg);
    if ((method === "put" ? arg.id : arg) !== "autosave") return request;
    proto[method] = original;
    const tx = this.transaction;
    if (mode === "abort") {
      tx.abort();
    } else {
      const type = mode === "put-abort" ? "abort" : "complete";
      tx.addEventListener(
        type,
        (event) => {
          event.stopImmediatePropagation();
          window.releaseSlot = () => (type === "abort" ? tx.onabort(event) : tx.oncomplete(event));
        },
        true,
      );
      if (mode === "put-abort") tx.abort();
    }
    return request;
  };
};

const recipe = (name, version, edits) => ({
  schema: "space-lab/scenario",
  version,
  name,
  createdAt: "2026-01-01T00:00:00.000Z",
  appVersion: "test",
  preset: 0,
  edits,
});

export async function runReviewAppFixTests({ browser, url, step }) {
  const assert = (ok, message) => {
    if (!ok) throw new Error(message);
  };
  const button = (page, name) => page.getByRole("button", { name });
  /** Opens the app; `seed` rows are written to IndexedDB first, before App mounts. */
  const open = async (seed = [], intercept) => {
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
    if (seed.length > 0) {
      await page.goto(`${url}#/stars`); // same origin; the sandbox App is not mounted yet
      await page.evaluate(async (rows) => {
        const db = await new Promise((resolve, reject) => {
          const r = indexedDB.open("space-lab", 1);
          r.onupgradeneeded = () =>
            r.result.createObjectStore("scenarios", { keyPath: "id", autoIncrement: true });
          r.onsuccess = () => resolve(r.result);
          r.onerror = () => reject(r.error);
        });
        await new Promise((resolve, reject) => {
          const t = db.transaction("scenarios", "readwrite");
          for (const row of rows) t.objectStore("scenarios").put(row);
          t.oncomplete = resolve;
          t.onabort = () => reject(t.error);
        });
        db.close();
      }, seed);
      if (intercept) await page.addInitScript(interceptSlot, intercept);
      await page.goto(url);
      await page.reload();
    } else {
      await page.goto(url);
    }
    await page.locator("#play-button:enabled").waitFor({ timeout: 15_000 });
    return { context, page, errors };
  };
  const autosaveRow = (page) =>
    page.evaluate(async () => {
      const db = await new Promise((resolve, reject) => {
        const r = indexedDB.open("space-lab", 1);
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error);
      });
      const row = await new Promise((resolve) => {
        const t = db.transaction("scenarios");
        const q = t.objectStore("scenarios").get("autosave");
        t.oncomplete = () => resolve(q.result ?? null);
      });
      db.close();
      return row;
    });
  const waitForSaved = async (page, count) => {
    for (let i = 0; i < 50; i++) {
      const row = await autosaveRow(page);
      if (row?.scenario.edits.length === count) return row.scenario;
      await page.waitForTimeout(100);
    }
    throw new Error(`Expected an autosave with ${count} edits`);
  };
  const afterPaint = (page) =>
    page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    );
  const removeBody = async (page, name) => {
    const radio = page.locator(`#body-${name.replace(/\W+/g, "-")}`);
    await radio.check();
    await button(page, new RegExp(`^Remove ${name}…`)).click();
    await button(page, new RegExp(`Remove ${name} and restart`)).click();
    await radio.waitFor({ state: "detached" });
  };
  const live = (page) => page.locator('p.sr-only[aria-live="polite"]').textContent();
  const sent = (page, type) =>
    page.evaluate((t) => window.__sent.filter((c) => c.type === t), type);
  const waitLive = (page, pattern) =>
    page.waitForFunction(
      (src) =>
        new RegExp(src).test(
          document.querySelector('p.sr-only[aria-live="polite"]')?.textContent ?? "",
        ),
      pattern.source,
    );

  await step(
    "CODEX-APP-M1c #1: the body form keeps its host by name across a removal",
    async () => {
      const { context, page, errors } = await open();
      try {
        await button(page, "Add a planet, moon or small body…").click();
        const orbits = page.getByLabel("Orbits", { exact: true });
        await orbits.selectOption({ label: "Earth" });
        await removeBody(page, "Mercury"); // Earth moves from index 3 to 2
        const shown = await orbits.evaluate((s) => s.selectedOptions[0]?.textContent);
        assert(shown === "Earth", `the host select shows ${shown}`);
        await page.locator(".build-form button[type=submit]").click();
        await waitLive(page, /Super-Earth 1 added/);
        const add = (await sent(page, "addBody")).at(-1);
        assert(add?.host === 2, `addBody host ${add?.host}, expected Earth at index 2`);
        assert(errors.length === 0, errors.join(" | "));
      } finally {
        await context.close();
      }
    },
  );

  await step("CODEX-APP-M1c #1: a removed host is said at the field; nothing is sent", async () => {
    const { context, page, errors } = await open();
    try {
      await button(page, "Add a planet, moon or small body…").click();
      const orbits = page.getByLabel("Orbits", { exact: true });
      await orbits.selectOption({ label: "Mars" });
      await removeBody(page, "Mars");
      const message = "Mars is no longer in the system. Choose another host.";
      const describedBy = await orbits.getAttribute("aria-describedby");
      const fieldError = await page.locator(`[id="${describedBy}"]`).textContent();
      assert(fieldError === message, `field error: ${fieldError}`);
      assert((await orbits.getAttribute("aria-invalid")) === "true", "select not invalid");
      const shown = await orbits.evaluate((s) => s.selectedOptions[0]?.textContent);
      assert(/^Mars \(no longer in the system\)$/.test(shown ?? ""), `select shows ${shown}`);
      const before = (await sent(page, "addBody")).length;
      await page.locator(".build-form button[type=submit]").click();
      await waitLive(page, /^Not applied\. Mars is no longer in the system/);
      assert(
        await orbits.evaluate((s) => document.activeElement === s),
        "focus not on the host field",
      );
      // Placing in the view is refused the same way.
      await button(page, "Place in view instead…").click();
      assert((await page.getByRole("region", { name: /^Place / }).count()) === 0, "placing");
      assert((await sent(page, "addBody")).length === before, "a command was sent");
      // Choosing another host clears the error and adds around it.
      await orbits.selectOption({ label: "Earth" });
      assert((await page.locator(`[id="${describedBy}"]`).textContent()) === "", "error kept");
      assert(errors.length === 0, errors.join(" | "));
    } finally {
      await context.close();
    }
  });

  await step("CODEX-APP-M1c #1: the companion form refuses a removed host aloud", async () => {
    const { context, page, errors } = await open();
    try {
      await button(page, "Add a star…").first().click();
      await page.getByLabel("x in au", { exact: true }).fill("40");
      await button(page, /^Add Sun-like star at these coordinates/).click();
      await page.locator("#body-Star-1:focus").waitFor();
      await button(page, "Add a companion star…").click();
      const host = page.getByLabel("Companion of", { exact: true });
      assert((await host.inputValue()) === "Star 1", `companion host ${await host.inputValue()}`);
      await removeBody(page, "Star 1");
      const describedBy = await host.getAttribute("aria-describedby");
      const fieldError = await page.locator(`[id="${describedBy}"]`).textContent();
      assert(/^Star 1 is no longer in the system\./.test(fieldError ?? ""), `error ${fieldError}`);
      await button(page, "Add companion and restart").click();
      await waitLive(page, /^Not applied\. Star 1 is no longer in the system/);
      assert((await sent(page, "addCompanion")).length === 0, "addCompanion sent");
      assert(errors.length === 0, errors.join(" | "));
    } finally {
      await context.close();
    }
  });

  await step("CODEX-APP-M1c #4: an autosave from a newer version is kept", async () => {
    const newer = recipe("From a newer build", 3, [{ type: "removeBody", name: "Mercury" }]);
    const { context, page, errors } = await open([{ id: "autosave", scenario: newer }]);
    try {
      const notice = page.locator(".lib-autosave-off");
      await notice.getByText(/^Autosave is off: the autosaved session cannot be opened/).waitFor();
      await removeBody(page, "Venus");
      await page.waitForTimeout(500); // autosave is asynchronous (IndexedDB)
      let row = await autosaveRow(page);
      assert(row?.scenario?.version === 3, `autosave replaced: ${JSON.stringify(row)}`);
      await button(page, "Let autosave replace it").click();
      await waitLive(page, /^Autosave is on\./);
      assert((await notice.count()) === 0, "the notice stayed");
      // CLAUDE-0069 L3: the click itself writes nothing; the next change does.
      await page.waitForTimeout(500);
      row = await autosaveRow(page);
      assert(row?.scenario?.version === 3, `the click replaced the save: ${JSON.stringify(row)}`);
      await removeBody(page, "Mars");
      await page.waitForFunction(() => document.querySelector("#body-Mars") === null, null);
      for (let t = 0; t < 30; t++) {
        row = await autosaveRow(page);
        if (row?.scenario?.version === 2) break;
        await page.waitForTimeout(100);
      }
      assert(row?.scenario?.version === 2, `autosave did not resume: ${JSON.stringify(row)}`);
      const names = row.scenario.edits.map((e) => e.name).join(",");
      assert(names === "Venus,Mars", `autosaved edits ${names}`);
      assert(errors.length === 0, errors.join(" | "));
    } finally {
      await context.close();
    }
  });

  await step("TASK-0069 H1: edits wait for the startup slot read", async () => {
    const newer = recipe("Future", 3, []);
    const { context, page, errors } = await open([{ id: "autosave", scenario: newer }], "get");
    try {
      await page.waitForFunction(() => !!window.releaseSlot);
      await removeBody(page, "Mercury");
      await afterPaint(page);
      assert((await autosaveRow(page)).scenario.version === 3, "wrote before reading the slot");
      await page.evaluate(() => window.releaseSlot());
      await button(page, "Let autosave replace it").waitFor();
      assert((await autosaveRow(page)).scenario.version === 3, "replaced a newer save");
      assert(errors.length === 0, errors.join(" | "));
    } finally {
      await context.close();
    }
  });

  await step("CLAUDE-0069 L1: an edit during the read keeps the offered session", async () => {
    const saved = recipe("Kept", 2, [{ type: "removeBody", name: "Mars" }]);
    const { context, page, errors } = await open([{ id: "autosave", scenario: saved }], "get");
    try {
      await page.waitForFunction(() => !!window.releaseSlot);
      await removeBody(page, "Mercury");
      await page.evaluate(() => window.releaseSlot());
      await button(page, "Restore last session").waitFor();
      await page.waitForTimeout(500); // autosave is asynchronous (IndexedDB)
      let row = await autosaveRow(page);
      assert(row.scenario.name === "Kept", `replaced the offered session: ${row.scenario.name}`);
      await button(page, "Dismiss").click();
      await waitLive(page, /^Last session dismissed\. It is replaced after your next change\./);
      await removeBody(page, "Venus");
      row = { scenario: await waitForSaved(page, 2) };
      const names = row.scenario.edits.map((e) => e.name).join(",");
      assert(names === "Mercury,Venus", `autosaved edits ${names}`);
      assert(errors.length === 0, errors.join(" | "));
    } finally {
      await context.close();
    }
  });

  await step("TASK-0069 H1: an aborted read keeps autosave off", async () => {
    const saved = recipe("Kept", 2, [{ type: "removeBody", name: "Mars" }]);
    const { context, page, errors } = await open([{ id: "autosave", scenario: saved }], "abort");
    try {
      await removeBody(page, "Mercury");
      await afterPaint(page);
      assert((await autosaveRow(page)).scenario.name === "Kept", "wrote after read failure");
      await page
        .locator(".lib-autosave-off")
        .getByText(/Local storage failed.* Reload the page to check the autosave again\./)
        .waitFor();
      assert(errors.length === 0, errors.join(" | "));
    } finally {
      await context.close();
    }
  });

  await step("TASK-0069 H2: Retry preserves the autosave slot until an edit", async () => {
    const stars = [0, 3e9].map((x) => ({
      type: "addStar",
      kind: 0,
      positionM: [x, 0, 0],
      velocityMS: [0, 0, 0],
    }));
    const { context, page, errors } = await open([
      { id: 1, scenario: { ...recipe("Pair", 2, stars), preset: 2 } },
    ]);
    try {
      await button(page, "Load Pair").click();
      await waitForSaved(page, 2);
      await page.locator("#play-button").click();
      await page
        .locator(".library")
        .getByText(/This run includes a collision/)
        .waitFor();
      // TASK-0108: a collision with no later edit is saveable, so autosave records it once; the
      // slot Retry must preserve is that save.
      let saved = null;
      for (let i = 0; i < 50 && !saved; i++) {
        const row = await autosaveRow(page);
        if (row?.scenario.expectedMerge) saved = row.scenario;
        else await page.waitForTimeout(100);
      }
      assert(saved?.edits.length === 2, "the collision was not autosaved");
      await page.evaluate(() => window.failWorker());
      await button(page, /^Retry$/).click();
      await page.locator("#play-button:enabled").waitFor();
      await afterPaint(page);
      const kept = await autosaveRow(page);
      assert(JSON.stringify(kept.scenario) === JSON.stringify(saved), "Retry overwrote the slot");
      await removeBody(page, "Mercury");
      const next = await waitForSaved(page, 1);
      assert(next.preset === 0 && next.edits[0].name === "Mercury", "wrong recipe after Retry");
      assert(errors.length === 0, errors.join(" | "));
    } finally {
      await context.close();
    }
  });

  await step("CLAUDE-0069 L4: Retry after a failed replay clears the old hold", async () => {
    const broken = recipe("Broken", 2, [{ type: "addPlanet", orbitM: 1e16, massKg: 6e24 }]);
    const { context, page, errors } = await open([{ id: 1, scenario: broken }]);
    try {
      await button(page, "Load Broken").click();
      const status = page.locator("#library-status");
      await status.getByText(/^Stopped at step 2 of 2\./).waitFor();
      const text = await status.textContent();
      assert(!/unchanged/.test(text), `a partial run said unchanged: ${text}`);
      assert(/That step was not applied\. The run holds the first 1 of 2 steps/.test(text), text);
      await page.evaluate(() => window.failWorker());
      await button(page, /^Retry$/)
        .first()
        .click();
      await page.locator("#play-button:enabled").waitFor();
      await afterPaint(page);
      await removeBody(page, "Mercury"); // rev 1 on the new engine, as the old hold was
      const next = await waitForSaved(page, 1);
      assert(next.edits[0].name === "Mercury", `wrong recipe after Retry: ${JSON.stringify(next)}`);
      assert(errors.length === 0, errors.join(" | "));
    } finally {
      await context.close();
    }
  });

  const testLimit = async (delay) => {
    const edits = Array.from({ length: 64 }, (_, i) => ({
      type: "setMass",
      name: "Earth",
      massKg: 5.9e24 + i * 1e21,
    }));
    const { context, page, errors } = await open(
      [{ id: 1, scenario: recipe("Sixty-four", 2, edits) }],
      delay || undefined,
    );
    try {
      await button(page, "Load Sixty-four").click();
      await page.waitForFunction(
        () => /^Loaded/.test(document.getElementById("library-status")?.textContent ?? ""),
        null,
        { timeout: 90_000 },
      );
      if (delay) await page.waitForFunction(() => !!window.releaseSlot);
      if (delay !== "put-abort") await waitForSaved(page, 64);
      await removeBody(page, "Mercury"); // change 65
      const notice = page.locator(".lib-autosave-off");
      await notice.getByText(/^Autosave is off: This run has more than 64 changes/).waitFor();
      assert(/Autosave is off: This run has more than 64 changes/.test(await live(page)), "unsaid");
      if (delay === "put-abort") {
        // CLAUDE-0069 L2: the failed save of edit 64 is still reported after edit 65.
        await page.evaluate(() => window.releaseSlot());
        await page
          .locator("#library-status")
          .getByText(/^Autosave failed\./)
          .waitFor();
        assert(await notice.isVisible(), "the 64-change notice went away");
        assert((await autosaveRow(page)) === null, "the aborted save was stored");
        assert(errors.length === 0, errors.join(" | "));
        return;
      }
      if (delay) {
        await page.evaluate(() => window.releaseSlot());
        await afterPaint(page);
        assert(await notice.isVisible(), "edit 64 cleared the warning for edit 65");
      }
      const kept = await autosaveRow(page);
      assert(kept?.scenario?.edits.length === 64, "the last good autosave was touched");
      // The next successful autosave clears the notice.
      await button(page, "Reset to the starting system…").first().click();
      await button(page, "Reset and restart").click();
      await waitLive(page, /Starting system restored/);
      await notice.waitFor({ state: "detached" });
      assert(errors.length === 0, errors.join(" | "));
    } finally {
      await context.close();
    }
  };
  await step("CODEX-APP-M1c #2: autosave past 64 changes says it is off", () => testLimit(false));
  await step("TASK-0069 M3: a late save keeps the current warning", () => testLimit("put"));
  await step("CLAUDE-0069 L2: a failed save is reported after a newer edit", () =>
    testLimit("put-abort"),
  );
}
