// Scenario codec and store check without a browser. Drives the real scenario.ts and store.ts,
// with a small in-memory IndexedDB stand-in behind the injected factory.
// Run: node tests/e2e/persistence-unit.mjs
import "./ts-hooks.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";

const S = await import("../../apps/web/src/persistence/scenario.ts");
const { createIndexedDbStore, StoreError, AUTOSAVE_KEY } = await import(
  "../../apps/web/src/persistence/store.ts"
);
const { parseScenario, parseScenarioJson, importScenario, exportScenario, migrate } = S;

const base = {
  schema: "space-lab/scenario",
  version: 1,
  name: "Earth experiment",
  createdAt: "2026-01-01T00:00:00.000Z",
  appVersion: "0.1.0",
  preset: 0,
  edits: [],
};
const mass = { type: "setMass", name: "Earth", massKg: 6e24 };
const add = { type: "addPlanet", orbitM: 1.8e11, massKg: 5e24 };
const remove = (name) => ({ type: "removeBody", name });

function invalid(value, pattern = /\.$/) {
  const result = parseScenario(value);
  if (result.ok) assert.fail(`accepted ${JSON.stringify(result.value).slice(0, 120)}`);
  assert.match(result.message, pattern);
  assert.match(result.message, /^[A-Z]/);
  return result.message;
}

// ---------- scenario codec ----------

test("v1 round trip: migrate is the identity, parse/serialize/import reproduce the recipe", async () => {
  const recipe = {
    ...base,
    preset: 1,
    edits: [remove("Moon"), mass, add, remove("Nova"), add, { ...mass, name: "Nova" }],
    view: { selected: "Nova", guides: false, trueScale: true },
  };
  assert.equal(migrate(recipe, 1), recipe);
  assert.throws(() => migrate(recipe, 0), /version/);
  const parsed = parseScenario(recipe);
  assert.deepEqual(parsed, { ok: true, value: recipe });
  assert.notEqual(parsed.value.edits[1], mass);
  assert.notEqual(parsed.value.view, recipe.view);
  const text = S.serializeScenario(parsed.value);
  assert.deepEqual(parseScenarioJson(text), parsed);
  const blob = exportScenario(recipe);
  assert.equal(blob.type, "application/json");
  assert.deepEqual(await importScenario(new File([blob], "recipe.json")), parsed);
  assert.deepEqual(parseScenario(base), { ok: true, value: base });
  assert.ok(parseScenario({ ...base, createdAt: "2026-01-01T00:00:00Z" }).ok);
  assert.ok(parseScenarioJson(`\uFEFF${JSON.stringify(base)}`).ok === false); // BOM in text
  assert.ok((await importScenario(new Blob([`\uFEFF${JSON.stringify(base)}`]))).ok); // BOM in file
});

test("rejects malformed headers; a future version gets a specific error", () => {
  for (const value of [null, [], true, 0, "{}", {}, new Date(), new Map()]) invalid(value);
  for (const key of Object.keys(base)) {
    const copy = { ...base };
    delete copy[key];
    invalid(copy);
  }
  for (const patch of [
    { schema: "other" },
    { version: "1" },
    { version: 0 },
    { version: 1.1 },
    { version: -1 },
    { version: Number.MAX_VALUE },
    { preset: "0" },
    { preset: 2 },
    { preset: Number.NaN },
    { name: 10 },
    { name: "  " },
    { name: "a\u0000b" },
    { name: "line\nbreak" },
    { name: "\uD800 lone surrogate" },
    { appVersion: "" },
    { appVersion: 1 },
    { appVersion: "x".repeat(33) },
    { appVersion: "0.1 beta" },
    { createdAt: 0 },
    { createdAt: "2026-02-29T00:00:00Z" },
    { createdAt: "2026-01-01" },
    { createdAt: "2026-01-01T00:00:00+01:00" },
    { createdAt: "bad date" },
    { edits: {} },
    { edits: "[]" },
    { view: null },
    { view: undefined },
    { view: [] },
    { view: { selected: 2 } },
    { view: { guides: 1 } },
    { view: { trueScale: "yes" } },
  ]) {
    invalid({ ...base, ...patch });
  }
  invalid({ ...base, version: 2, extra: true }, /newer version of Space Lab/);
  invalid({ ...base, version: 99, edits: "anything" }, /Update Space Lab/);
});

