// SECURITY-0087 fixes (TASK-0090): displayed-name safety (L1), error boundaries (L2), odd-key
// IndexedDB rows (L4) and the CSP additions (L5). Called from smoke.mjs.
//
// watchCsp(browser) runs first: every browser context created afterwards records
// `securitypolicyviolation` events, so the last step here proves the whole smoke ran without a
// CSP violation.

import { readFileSync } from "node:fs";

const VIOLATION_LISTENER = () => {
  document.addEventListener("securitypolicyviolation", (e) => {
    window.__spaceLabCsp?.(`${e.violatedDirective} ${e.blockedURI} at ${location.hash || "/"}`);
  });
};

/** Record CSP violations in every context `browser.newContext` creates from now on. */
export function watchCsp(browser) {
  const violations = [];
  const newContext = browser.newContext.bind(browser);
  browser.newContext = async (...args) => {
    const context = await newContext(...args);
    await context.exposeFunction("__spaceLabCsp", (text) => violations.push(text));
    await context.addInitScript(VIOLATION_LISTENER);
    return context;
  };
  return { violations, newContext };
}

const recipe = (name, edits = []) =>
  JSON.stringify({
    schema: "space-lab/scenario",
    version: 2,
    name,
    createdAt: "2026-12-22T00:00:00.000Z",
    appVersion: "0.1.0",
    preset: 0,
    edits,
  });

/** Writes rows straight into the app's IndexedDB, as an earlier build would have. */
const seedRows = (page, rows) =>
  page.evaluate(async (rows) => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open("space-lab", 1);
      request.onupgradeneeded = () =>
        request.result.createObjectStore("scenarios", { keyPath: "id", autoIncrement: true });
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    await new Promise((resolve, reject) => {
      const tx = db.transaction("scenarios", "readwrite");
      for (const row of rows) tx.objectStore("scenarios").put(row);
      tx.oncomplete = resolve;
      tx.onabort = () => reject(tx.error);
    });
    db.close();
  }, rows);

const BIDI = /[\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069\u2028\u2029]/;

