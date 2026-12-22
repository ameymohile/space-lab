// STATE-M1c regressions in the app (TASK-0056, docs/reviews/STATE-M1c.md #1-#5, #7). Called from
// smoke.mjs with its browser, URL and step(). Engine-level reproductions of #1-#3 and #6 are in
// state-fixes.mjs; the parser side of #6 is in persistence-unit.mjs.
import { readFileSync } from "node:fs";

// Records commands, and keeps the worker's message handler so a test can deliver an event the
// UI cannot stage quickly (a contact merge).
const INSTRUMENT = () => {
  window.__sent = [];
  window.Worker = class extends Worker {
    set onmessage(fn) {
      window.__deliver = (data) => fn(new MessageEvent("message", { data }));
      super.onmessage = fn;
    }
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

const SAVEABLE = /This run includes a collision\. Saving records it/;
const MERGED =
  /This run includes a collision\. A saved recipe can't reproduce it yet; Reset or load a system to save again\./;

export async function runStateFixTests({ browser, url, step }) {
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
    await page.addInitScript(INSTRUMENT);
    for (const script of init) await page.addInitScript(script);
    await page.goto(url);
    await ready(page);
    return { context, page, errors };
  };
  const ready = (page) => page.locator("#play-button:enabled").waitFor({ timeout: 15_000 });
  const button = (page, name) => page.getByRole("button", { name });
  const assert = (ok, message) => {
    if (!ok) throw new Error(message);
  };
  const waitLive = (page, pattern) =>
    page.waitForFunction(
      (src) =>
        [...document.querySelectorAll('.sr-only[aria-live="polite"]')].some((n) =>
          new RegExp(src).test(n.textContent ?? ""),
        ),
      pattern.source,
    );
  const waitStatus = (page, pattern) =>
    page.waitForFunction(
      (src) => new RegExp(src).test(document.getElementById("library-status")?.textContent ?? ""),
      pattern.source,
    );
  const sent = (page, type) =>
    page.evaluate((t) => window.__sent.filter((c) => c.type === t).length, type);
  const importText = (page, value) =>
    page.locator('.library input[type="file"]').setInputFiles({
      name: "scenario.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(value)),
    });
  const recipe = (name, preset, edits) => ({
    schema: "space-lab/scenario",
    version: 2,
    name,
    createdAt: "2026-01-01T00:00:00.000Z",
    appVersion: "test",
    preset,
    edits,
  });
  const removeBody = async (page, name) => {
    await page.locator(`#body-${name}`).check();
    await button(page, new RegExp(`^Remove ${name}…`)).click();
    await button(page, new RegExp(`Remove ${name} and restart`)).click();
    await page.locator(`#body-${name}`).waitFor({ state: "detached" });
  };
  /** Opens the body form and starts a canvas placement of a Moon around Earth. */
  const placeMoon = async (page) => {
    await button(page, "Add a planet, moon or small body…").click();
    await page.getByLabel("Body", { exact: true }).selectOption({ label: "Moon" });
    await page.getByLabel("Orbits", { exact: true }).selectOption({ label: "Earth" });
    const trigger = button(page, "Place in view instead…");
    const id = await trigger.evaluate((el) => el.id);
    await trigger.click();
    await page.getByRole("region", { name: "Place Moon" }).waitFor();
    return id;
  };
  const exported = async (page) => {
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      button(page, "Export current as JSON").click(),
    ]);
    return JSON.parse(readFileSync(await download.path(), "utf8"));
  };

  await step("state #1: Reset after loading the Solar System saves preset 1", async () => {
    const { context, page, errors } = await open();
    try {
      await button(page, /^Load Solar System/).click();
      await button(page, "Load and restart").click();
      await page.locator("#body-Jupiter").waitFor();
      await button(page, "Reset to the starting system").first().click();
      await waitLive(page, /Starting system restored/);
      await page.locator("#body-Jupiter").check();
      await page.locator("#mass-trigger:enabled").waitFor();
      await button(page, /Change Jupiter's starting mass/).click();
      await button(page, /^× 2$/).click();
      await button(page, /Apply and restart/).click();
      await waitLive(page, /Jupiter mass applied/);
      const value = await exported(page);
      assert(value.preset === 1, `exported preset ${value.preset}`);
      assert(value.edits.length === 1 && value.edits[0].name === "Jupiter", "edits");
      assert(errors.length === 0, errors.join(" | "));
    } finally {
      await context.close();
    }
  });

  // TASK-0108 (WALKTHROUGH-0100 M8) replaced the STATE-M1c #2 rule: a merge with no later edit
  // is saveable (replay merges again); an edit after the merge is not, until Reset.
  await step(
    "state #2: a collision run saves with its merge; an edit after it does not",
    async () => {
      const { context, page, errors } = await open();
      try {
        const save = button(page, "Save current experiment");
        const exportButton = button(page, "Export current as JSON");
        await page.evaluate(() =>
          window.__deliver({
            type: "merged",
            merges: [{ survivor: "Earth", absorbed: "Mars", timeS: 86_400 }],
          }),
        );
        await page.locator(".library").getByText(SAVEABLE).waitFor();
        assert(await save.isEnabled(), "Save disabled after a merge with no later edit");
        assert(await exportButton.isEnabled(), "Export disabled after a merge with no later edit");
        assert((await page.locator(".library").getByText(MERGED).count()) === 0, "merged reason");
        const value = await exported(page);
        const want = JSON.stringify({ absorbed: "Mars", survivor: "Earth", timeS: 86_400 });
        assert(JSON.stringify(value.expectedMerge) === want, JSON.stringify(value.expectedMerge));
        // A later edit rebuilds from the merged configuration: not saveable until Reset.
        await removeBody(page, "Venus");
        await page.locator(".library").getByText(MERGED).waitFor();
        assert(await save.isDisabled(), "Save enabled after an edit on a merged run");
        assert(await exportButton.isDisabled(), "Export enabled after an edit on a merged run");
        const why = await save.evaluate(
          (el) =>
            document.getElementById(el.getAttribute("aria-describedby") ?? "")?.textContent ?? "",
        );
        assert(MERGED.test(why), `Save is not described by the reason: ${why}`);
        await button(page, "Reset to the starting system…").first().click();
        await button(page, "Reset and restart").click();
        await waitLive(page, /Starting system restored/);
        assert(await save.isEnabled(), "Save still disabled after Reset");
        assert(await exportButton.isEnabled(), "Export still disabled after Reset");
        assert((await page.locator(".library").getByText(MERGED).count()) === 0, "reason left");
        assert(errors.length === 0, errors.join(" | "));
      } finally {
        await context.close();
      }
    },
  );

  await step("TASK-0108: loading a recorded collision checks it and says how it went", async () => {
    const { context, page, errors } = await open();
    try {
      const check = page.locator(".library .lib-merge-check");
      const load = async (name, timeS) => {
        await importText(page, {
          ...recipe(name, 0, []),
          expectedMerge: { absorbed: "Mars", survivor: "Earth", timeS },
        });
        // A run at day 0 with no changes loads without asking first.
        await button(page, `Load ${name}`).click();
        await waitStatus(page, new RegExp(`Loaded “${name}”`));
      };
      await load("Recorded", 86_400);
      await check.getByText(/recorded a collision: Mars hit Earth by day 1\.0/).waitFor();
      assert((await check.locator("bdi").count()) === 2, "names are not isolated in <bdi>");
      // The engine reports the same merge: as recorded.
      await page.evaluate(() =>
        window.__deliver({
          type: "merged",
          merges: [{ survivor: "Earth", absorbed: "Mars", timeS: 86_400 }],
        }),
      );
      await check.getByText(/happened again/).waitFor();
      await waitLive(page, /happened again/);
      // The real run passes day 1 with no collision: said plainly.
      await load("Missing", 86_400);
      await check.getByText(/recorded a collision/).waitFor();
      await page.locator("#play-button").click();
      await check.getByText(/Not as recorded.*no collision/).waitFor({ timeout: 15_000 });
      await waitLive(page, /Not as recorded/);
      assert(errors.length === 0, errors.join(" | "));
    } finally {
      await context.close();
    }
  });

  await step("state #3: an edit during a placement ends it, announces why, refocuses", async () => {
    const { context, page, errors } = await open();
    try {
      const trigger = await placeMoon(page);
      await removeBody(page, "Mercury");
      await page.getByRole("region", { name: "Place Moon" }).waitFor({ state: "detached" });
      await waitLive(
        page,
        /Mercury removed\..*Placement of Moon cancelled because the system changed\./,
      );
      await page.waitForFunction((id) => document.activeElement?.id === id, trigger);
      assert((await sent(page, "addBody")) === 0, "the stale placement sent addBody");
      assert(errors.length === 0, errors.join(" | "));
    } finally {
      await context.close();
    }
  });

  await step("state #5: a library load ends a placement and says so first", async () => {
    const { context, page, errors } = await open();
    try {
      await importText(page, recipe("Moved", 0, [{ type: "removeBody", name: "Mars" }]));
      await page.getByRole("list", { name: "Saved scenarios" }).getByText("Moved").waitFor();
      await placeMoon(page);
      // Every text the library status and the live region show, in order.
      await page.evaluate(() => {
        window.__said = [];
        const watch = (node) =>
          new MutationObserver(() => window.__said.push(node.textContent ?? "")).observe(node, {
            childList: true,
            characterData: true,
            subtree: true,
          });
        watch(document.getElementById("library-status"));
        watch(document.querySelector('.sr-only[aria-live="polite"]'));
      });
      await button(page, "Load Moved").click();
      await waitStatus(page, /Loaded “Moved”/);
      await page.getByRole("region", { name: "Place Moon" }).waitFor({ state: "detached" });
      const said = await page.evaluate(() => window.__said);
      assert(
        said.some((t) => /^Placement of Moon cancelled\. Loading “Moved”, 2 steps\.$/.test(t)),
        `said: ${said.join(" / ")}`,
      );
      assert(!said.some((t) => /Pause the run to place bodies/.test(t)), "wrong cancel reason");
      assert((await sent(page, "addBody")) === 0, "the placement committed");
      assert((await page.locator("#body-Mars").count()) === 0, "load did not run");
      assert(errors.length === 0, errors.join(" | "));
    } finally {
      await context.close();
    }
  });

  await step("state #4: a failed restore does not overwrite the last session", async () => {
    const { context, page, errors } = await open();
    try {
      await removeBody(page, "Mercury"); // autosaved as the last session
      await importText(
        page,
        recipe("Too far", 0, [
          { type: "removeBody", name: "Mars" },
          { type: "addPlanet", orbitM: 1e16, massKg: 6e24 },
        ]),
      );
      await button(page, "Load Too far").click();
      await button(page, "Load and restart").click();
      await waitStatus(
        page,
        /Stopped at step 3 of 3\..*Autosave is paused until your next change\./,
      );
      await page.waitForTimeout(300);
      await page.reload();
      await ready(page);
      const banner = page.getByRole("region", { name: "Last session" });
      await banner.waitFor();
      const kept = await banner.innerText();
      assert(/remove Mercury/.test(kept) && !/remove Mars/.test(kept), `banner: ${kept}`);
      // The next edit the user makes is autosaved again.
      await button(page, "Dismiss").click();
      await removeBody(page, "Venus");
      await page.waitForTimeout(300);
      await page.reload();
      await ready(page);
      await banner.waitFor();
      const next = await banner.innerText();
      assert(/remove Venus/.test(next), `autosave did not resume: ${next}`);
      assert(errors.length === 0, errors.join(" | "));
    } finally {
      await context.close();
    }
  });

  await step("state #7: without storage, an import during a run waits for the gate", async () => {
    const { context, page } = await open([NO_IDB]);
    try {
      await page.locator("#play-button").click();
      await button(page, /^\W*pause$/i).waitFor();
      const loads = await sent(page, "loadPreset");
      await importText(page, recipe("Direct", 0, [{ type: "removeBody", name: "Mars" }]));
      await waitStatus(page, /Read “Direct”, but it cannot load now\. Pause the run/);
      assert((await sent(page, "loadPreset")) === loads, "the import started a load");
      assert((await page.locator("#body-Mars").count()) === 1, "the run changed");
      await button(page, /^\W*pause$/i).click();
    } finally {
      await context.close();
    }
  });
}