test("unknown fields are rejected at every level and named safely", () => {
  assert.match(invalid({ ...base, elapsedS: 3600 }), /"elapsedS"/);
  invalid({ ...base, view: { camera: true } }, /"camera"/);
  const long = invalid({ ...base, ["x".repeat(5000)]: 1 });
  assert.ok(long.length < 200, "error quotes are truncated");
  for (const edit of [
    null,
    [],
    "setMass",
    { type: "play" },
    { type: "__proto__" },
    { ...mass, index: 3 },
    { ...add, name: "Nova" },
    { ...remove("Earth"), massKg: 1 },
    { type: "setMass", index: 0, massKg: 1 },
  ]) {
    invalid({ ...base, edits: [edit] }, /^Edit 1/);
  }
});

test("prototype pollution keys in JSON are rejected and pollute nothing", () => {
  const attacks = [
    `{"__proto__":{"polluted":true},${JSON.stringify(base).slice(1)}`,
    `{"constructor":{"prototype":{"polluted":true}},${JSON.stringify(base).slice(1)}`,
    JSON.stringify(base).replace(
      '"edits":[]',
      '"edits":[{"type":"setMass","name":"Earth","massKg":1,"__proto__":{"polluted":true}}]',
    ),
    JSON.stringify(base).replace('"edits":[]', '"edits":[],"view":{"__proto__":{"polluted":true}}'),
    JSON.stringify({ ...base, edits: [{ ...mass, name: "__proto__" }] }),
    JSON.stringify({ ...base, edits: [remove("constructor")] }),
    JSON.stringify({ ...base, view: { selected: "hasOwnProperty" } }),
  ];
  for (const text of attacks) {
    const result = parseScenarioJson(text);
    assert.equal(result.ok, false, text);
    assert.match(result.message, /\.$/);
  }
  assert.equal({}.polluted, undefined);
  assert.equal(Object.prototype.polluted, undefined);
  // A null-prototype input object is plain JSON-shaped data and is accepted.
  assert.ok(parseScenario(Object.assign(Object.create(null), base)).ok);
  // The output always has an ordinary prototype and no extra keys.
  const out = parseScenario(Object.assign(Object.create(null), base)).value;
  assert.equal(Object.getPrototypeOf(out), Object.prototype);
});

test("accessors, symbols, class instances and odd arrays are rejected without being read", () => {
  let called = false;
  const getter = {
    enumerable: true,
    get() {
      called = true;
      return mass;
    },
  };
  invalid(Object.defineProperty({ ...base }, "schema", getter));
  invalid(Object.defineProperty({ ...base }, "name", getter));
  invalid({ ...base, edits: Object.defineProperty([], 0, getter) });
  assert.equal(called, false);
  invalid({ ...base, [Symbol("x")]: 1 });
  invalid({ ...base, view: new (class View {})() });
  class Edits extends Array {}
  invalid({ ...base, edits: Edits.from([mass]) });
});

test("SI values must be finite and positive; huge finite values pass to the adapter's range check", () => {
  for (const value of [
    0,
    -0,
    -1,
    Number.NaN,
    Infinity,
    -Infinity,
    null,
    undefined,
    "1",
    true,
    10n,
  ]) {
    for (const edit of [
      { ...mass, massKg: value },
      { ...add, orbitM: value },
      { ...add, massKg: value },
    ]) {
      invalid({ ...base, edits: [edit] }, /positive, finite/);
    }
  }
  // 1e400 is Infinity after JSON.parse and must not sneak through.
  const overflow = JSON.stringify({ ...base, edits: [mass] }).replace("6e+24", "1e400");
  assert.match(parseScenarioJson(overflow).message, /positive, finite/);
  // Finite extremes are valid recipes; the adapter rejects them at replay with its own message.
  assert.ok(parseScenario({ ...base, edits: [{ ...mass, massKg: Number.MAX_VALUE }] }).ok);
  assert.ok(parseScenario({ ...base, edits: [{ ...add, orbitM: Number.MIN_VALUE }] }).ok);
});

test("body names are checked in edit order, per preset, and for the final selection", () => {
  for (const edits of [
    [remove("Moon")],
    [remove("Sun")],
    [remove("Nova")],
    [remove("earth")],
    [remove("Earth"), mass],
    [add, add],
    [remove("Earth"), remove("Earth")],
    ["Mercury", "Venus", "Earth", "Mars"].map(remove),
  ]) {
    invalid({ ...base, edits }, /^Edit \d/);
  }
  invalid({ ...base, edits: [remove("Earth")], view: { selected: "Earth" } }, /selection/i);
  assert.ok(parseScenario({ ...base, preset: 1, view: { selected: "Pluto" } }).ok);
  assert.ok(parseScenario({ ...base, preset: 1, edits: [remove("Jupiter"), add] }).ok);
  assert.match(invalid({ ...base, edits: [mass, mass, remove("Pluto")] }), /^Edit 3 /);
});