export async function runSecurityTests({ browser, url, step, csp }) {
  const open = async (init = []) => {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      reducedMotion: "reduce",
      acceptDownloads: true,
    });
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    const errors = [];
    page.on("pageerror", (err) => errors.push(err.message));
    for (const script of init) await page.addInitScript(script);
    return { context, page, errors };
  };
  const ready = (page) => page.locator("#play-button:enabled").waitFor({ timeout: 15_000 });
  const assert = (ok, message) => {
    if (!ok) throw new Error(message);
  };
  const importText = (page, text) =>
    page.locator('.library input[type="file"]').setInputFiles({
      name: "scenario.json",
      mimeType: "application/json",
      buffer: Buffer.from(text),
    });
  const waitStatus = (page, pattern) =>
    page.waitForFunction(
      (src) => new RegExp(src).test(document.getElementById("library-status")?.textContent ?? ""),
      pattern.source,
    );
  const rows = (page) => page.getByRole("list", { name: "Saved scenarios" }).getByRole("listitem");

  await step(
    "security L1: a bidi-override name is refused; shown names are <bdi>-isolated",
    async () => {
      const { context, page, errors } = await open();
      try {
        await page.goto(url);
        await ready(page);
        await importText(page, recipe("Homework \u202Etxt.exe"));
        await page
          .locator(".library .field-error", { hasText: /text-direction control/ })
          .waitFor();
        assert((await rows(page).count()) === 0, "the spoofing file was stored");
        const rtl = "مدار الأرض";
        await importText(page, recipe(rtl));
        await waitStatus(page, /^Imported “.+” into your library\.$/);
        const isolated = await page.evaluate(() => ({
          status: [...document.querySelectorAll("#library-status bdi")].map((b) => b.textContent),
          list: [...document.querySelectorAll(".lib-row .lib-name bdi")].map((b) => b.textContent),
        }));
        assert(isolated.status.join() === rtl, `status bdi: ${JSON.stringify(isolated.status)}`);
        assert(isolated.list.join() === rtl, `list bdi: ${JSON.stringify(isolated.list)}`);
        assert(errors.length === 0, errors.join(" | "));
      } finally {
        await context.close();
      }
    },
  );

  await step(
    "CLAUDE-0092 M2: an older save with U+200F loads, exports and renames; saving needs a valid name",
    async () => {
      const { context, page, errors } = await open();
      const legacy = "ניסוי מסלול\u200F 2";
      const stored = JSON.parse(recipe(legacy, [{ type: "setMass", name: "Earth", massKg: 6e24 }]));
      try {
        await page.goto(url);
        await ready(page);
        await seedRows(page, [{ id: 1, scenario: stored }]);
        await page.reload();
        await ready(page);
        const row = rows(page).first();
        await row.waitFor();
        const buttons = await row.getByRole("button").allInnerTexts();
        const want = ["Load", "Duplicate", "Rename", "Export", "Delete…"];
        assert(buttons.join() === want.join(), `row buttons: ${JSON.stringify(buttons)}`);
        const shown = await row.locator(".lib-name bdi").textContent();
        assert(shown === legacy, `name shown: ${JSON.stringify(shown)}`);
        await row.getByText(/Saved by an earlier version/).waitFor();
        const labels = await row
          .getByRole("button")
          .evaluateAll((els) => els.map((el) => el.getAttribute("aria-label") ?? ""));
        assert(!labels.some((l) => BIDI.test(l)), `raw bidi in ${JSON.stringify(labels)}`);
        // Export keeps the stored bytes.
        const [download] = await Promise.all([
          page.waitForEvent("download"),
          row.getByRole("button", { name: /^Export / }).click(),
        ]);
        const text = readFileSync(await download.path(), "utf8");
        assert(text === JSON.stringify(stored), `exported ${text.slice(0, 80)}`);
        await waitStatus(page, /^Exported “.+”.*Rename the save before importing/);
        // Saving it again (duplicate) is refused with what to do.
        await row.getByRole("button", { name: /^Duplicate / }).click();
        await waitStatus(
          page,
          /^Not duplicated\. The scenario name contains a text-direction control.*Rename it first\.$/,
        );
        assert((await rows(page).count()) === 1, "a copy was stored");
        // It loads (replays its edit); a second load asks first, and the dialog isolates the name.
        await row.getByRole("button", { name: /^Load / }).click();
        await waitStatus(page, /^Loaded “.+”\. Run restarted/);
        await row.getByRole("button", { name: /^Load / }).click();
        const dialog = page.getByRole("dialog");
        await dialog.waitFor();
        const title = await dialog.locator("h2 bdi").textContent();
        assert(title === legacy, `dialog title bdi: ${JSON.stringify(title)}`);
        const name = await dialog.getAttribute("aria-label");
        assert(name === "Load “ניסוי מסלול 2”?", `dialog aria-label: ${JSON.stringify(name)}`);
        await dialog.getByRole("button", { name: "Cancel" }).click();
        // Rename offers the name without the control and stores the fixed name.
        await row.getByRole("button", { name: /^Rename / }).click();
        const field = row.getByLabel(/New name/);
        const offered = await field.inputValue();
        assert(offered === "ניסוי מסלול 2", `rename offers ${JSON.stringify(offered)}`);
        await row.getByRole("button", { name: "Save name" }).click();
        await waitStatus(page, /^Renamed to “ניסוי מסלול 2”\.$/);
        await page.reload();
        await ready(page);
        await rows(page).first().waitFor();
        assert(
          (await rows(page).first().locator(".lib-name").innerText()) === "ניסוי מסלול 2",
          "renamed row not stored",
        );
        assert((await page.getByText(/Saved by an earlier version/).count()) === 0, "note stays");
        assert(errors.length === 0, errors.join(" | "));
      } finally {
        await context.close();
      }
    },
  );

  await step(
    "CLAUDE-0092 L9/L10: dialog titles and the status keep a name with ” whole in <bdi>",
    async () => {
      const { context, page, errors } = await open();
      const tricky = "Orbit ”test“ שלום";
      const bdis = (selector) =>
        page.evaluate(
          (sel) => [...document.querySelectorAll(`${sel} bdi`)].map((b) => b.textContent),
          selector,
        );
      try {
        await page.goto(url);
        await ready(page);
        await importText(page, recipe(tricky));
        await waitStatus(page, /^Imported “.+” into your library\.$/);
        let seen = await bdis("#library-status");
        assert(seen.join("|") === tricky, `import status bdi: ${JSON.stringify(seen)}`);
        await rows(page)
          .first()
          .getByRole("button", { name: /^Duplicate / })
          .click();
        await waitStatus(page, /^Duplicated as /);
        seen = await bdis("#library-status");
        assert(
          seen.join("|") === `${tricky} (copy)`,
          `duplicate status bdi: ${JSON.stringify(seen)}`,
        );
        await rows(page)
          .first()
          .getByRole("button", { name: /^Delete / })
          .click();
        const dialog = page.getByRole("dialog", { name: `Delete “${tricky}”?` });
        await dialog.waitFor();
        seen = await bdis("dialog[open] h2");
        assert(seen.join("|") === tricky, `delete title bdi: ${JSON.stringify(seen)}`);
        await dialog.getByRole("button", { name: "Delete", exact: true }).click();
        await waitStatus(page, /^Deleted /);
        seen = await bdis("#library-status");
        assert(seen.join("|") === tricky, `delete status bdi: ${JSON.stringify(seen)}`);
        assert(errors.length === 0, errors.join(" | "));
      } finally {
        await context.close();
      }
    },
  );

  await step("security L4: rows under odd IndexedDB keys are listed and deletable", async () => {
    const { context, page } = await open();
    try {
      await page.goto(url);
      await ready(page);
      await page.evaluate(
        async (row) => {
          const db = await new Promise((resolve, reject) => {
            const request = indexedDB.open("space-lab", 1);
            request.onupgradeneeded = () =>
              request.result.createObjectStore("scenarios", { keyPath: "id", autoIncrement: true });
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
          });
          await new Promise((resolve, reject) => {
            const tx = db.transaction("scenarios", "readwrite");
            const store = tx.objectStore("scenarios");
            for (const id of [1, "hidden-string-key", 1.5, [1]]) store.put({ id, scenario: row });
            tx.oncomplete = resolve;
            tx.onabort = () => reject(tx.error);
          });
          db.close();
        },
        JSON.parse(recipe("Visible")),
      );
      await page.reload();
      await ready(page);
      await rows(page).nth(3).waitFor();
      const names = await page.locator(".lib-row .lib-name").allInnerTexts();
      const expected = [
        "Visible",
        "Unreadable save entry 1 with number key 1.5",
        'Unreadable save entry 2 with key "hidden-string-key"',
        "Unreadable save entry 3 with a list key",
      ];
      assert(names.join("|") === expected.join("|"), `rows: ${JSON.stringify(names)}`);
      for (let left = 3; left > 0; left--) {
        await rows(page).nth(1).getByRole("button", { name: "Delete…" }).click();
        await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
        await waitStatus(page, /^Deleted “unreadable save entry 1 /);
        await page.waitForFunction((n) => document.querySelectorAll(".lib-row").length === n, left);
      }
      await page.reload();
      await ready(page);
      await rows(page).first().waitFor();
      const after = await page.locator(".lib-row .lib-name").allInnerTexts();
      assert(after.join("|") === "Visible", `after delete and reload: ${JSON.stringify(after)}`);
    } finally {
      await context.close();
    }
  });

  const failure = (page, part) =>
    page.getByRole("alert").filter({
      hasText: `This part of Space Lab failed: Test failure injected into ${part}.`,
    });
  const focusedInAlert = (page) =>
    page.evaluate(() => document.activeElement?.closest('[role="alert"]') !== null);

  await step(
    "security L2: a failing page shows its error; the hidden sandbox survives",
    async () => {
      const { context, page } = await open();
      try {
        await page.goto(url);
        await ready(page);
        await page.locator("#body-Mercury").check();
        await page.evaluate(() => {
          window.__SPACE_LAB_TEST_THROW__ = "Nearby stars";
          window.location.hash = "#/stars";
        });
        const alert = failure(page, "Nearby stars");
        await alert.waitFor();
        assert(await focusedInAlert(page), "focus did not move to the failure message");
        // CLAUDE-0092 L11: links to the other labs come before Reload, which says what it costs.
        await alert.getByRole("heading").waitFor();
        const links = await alert
          .getByRole("navigation", { name: "Other labs" })
          .getByRole("link")
          .allInnerTexts();
        assert(links[0] === "Go to the solar system lab", `links: ${JSON.stringify(links)}`);
        assert(!links.includes("Nearby stars"), "the failed lab links to itself");
        await alert.getByText(/Reloading ends the current solar system run/).waitFor();
        await page.evaluate(() => {
          window.__SPACE_LAB_TEST_THROW__ = undefined;
        });
        await alert.getByRole("link", { name: "Go to the solar system lab" }).click();
        await page.locator("#body-Mercury:checked").waitFor();
        assert(await page.locator("#play-button:enabled").isVisible(), "sandbox not usable");
        await page.evaluate(() => {
          window.location.hash = "#/stars";
        });
        await page.getByRole("heading", { level: 1, name: "Nearby stars" }).waitFor();
        assert((await page.getByRole("alert").count()) === 0, "the stars failure persisted");
      } finally {
        await context.close();
      }
    },
  );

  await step("security L2: a failing sandbox shows its error; other labs still open", async () => {
    const { context, page } = await open([
      () => {
        window.__SPACE_LAB_TEST_THROW__ = "the solar system lab";
      },
    ]);
    try {
      await page.goto(url);
      await failure(page, "the solar system lab").waitFor();
      assert(await focusedInAlert(page), "focus did not move to the failure message");
      await page.getByRole("button", { name: "Reload the page" }).waitFor();
      const links = await page
        .getByRole("navigation", { name: "Other labs" })
        .getByRole("link")
        .allInnerTexts();
      assert(
        links.length > 0 && !links.some((l) => /solar system/i.test(l)),
        `links: ${JSON.stringify(links)}`,
      );
      await page.evaluate(() => {
        window.location.hash = "#/stars";
      });
      await page.getByRole("heading", { level: 1, name: "Nearby stars" }).waitFor();
    } finally {
      await context.close();
    }
  });

  await step("security L5: CSP blocks injected <base> and off-origin form posts", async () => {
    // An unwatched context: the violations provoked here are expected.
    const context = await csp.newContext();
    const page = await context.newPage();
    try {
      await page.goto(url);
      const result = await page.evaluate(async () => {
        const seen = [];
        document.addEventListener("securitypolicyviolation", (e) =>
          seen.push(e.effectiveDirective),
        );
        const before = document.baseURI;
        const base = document.createElement("base");
        base.href = "https://example.invalid/";
        document.head.append(base);
        const after = document.baseURI;
        const form = document.createElement("form");
        form.action = "https://example.invalid/post";
        form.method = "post";
        document.body.append(form);
        form.requestSubmit();
        await new Promise((resolve) => setTimeout(resolve, 300));
        const meta = document.querySelector('meta[http-equiv="Content-Security-Policy"]');
        return { before, after, seen, policy: meta?.getAttribute("content") ?? "" };
      });
      for (const directive of ["base-uri 'none'", "form-action 'none'", "object-src 'none'"]) {
        assert(result.policy.includes(directive), `policy lacks ${directive}`);
      }
      assert(result.after === result.before, `<base> changed baseURI to ${result.after}`);
      assert(result.seen.includes("base-uri"), `no base-uri violation: ${result.seen}`);
      assert(result.seen.includes("form-action"), `no form-action violation: ${result.seen}`);
      assert(page.url().startsWith(url), `the form navigated to ${page.url()}`);
    } finally {
      await context.close();
    }
  });

  await step("security L5: no CSP violation anywhere in the smoke run", async () => {
    assert(csp.violations.length === 0, csp.violations.slice(0, 5).join(" | "));
  });
}
