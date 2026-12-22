// Run against the compiled modules with a fresh browser context and no web server.
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage();
  await page.route("**/*", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/")
      return route.fulfill({ contentType: "text/html", body: "<title>Storage test</title>" });
    if (path !== "/scenario.js" && path !== "/store.js") return route.abort();
    return route.fulfill({
      contentType: "text/javascript",
      path: fileURLToPath(new URL(`.${path}`, import.meta.url)),
    });
  });
  await page.goto("http://localhost/");
  const recipe = {
    schema: "space-lab/scenario",
    version: 1,
    name: "Original",
    createdAt: "2026-01-01T00:00:00.000Z",
    appVersion: "0.1.0",
    preset: 0,
    edits: [],
  };
  const id = await page.evaluate(async (scenario) => {
    const { scenarioStore: store } = await import("./store.js");
    await store.saveAutosave(scenario);
    const pending = store.put(scenario);
    scenario.name = "Changed after submission";
    return pending;
  }, recipe);
  await page.reload();
  const saved = await page.evaluate(async () => {
    const { scenarioStore: store } = await import("./store.js");
    return { list: await store.list(), autosave: await store.getAutosave() };
  });
  assert.deepEqual(saved, { list: [{ id, scenario: recipe }], autosave: recipe });

  const result = await page.evaluate(
    async ({ id, recipe }) => {
      const { scenarioStore: store } = await import("./store.js");
      const copyId = await store.duplicate(id, "Copy");
      await store.put({ ...recipe, name: "Updated" }, id);
      await store.saveAutosave({ ...recipe, name: "Recovery" });
      const updated = await store.get(id);
      await store.delete(id);
      const recovery = await store.getAutosave();
      await store.clearAutosave();
      return {
        copyId,
        updated,
        recovery,
        deleted: await store.get(id),
        cleared: await store.getAutosave(),
        list: await store.list(),
      };
    },
    { id, recipe },
  );
  assert.notEqual(result.copyId, id);
  assert.deepEqual(result.updated, { ...recipe, name: "Updated" });
  assert.deepEqual(result.recovery, { ...recipe, name: "Recovery" });
  assert.equal(result.deleted, undefined);
  assert.equal(result.cleared, undefined);
  const createdAt = result.list[0].scenario.createdAt;
  assert.notEqual(createdAt, recipe.createdAt);
  assert.deepEqual(result.list, [
    { id: result.copyId, scenario: { ...recipe, name: "Copy", createdAt } },
  ]);

  const failure = await page.evaluate(
    async ({ id, recipe }) => {
      const { scenarioStore: store } = await import("./store.js");
      const put = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function (...args) {
        const request = put.apply(this, args);
        request.onsuccess = () => this.transaction.abort();
        return request;
      };
      try {
        await store.put(recipe, id);
      } catch (error) {
        return { message: error.message, original: await store.get(id) };
      } finally {
        IDBObjectStore.prototype.put = put;
      }
    },
    { id: result.copyId, recipe },
  );
  assert.match(failure.message, /storage failed/);
  assert.deepEqual(failure.original, result.list[0].scenario);
  console.log(
    `Chrome ${browser.version()} passed storage, reload, duplicate, autosave and rollback checks.`,
  );
} finally {
  await browser.close();
}