test("limits: 80 code points, 64 edits, no holes or extra array keys", () => {
  const name = "🌍".repeat(80);
  const edits = Array(64).fill(mass);
  assert.ok(parseScenario({ ...base, name, edits }).ok);
  assert.ok(parseScenario({ ...base, name: "👩‍🚀 crew" }).ok, "ZWJ emoji are allowed");
  invalid({ ...base, name: `${name}x` }, /80 characters/);
  invalid({ ...base, name: "x".repeat(1e6) }, /80 characters/);
  invalid({ ...base, edits: [...edits, mass] }, /64 edits/);
  invalid({ ...base, edits: new Array(1e6) }, /64 edits/);
  invalid({ ...base, edits: Array(2) });
  invalid({ ...base, edits: Object.assign([], { extra: 1 }) });
});

test("file input: cap before reading, lying sizes, deep nesting, bad UTF-8, non-JSON", async () => {
  const json = JSON.stringify({ ...base, name: "🌍" });
  const padding = " ".repeat(65536 - Buffer.byteLength(json));
  const file = new File([json, padding], "limit.json");
  assert.ok((await importScenario(file)).ok, "exactly 64 KiB is accepted");
  const large = new File([file, " "], "large.json");
  large.arrayBuffer = () => assert.fail("Oversized input was read");
  assert.match((await importScenario(large)).message, /64 KiB/);
  const liar = { size: 10, arrayBuffer: async () => new ArrayBuffer(70_000) };
  assert.match((await importScenario(liar)).message, /64 KiB/);
  assert.match(parseScenarioJson(`${json}${padding} `).message, /64 KiB/);
  assert.match(parseScenarioJson("é".repeat(40_000)).message, /64 KiB/, "UTF-8 bytes, not chars");

  const deep = `${"[".repeat(30_000)}${"]".repeat(30_000)}`;
  for (const text of [
    deep,
    JSON.stringify({ ...base, name: "x" }).replace('"x"', deep),
    JSON.stringify({ ...base, edits: ["X"] }).replace('"X"', `{"type":"setMass","name":${deep}}`),
  ]) {
    const result = parseScenarioJson(text);
    assert.equal(result.ok, false);
    assert.match(result.message, /\.$/);
  }

  const bytes = Buffer.from(JSON.stringify(base));
  bytes[bytes.indexOf(base.name)] = 255;
  assert.match((await importScenario(new Blob([bytes]))).message, /UTF-8/);
  for (const text of ["{", "", "NaN", "undefined", "alert(1)", "{'a':1}", "[1,]"]) {
    assert.match((await importScenario(new Blob([text]))).message, /not valid JSON/);
  }
  assert.match(
    (await importScenario(new Blob([JSON.stringify({ ...base, preset: 9 })]))).message,
    /preset/,
  );
  const unreadable = new File([], "missing.json");
  unreadable.arrayBuffer = async () => {
    throw new Error("read failed");
  };
  assert.match((await importScenario(unreadable)).message, /could not be read/);
});

test("export validates first and never emits an invalid file", () => {
  assert.throws(() => exportScenario({ ...base, preset: 7 }), S.ScenarioError);
  assert.throws(() => exportScenario({ ...base, extra: 1 }), /"extra"/);
});

// ---------- IndexedDB fake ----------

function domError(name) {
  const error = new Error(name);
  error.name = name;
  return error;
}

const later = (fn) => setTimeout(fn, 0);

/** Minimal IDBFactory: versioned dbs, inline keyPath + autoIncrement, transactional commit. */
class FakeIndexedDB {
  dbs = new Map();
  openError = null;
  failNextCommit = null;
  connections = 0;

  open(name, version) {
    const request = { result: undefined, error: null };
    later(() => {
      if (this.openError) {
        request.error = this.openError;
        return request.onerror?.();
      }
      let data = this.dbs.get(name);
      if (data && data.version > version) {
        request.error = domError("VersionError");
        return request.onerror?.();
      }
      const upgrade = !data || data.version < version;
      if (!data) {
        data = { version, stores: new Map() };
        this.dbs.set(name, data);
      }
      this.connections++;
      request.result = new FakeDB(this, data);
      data.version = version;
      if (upgrade) request.onupgradeneeded?.();
      request.onsuccess?.();
    });
    return request;
  }

  /** Write a raw row, bypassing validation (simulates corruption or a newer app). */
  seed(row) {
    const store = this.dbs.get("space-lab").stores.get("scenarios");
    store.rows.set(row.id, structuredClone(row));
    if (typeof row.id === "number") store.next = Math.max(store.next, row.id + 1);
  }
}

class FakeDB {
  constructor(idb, data) {
    this.idb = idb;
    this.data = data;
    this.objectStoreNames = { contains: (n) => data.stores.has(n) };
  }
  createObjectStore(name, { keyPath, autoIncrement }) {
    this.data.stores.set(name, { keyPath, autoIncrement, next: 1, rows: new Map() });
  }
  transaction(name, mode) {
    if (this.closed) throw domError("InvalidStateError");
    return new FakeTransaction(this.idb, this.data.stores.get(name), mode);
  }
  close() {
    if (!this.closed) this.idb.connections--;
    this.closed = true;
  }
}

function compareKeys(a, b) {
  if (typeof a !== typeof b) return typeof a === "number" ? -1 : 1;
  return a < b ? -1 : a > b ? 1 : 0;
}

class FakeTransaction {
  error = null;
  constructor(idb, store, mode) {
    this.idb = idb;
    this.store = store;
    this.mode = mode;
    this.rows = new Map(store.rows);
    this.next = store.next;
    this.ops = [];
    later(() => this.finish());
  }
  objectStore() {
    const op = (write, fn) => {
      if (write && this.mode !== "readwrite") throw domError("ReadOnlyError");
      const request = { result: undefined, error: null, transaction: this };
      this.ops.push(() => {
        request.result = fn();
        request.onsuccess?.();
      });
      return request;
    };
    const write = (value, mustBeNew) => {
      const row = structuredClone(value); // DataCloneError surfaces synchronously, like IDB
      return op(true, () => {
        if (row.id === undefined) row.id = this.next++;
        else if (typeof row.id === "number" && row.id >= this.next)
          this.next = Math.floor(row.id) + 1;
        if (mustBeNew && this.rows.has(row.id)) throw domError("ConstraintError");
        this.rows.set(row.id, row);
        return row.id;
      });
    };
    return {
      add: (value) => write(value, true),
      put: (value) => write(value, false),
      get: (key) => op(false, () => structuredClone(this.rows.get(key))),
      getAll: () =>
        op(false, () =>
          [...this.rows.keys()].sort(compareKeys).map((k) => structuredClone(this.rows.get(k))),
        ),
      delete: (key) =>
        op(true, () => {
          this.rows.delete(key);
        }),
    };
  }
  finish() {
    for (const run of this.ops) run();
    if (this.mode === "readwrite" && this.idb.failNextCommit) {
      this.error = this.idb.failNextCommit;
      this.idb.failNextCommit = null;
      return this.onabort?.();
    }
    this.store.rows = this.rows;
    this.store.next = this.next;
    this.oncomplete?.();
  }
}

// ---------- store ----------

async function rejectsWith(promise, code, pattern = /\.$/) {
  await assert.rejects(promise, (error) => {
    assert.ok(error instanceof StoreError, `expected StoreError, got ${error}`);
    assert.equal(error.code, code);
    assert.match(error.message, pattern);
    return true;
  });
}

test("store fails visibly when IndexedDB is missing, throws on access, or refuses to open", async () => {
  const missing = createIndexedDbStore(() => undefined);
  for (const call of [
    () => missing.list(),
    () => missing.get(1),
    () => missing.put(base),
    () => missing.saveAutosave(base),
    () => missing.getAutosave(),
  ]) {
    await rejectsWith(call(), "unavailable", /Export a JSON file/);
  }
  const sandboxed = createIndexedDbStore(() => {
    throw domError("SecurityError");
  });
  await rejectsWith(sandboxed.list(), "unavailable");
  const idb = new FakeIndexedDB();
  idb.openError = domError("InvalidStateError"); // older Firefox private mode
  await rejectsWith(createIndexedDbStore(() => idb).list(), "unavailable");
  const newer = new FakeIndexedDB();
  newer.dbs.set("space-lab", { version: 2, stores: new Map() });
  await rejectsWith(createIndexedDbStore(() => newer).list(), "failed", /newer version/);
  // The default store binds to globalThis.indexedDB, which node lacks.
  const { scenarioStore } = await import("../../apps/web/src/persistence/store.ts");
  await rejectsWith(scenarioStore.list(), "unavailable");
});

test("store: put/get/list/duplicate/delete, autosave isolation, detached copies", async () => {
  const idb = new FakeIndexedDB();
  const store = createIndexedDbStore(() => idb);
  assert.deepEqual(await store.list(), { saved: [], unreadable: [] });
  assert.equal(await store.getAutosave(), undefined);

  const recipe = structuredClone({ ...base, edits: [mass] });
  const pending = store.put(recipe);
  recipe.name = "Mutated after submission";
  recipe.edits[0].massKg = 1;
  const id = await pending;
  assert.equal(id, 1);
  assert.deepEqual(await store.get(id), { ...base, edits: [mass] });

  const same = await store.put({ ...base, edits: [mass] });
  assert.notEqual(same, id, "same-name saves do not collide");
  await store.saveAutosave({ ...base, name: "Recovery" });
  const listed = await store.list();
  assert.deepEqual(
    listed.saved.map((s) => s.id),
    [1, 2],
  );
  assert.equal(listed.unreadable.length, 0);
  assert.equal((await store.getAutosave()).name, "Recovery");

  const got = await store.get(id);
  got.edits.push(add);
  assert.equal((await store.get(id)).edits.length, 1, "reads are copies");

  const copyId = await store.duplicate(id, "Copy");
  const copy = await store.get(copyId);
  assert.equal(copy.name, "Copy");
  assert.notEqual(copy.createdAt, base.createdAt);
  assert.deepEqual(copy.edits, [mass]);
  await rejectsWith(store.duplicate(id, ""), "invalid", /name/);
  await rejectsWith(store.duplicate(999, "Copy"), "notFound");

  await store.put({ ...base, name: "Updated" }, id);
  assert.equal((await store.get(id)).name, "Updated");
  await store.put({ ...base, name: "Explicit" }, 50);
  assert.ok((await store.put(base)) > 50, "explicit ids advance the generator");

  await store.delete(id);
  assert.equal(await store.get(id), undefined);
  assert.equal((await store.getAutosave()).name, "Recovery", "delete spares autosave");
  await store.clearAutosave();
  assert.equal(await store.getAutosave(), undefined);
  assert.ok((await store.list()).saved.every((s) => s.id !== id));
  assert.equal(idb.connections, 0, "every connection is closed");
});

test("store validates writes and ids, and survives unreadable rows", async () => {
  const idb = new FakeIndexedDB();
  const store = createIndexedDbStore(() => idb);
  for (const bad of [0, -1, 1.5, Number.NaN, "1", AUTOSAVE_KEY, 2 ** 53, null]) {
    await rejectsWith(store.get(bad), "invalid", /valid saved scenario/);
    await rejectsWith(store.delete(bad), "invalid");
    await rejectsWith(store.put(base, bad), "invalid");
  }
  await rejectsWith(store.put({ ...base, name: "" }), "invalid", /name/);
  await rejectsWith(store.saveAutosave({ ...base, version: 2 }), "invalid", /newer version/);
  await rejectsWith(store.put({ ...base, __proto__: { x: 1 }, extra: 1 }), "invalid");

  const good = await store.put(base);
  idb.seed({ id: 7, scenario: { ...base, version: 3 } });
  idb.seed({ id: 8, scenario: { ...base, name: 42 } });
  idb.seed({ id: 9, nope: true });
  idb.seed({ id: AUTOSAVE_KEY, scenario: { ...base, edits: [remove("Sun")] } });
  idb.seed({ id: "stray", scenario: base });
  const { saved, unreadable } = await store.list();
  assert.deepEqual(
    saved.map((s) => s.id),
    [good],
  );
  assert.deepEqual(
    unreadable.map((u) => u.id),
    [7, 8, 9],
  );
  assert.match(unreadable[0].message, /newer version/);
  await rejectsWith(store.get(8), "invalid", /^Saved scenario 8 cannot be opened\./);
  await rejectsWith(store.getAutosave(), "invalid", /^The autosaved scenario cannot be opened/);
  await store.delete(8);
  assert.deepEqual(
    (await store.list()).unreadable.map((u) => u.id),
    [7, 9],
  );
});

test("store reports success only after commit; an aborted write changes nothing", async () => {
  const idb = new FakeIndexedDB();
  const store = createIndexedDbStore(() => idb);
  const id = await store.put(base);
  idb.failNextCommit = domError("QuotaExceededError");
  await rejectsWith(store.put({ ...base, name: "Lost" }, id), "failed", /disk space/);
  assert.equal((await store.get(id)).name, base.name);
  idb.failNextCommit = domError("QuotaExceededError");
  await rejectsWith(store.saveAutosave(base), "failed");
  assert.equal(await store.getAutosave(), undefined);
  idb.failNextCommit = domError("AbortError");
  await rejectsWith(store.put(base), "failed");
  assert.deepEqual(
    (await store.list()).saved.map((s) => s.id),
    [id],
  );
  assert.equal(idb.connections, 0);
});
