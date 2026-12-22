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
  version: 2,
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

test("round trip: migrate is the identity, parse/serialize/import reproduce the recipe", async () => {
  const recipe = {
    ...base,
    preset: 1,
    edits: [remove("Moon"), mass, add, remove("Nova"), add, { ...mass, name: "Nova" }],
    view: { selected: "Nova", guides: false, trueScale: true },
  };
  assert.equal(migrate(recipe, 2), recipe);
  assert.equal(migrate(recipe, 1), recipe);
  assert.throws(() => migrate(recipe, 0), /version/);
  assert.throws(() => migrate(recipe, 3), /version/);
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
    { preset: 3 },
    { preset: -1 },
    { preset: 1.5 },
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
  invalid({ ...base, version: 3, extra: true }, /newer version of Space Lab/);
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

test("displayed-name safety (SECURITY-0087 L1): bidi controls, separators, blank names", async () => {
  const controls = [
    ..."\u061C\u200E\u200F\u202A\u202B\u202C\u202D\u202E\u2066\u2067\u2068\u2069\u2028\u2029",
  ];
  assert.equal(controls.length, 14);
  for (const c of controls) {
    invalid({ ...base, name: `Homework ${c}txt.exe` }, /text-direction control or line break/);
  }
  for (const blank of ["\u200B", "\u200B \u2060", "\u{E0041}\u{E0042}", "\u00AD", "\u2061\u200D"]) {
    invalid({ ...base, name: blank }, /no visible characters/);
  }
  // Right-to-left scripts, ZWJ emoji and a ZWNJ inside a word stay valid.
  for (const name of ["مدار الأرض", "כוכב לכת", "👩‍🚀 crew", "می\u200Cخواهم"]) {
    assert.ok(parseScenario({ ...base, name }).ok, name);
  }
  // The SECURITY-0087 reproduction is refused on import with a readable reason.
  const file = JSON.stringify({ ...base, name: "Homework \u202Etxt.exe" });
  const imported = await importScenario(new File([file], "x.json"));
  assert.equal(imported.ok, false);
  assert.match(imported.message, /^The scenario name contains a text-direction control/);
  // Body names in edits follow the same rule, and quoted text never carries a raw control.
  const message = invalid({ ...base, edits: [{ ...mass, name: "\u202Eevil" }] });
  assert.match(message, /^Edit 1 names a body that contains a text-direction control/);
  const quoted = invalid({ ...base, edits: [{ ...mass, name: "Sun\u200B\u0085" }] });
  assert.match(quoted, /"Sun\\u\{200B\}\\u\{85\}", which is not in the system/);
  const key = invalid({ ...base, "a\u2067b": 1 });
  assert.match(key, /"a\\u\{2067\}b"/);
  for (const text of [message, quoted, key]) {
    assert.doesNotMatch(text, /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u, JSON.stringify(text));
  }
});

test("scenario-v1 Revision 2: Hangul fillers count as invisible (current rule only)", async () => {
  const fillers = ["\u115F", "\u1160", "\u3164", "\uFFA0"];
  for (const f of fillers) {
    invalid({ ...base, name: f }, /no visible characters/);
    invalid({ ...base, name: `${f} \u200B${f}` }, /no visible characters/);
    // Body names in edits follow the same rule.
    invalid({ ...base, edits: [{ ...mass, name: f }] }, /^Edit 1 names a body that has no visible/);
  }
  // Mixed with any visible character, a filler is just a character: the name stays valid.
  for (const name of ["\u3164Orbit", "궤도\u3164실험", "\uFFA0 a", "\u115F\u1160한"]) {
    assert.ok(parseScenario({ ...base, name }).ok, JSON.stringify(name));
  }
  // Import and write (export, store put/autosave) refuse it.
  const blank = { ...base, name: "\u3164\u3164" };
  const imported = await importScenario(new File([JSON.stringify(blank)], "x.json"));
  assert.equal(imported.ok, false);
  assert.match(
    imported.message,
    /^The scenario name has no visible characters\. Choose a new name/,
  );
  assert.throws(() => exportScenario(blank), /no visible characters/);
  assert.match(S.nameRuleIssue(blank.name), /no visible characters/);
  const idb = new FakeIndexedDB();
  const store = createIndexedDbStore(() => idb);
  await store.list();
  await rejectsWith(store.put(blank), "invalid", /no visible characters/);
  await rejectsWith(store.saveAutosave(blank), "invalid", /no visible characters/);
  // Revision 1's stored-row rule is unchanged: an older row named only with fillers still
  // lists, loads and exports as stored.
  idb.seed({ id: 1, scenario: blank });
  idb.seed({ id: AUTOSAVE_KEY, scenario: blank });
  assert.deepEqual((await store.list()).saved, [{ id: 1, scenario: blank }]);
  assert.deepEqual(await store.get(1), blank);
  assert.deepEqual(await store.getAutosave(), blank);
  assert.deepEqual(parseScenario(blank, "stored"), { ok: true, value: blank });
  assert.equal(await exportScenario(blank, "stored").text(), JSON.stringify(blank));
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
          // IndexedDB compares array keys by value, not identity.
          const same = (k) =>
            k === key || (Array.isArray(k) && JSON.stringify(k) === JSON.stringify(key));
          for (const k of [...this.rows.keys()]) if (same(k)) this.rows.delete(k);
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

// ---------- scenario v2: builder edits, overlays, v1 upgrade ----------

const empty = { ...base, preset: 2 };
const star = (kind = 1, positionM = [0, 0, 0], velocityMS = [0, 0, 0]) => ({
  type: "addStar",
  kind,
  positionM,
  velocityMS,
});
const companion = (host = "Star 1", kind = 0, separationM = 1.5e11) => ({
  type: "addCompanion",
  kind,
  host,
  separationM,
});
const body = (template, host = "Star 1", orbitM = 1.5e11, massKg = null) => ({
  type: "addBody",
  template,
  host,
  orbitM,
  massKg,
});
const place = (name, positionM = [1e11, 0, 0], velocityMS = [0, 3e4, 0]) => ({
  type: "setState",
  name,
  positionM,
  velocityMS,
});
const overlays = { hz: true, roche: false, lagrange: true };

test("v2 builder system from Empty space: engine names, round trip, view overlays", async () => {
  const recipe = {
    ...empty,
    edits: [
      star(1),
      companion("Star 1", 0, 3e12),
      body(10), // Super-Earth 1
      body(2, "Star 2", 2e11, 6e24), // Earth 1 (template bases are not catalog names)
      body(8, "Earth 1", 4e8), // Moon 1
      body(10, "Star 2"), // Super-Earth 2
      place("Earth 1"),
      place("Star 1", [-1e10, 5e9, 0], [0, -1.2e3, 0]),
      remove("Super-Earth 1"),
      body(10, "Star 1"), // the smallest free number again: Super-Earth 1
      remove("Star 2"),
      star(5, [5e12, 0, 7], [0, 0, 0]), // Star 2 again; z is kept, the engine ignores it
      { type: "setMass", name: "Moon 1", massKg: 8e22 },
      place("Super-Earth 1"),
    ],
    view: { selected: "Moon 1", trueScale: false, guides: true, overlays },
  };
  const parsed = parseScenario(recipe);
  assert.deepEqual(parsed, { ok: true, value: recipe });
  assert.notEqual(parsed.value.edits[0].positionM, recipe.edits[0].positionM, "vectors are copied");
  assert.notEqual(parsed.value.view.overlays, overlays);
  const text = S.serializeScenario(parsed.value);
  assert.match(text, /^\{"schema":"space-lab\/scenario","version":2,/);
  assert.deepEqual(parseScenarioJson(text), parsed);
  assert.deepEqual(await importScenario(exportScenario(recipe)), parsed);
  // Every builder name can be referred to only once the engine would have created it.
  invalid({ ...empty, edits: [star(), place("Star 2")] }, /^Edit 2 names "Star 2"/);
  invalid({ ...empty, edits: [star(), body(2), body(8, "Earth 2")] }, /^Edit 3 names "Earth 2"/);
  invalid({ ...recipe, view: { selected: "Star 3" } }, /selection/);
  // Empty space removes freely: no Sun, no two-body minimum.
  assert.ok(parseScenario({ ...empty, edits: [star(), remove("Star 1"), star()] }).ok);
  assert.ok(parseScenario({ ...empty, view: {} }).ok);
});

test("builder names mirror lab.rs: template bases and the smallest free number", async () => {
  const { readFile } = await import("node:fs/promises");
  const source = await readFile(
    new URL("../../crates/simulation-wasm/src/lab.rs", import.meta.url),
    "utf8",
  );
  const block = /pub const TEMPLATES: \[&str; (\d+)\] = \[([^\]]*)\]/.exec(source);
  assert.ok(block, "lab.rs TEMPLATES not found");
  const names = [...block[2].matchAll(/"([^"]*)"/g)].map((m) => m[1]);
  assert.equal(names.length, Number(block[1]));
  assert.deepEqual([...S.TEMPLATE_BASE_NAMES], names);
  assert.match(source, /label\("Star",/, "builder stars are named Star n");
  assert.match(source, /\(1\.\.=MAX_BODIES \+ 1\)/, "label takes the smallest free n from 1");
  assert.match(source, /pub const MAX_BODIES: usize = 16;/);
  assert.match(source, /pub const STAR_KINDS: \[&str; 6\]/);
  assert.equal(S.builderName("Star", new Set()), "Star 1");
  assert.equal(S.builderName("Star", new Set(["Star 1", "Star 3"])), "Star 2");
});

test("v1 recipes decode, upgrade to v2 and keep the v1 subset", async () => {
  const v1 = {
    ...base,
    version: 1,
    preset: 1,
    edits: [remove("Moon"), mass, add],
    view: { selected: "Nova", guides: true },
  };
  const upgraded = { ...v1, version: 2 };
  assert.deepEqual(parseScenario(v1), { ok: true, value: upgraded });
  assert.deepEqual(parseScenarioJson(JSON.stringify(v1)), { ok: true, value: upgraded });
  assert.match(S.serializeScenario(v1), /"version":2,/, "the encoder always writes v2");
  for (const patch of [
    { preset: 2 },
    { edits: [star()] },
    { edits: [body(10, "Sun")] },
    { edits: [{ type: "setState", name: "Earth", positionM: [1, 0, 0], velocityMS: [0, 1, 0] }] },
    { view: { overlays } },
  ]) {
    invalid({ ...v1, ...patch }, /version 1|overlays/);
  }
  // A stored v1 row is read back upgraded; rewriting it stores v2.
  const idb = new FakeIndexedDB();
  const store = createIndexedDbStore(() => idb);
  const id = await store.put(base);
  idb.seed({ id, scenario: v1 });
  assert.deepEqual(await store.get(id), upgraded);
  await store.put(await store.get(id), id);
  assert.equal(idb.dbs.get("space-lab").stores.get("scenarios").rows.get(id).scenario.version, 2);
});

test("v2 rejects unknown keys, bad numbers, bad ids, bad hosts and impossible steps", () => {
  const sys = [star(), body(2)]; // Star 1, Earth 1
  const cases = [
    // unknown or missing keys
    [{ ...star(), id: 3 }, /"id"/],
    [{ ...companion(), index: 0 }, /"index"/],
    [{ ...body(2), name: "Earth 1" }, /"name"/],
    [{ ...place("Earth 1"), index: 1 }, /"index"/],
    [{ type: "addStar", kind: 1, positionM: [0, 0, 0] }, /velocity/],
    [{ type: "addBody", template: 2, host: "Star 1", orbitM: 1e11 }, /number or null/],
    [{ type: "addCompanion", kind: 0, host: "Star 1" }, /separation/],
    [{ type: "setState", name: "Earth 1", velocityMS: [0, 0, 0] }, /position/],
    // vectors
    [star(1, [0, 0]), /three finite/],
    [star(1, [0, 0, 0, 0]), /three finite/],
    [star(1, { 0: 0, 1: 0, 2: 0, length: 3 }), /three finite/],
    [star(1, [0, 0, Number.NaN]), /finite/],
    [star(1, [0, 0, 0], [Infinity, 0, 0]), /finite/],
    [star(1, [0, "1", 0]), /finite/],
    [place("Earth 1", [0, 0, null]), /finite/],
    [place("Earth 1", [0, 0, 0], [0, 0, -Infinity]), /finite/],
    // positive scalars
    [companion("Star 1", 0, 0), /positive, finite/],
    [companion("Star 1", 0, Number.NaN), /positive, finite/],
    [body(2, "Star 1", -1), /positive, finite/],
    [body(2, "Star 1", 1e11, 0), /positive, finite/],
    [body(2, "Star 1", 1e11, Infinity), /positive, finite/],
    [body(2, "Star 1", 1e11, "6e24"), /positive, finite/],
    // catalog ids
    [star(6), /star kind must be a whole number from 0 to 5/],
    [star(-1), /star kind/],
    [star(1.5), /star kind/],
    [star("1"), /star kind/],
    [companion("Star 1", 9), /star kind/],
    [body(18), /template must be a whole number from 0 to 17/],
    [body(Number.NaN), /template/],
    [body(null), /template/],
    // hosts and builder rules
    [companion("Earth 1"), /star added by the builder/],
    [companion("Star 9"), /"Star 9", which is not in the system/],
    [body(2, "Nobody"), /not in the system/],
    [body(2, 0), /must name a body/],
    [place("Earth 2"), /not in the system/],
    [{ type: "addPlanet", orbitM: 1.5e11, massKg: 6e24 }, /Empty space/],
  ];
  for (const [edit, pattern] of cases) {
    invalid({ ...empty, edits: [...sys, edit] }, pattern);
  }
  // Preset rules: setState only on builder bodies, never under the observed preset.
  invalid({ ...base, edits: [place("Earth")] }, /not added by the builder/);
  invalid({ ...base, edits: [add, place("Nova")] }, /not added by the builder/);
  invalid({ ...base, edits: [companion("Sun")] }, /star added by the builder/);
  invalid({ ...base, preset: 1, edits: [star(), place("Star 1")] }, /observed Solar System/);
  assert.ok(parseScenario({ ...base, edits: [star(), place("Star 1"), body(16, "Sun")] }).ok);
  invalid({ ...base, edits: [remove("Sun")] }, /must stay/);
  // At most 16 bodies (preset 1 starts with 11), so builder names stay within lab.rs' range.
  assert.ok(parseScenario({ ...empty, edits: Array(16).fill(star()) }).ok);
  invalid({ ...empty, edits: Array(17).fill(star()) }, /^Edit 17 would exceed 16 bodies/);
  invalid({ ...base, preset: 1, edits: [...Array(5).fill(star()), add] }, /^Edit 6 would exceed/);
  // At most 64 edits.
  const shuffle = [star(), remove("Star 1")];
  assert.ok(parseScenario({ ...empty, edits: Array(32).fill(shuffle).flat() }).ok);
  invalid({ ...empty, edits: [...Array(32).fill(shuffle).flat(), star()] }, /64 edits/);
});

test("body names over 64 characters and bad overlays are rejected", () => {
  const long = "x".repeat(65);
  for (const edit of [
    remove(long),
    { ...mass, name: long },
    body(2, long),
    companion(long),
    place(long),
    remove("🌍".repeat(65)),
  ]) {
    invalid({ ...empty, edits: [edit] }, /more than 64 characters/);
  }
  invalid({ ...empty, edits: [star()], view: { selected: long } }, /more than 64 characters/);
  invalid({ ...empty, edits: [remove("x".repeat(64))] }, /not in the system/);
  for (const value of [
    null,
    [],
    true,
    { hz: true, roche: true },
    { hz: true, roche: true, lagrange: 1 },
    { hz: "yes", roche: true, lagrange: true },
    { ...overlays, labels: true },
  ]) {
    invalid({ ...base, view: { overlays: value } });
  }
  invalid({ ...base, view: { overlays: { ...overlays, __proto__: { hz: true } } } });
});

test("recipeFromHistory builds a validated v2 recipe from the edit log", () => {
  const header = { name: "Binary", createdAt: base.createdAt, appVersion: "0.2.0", preset: 0 };
  const built = S.recipeFromHistory(header, [
    mass,
    { type: "loadPreset", preset: 2 },
    star(),
    { type: "reset" },
    star(1),
    companion(),
    body(4, "Star 2"),
  ]);
  assert.deepEqual(built, {
    ok: true,
    value: {
      ...base,
      ...header,
      preset: 2,
      edits: [star(1), companion(), body(4, "Star 2")],
    },
  });
  assert.equal(S.recipeFromHistory(header, []).value.preset, 0);
  const view = { selected: "Earth", overlays };
  assert.deepEqual(S.recipeFromHistory({ ...header, view }, [add]).value.view, view);
  assert.match(S.recipeFromHistory(header, [star(), body(2, "Star 2")]).message, /^Edit 2/);
  assert.match(S.recipeFromHistory(header, Array(65).fill(mass)).message, /64 edits/);
  assert.match(S.recipeFromHistory({ ...header, preset: 7 }, []).message, /preset/);
  assert.ok(S.recipeFromHistory(header, [...Array(70).fill(mass), { type: "reset" }, mass]).ok);
});

test("setStarAge (worker-v1.5) names a builder star and a non-negative age", () => {
  const age = (name, ageS) => ({ type: "setStarAge", name, ageS });
  const recipe = { ...empty, edits: [star(1), body(10), age("Star 1", 1.44e17), age("Star 1", 0)] };
  assert.deepEqual(parseScenario(recipe), { ok: true, value: recipe });
  const built = S.recipeFromHistory({ ...base, preset: 0 }, [
    { type: "loadPreset", preset: 2 },
    star(1),
    age("Star 1", 1e17),
  ]);
  assert.ok(built.ok);
  assert.deepEqual(built.value.edits.at(-1), age("Star 1", 1e17));
  for (const [edit, pattern] of [
    [age("Super-Earth 1", 1e17), /not a builder star/],
    [age("Star 2", 1e17), /"Star 2", which is not in the system/],
    [age("Star 1", -1), /0 or more/],
    [age("Star 1", Number.NaN), /0 or more/],
    [age("Star 1", Infinity), /0 or more/],
    [age("Star 1", "1e17"), /0 or more/],
    [{ type: "setStarAge", name: "Star 1" }, /0 or more/],
    [{ ...age("Star 1", 1), index: 0 }, /"index"/],
  ]) {
    invalid({ ...empty, edits: [star(1), body(10), edit] }, pattern);
  }
  // The catalog Sun is not a builder star, and version 1 files cannot hold the edit.
  invalid({ ...base, edits: [age("Sun", 1e17)] }, /not a builder star/);
  invalid({ ...base, version: 1, edits: [age("Sun", 1e17)] }, /version 1/);
});

test("replaceStar (worker-v1.6) renames a black hole and keeps later edits consistent", () => {
  const swap = (name, kind) => ({ type: "replaceStar", name, kind });
  const hole = { ...base, preset: 1, edits: [swap("Sun", 5), mass] };
  assert.deepEqual(parseScenario(hole), { ok: true, value: hole });
  // The renamed body is the new name for later edits, a builder star, and still cannot go.
  assert.ok(
    parseScenario({ ...base, edits: [swap("Sun", 5), { ...mass, name: "Sun (black hole)" }] }).ok,
  );
  assert.ok(
    parseScenario({
      ...base,
      edits: [
        swap("Sun", 5),
        { type: "addCompanion", kind: 0, host: "Sun (black hole)", separationM: 3e12 },
      ],
    }).ok,
  );
  invalid({ ...base, edits: [swap("Sun", 5), { ...mass, name: "Sun" }] }, /"Sun", which is not/);
  invalid({ ...base, edits: [swap("Sun", 5), remove("Sun (black hole)")] }, /must stay/);
  // Another kind keeps the name; non-stars, unknown kinds and v1 files are refused.
  assert.ok(parseScenario({ ...base, edits: [swap("Sun", 1), remove("Mars"), swap("Sun", 0)] }).ok);
  invalid({ ...base, edits: [swap("Earth", 5)] }, /not a star/);
  invalid({ ...base, edits: [swap("Sun", 6)] }, /star kind/);
  invalid({ ...base, edits: [swap("Sun", 5), swap("Sun", 5)] }, /"Sun", which is not/);
  invalid({ ...base, version: 1, edits: [swap("Sun", 5)] }, /version 1/);
  invalid(
    { ...empty, edits: [star(1), swap("Star 1", 5), star(1), swap("Star 1", 5)] },
    /two bodies/,
  );
  // STATE-M1c #6: like the engine, a black hole made a black hole again keeps its name.
  const twice = [
    swap("Sun", 5),
    swap("Sun (black hole)", 5),
    { ...mass, name: "Sun (black hole)" },
  ];
  assert.ok(parseScenario({ ...base, edits: twice }).ok);
  invalid({ ...base, edits: [...twice, { ...mass, name: "Sun (black hole) (black hole)" }] });
  // A builder star can be replaced too; the edit log round-trips.
  const built = S.recipeFromHistory({ ...base, preset: 0 }, [
    { type: "loadPreset", preset: 1 },
    swap("Sun", 5),
  ]);
  assert.ok(built.ok);
  assert.deepEqual(built.value.edits, [swap("Sun", 5)]);
});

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
  await rejectsWith(store.saveAutosave({ ...base, version: 3 }), "invalid", /newer version/);
  await rejectsWith(store.put({ ...base, __proto__: { x: 1 }, extra: 1 }), "invalid");

  const good = await store.put(base);
  idb.seed({ id: 7, scenario: { ...base, version: 3 } });
  idb.seed({ id: 8, scenario: { ...base, name: 42 } });
  idb.seed({ id: 9, nope: true });
  idb.seed({ id: AUTOSAVE_KEY, scenario: { ...base, edits: [remove("Sun")] } });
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

test("store lists rows under odd keys as unreadable and deletes them (SECURITY-0087 L4)", async () => {
  const idb = new FakeIndexedDB();
  const store = createIndexedDbStore(() => idb);
  const good = await store.put(base);
  await store.saveAutosave({ ...base, name: "Recovery" });
  idb.seed({ id: "hidden-string-key", scenario: base });
  idb.seed({ id: 1.5, scenario: base });
  idb.seed({ id: [1], scenario: base });
  idb.seed({ id: "\u202Espoof", scenario: base });
  const listed = await store.list();
  assert.deepEqual(
    listed.saved.map((s) => s.id),
    [good],
  );
  const odd = listed.unreadable.map((u) => u.id);
  assert.equal(odd.length, 4, "every odd-key row is listed, the autosave is not");
  for (const { id, message } of listed.unreadable) {
    assert.equal(typeof id, "object");
    assert.match(message, /key Space Lab never uses/);
    assert.doesNotMatch(id.label, /[\p{Cc}\p{Cf}]/u, "labels are safe to display");
  }
  assert.equal(new Set(odd.map((id) => id.token)).size, 4, "tokens are unique");
  // Numbered in key order (the fake orders keys more loosely than IndexedDB, so compare as a set).
  assert.deepEqual(odd.map((id) => id.label.replace(/^entry \d /, "")).sort(), [
    "with a list key",
    'with key "\\u{202E}spoof"',
    'with key "hidden-string-key"',
    "with number key 1.5",
  ]);
  assert.deepEqual(
    odd.map((id) => id.label.split(" ")[1]),
    ["1", "2", "3", "4"],
  );
  // Only handles from list() delete; a forged look-alike is refused.
  await rejectsWith(store.delete({ label: odd[0].label, token: odd[0].token }), "invalid");
  for (const id of odd) await store.delete(id);
  const after = await store.list();
  assert.deepEqual(after.unreadable, []);
  assert.deepEqual(
    after.saved.map((s) => s.id),
    [good],
  );
  assert.equal((await store.getAutosave()).name, "Recovery", "the autosave slot is untouched");
  assert.equal(idb.connections, 0);
});

test("stored rows keep the pre-amendment name rule; writes need a valid name (CLAUDE-0092 M2)", async () => {
  // A save written before the displayed-name safety amendment, with an RLM in a Hebrew name.
  const legacy = { ...base, name: "ניסוי מסלול\u200F 2", edits: [mass] };
  const idb = new FakeIndexedDB();
  const store = createIndexedDbStore(() => idb);
  await store.list(); // creates the database
  idb.seed({ id: 1, scenario: legacy });
  idb.seed({ id: AUTOSAVE_KEY, scenario: legacy });
  idb.seed({ id: 2, scenario: { ...base, name: "Bad\u0007" } }); // Cc: unreadable under v1 too
  const listed = await store.list();
  assert.deepEqual(listed.saved, [{ id: 1, scenario: legacy }], "it loads, not unreadable");
  assert.deepEqual(
    listed.unreadable.map((u) => u.id),
    [2],
  );
  assert.deepEqual(await store.get(1), legacy);
  assert.deepEqual(await store.getAutosave(), legacy);
  // Writing it again requires a name that satisfies the current rule, with a clear message.
  const why = /^The scenario name contains a text-direction control.*Choose a new name/;
  await rejectsWith(store.put(legacy), "invalid", why);
  await rejectsWith(store.put(legacy, 1), "invalid", why);
  await rejectsWith(store.saveAutosave(legacy), "invalid", why);
  await rejectsWith(store.duplicate(1, `${legacy.name} (copy)`), "invalid", why);
  assert.deepEqual(await store.get(1), legacy, "nothing stored is rewritten");
  // Rename fixes the row; a duplicate under a valid name is a normal save.
  const fixed = S.withoutDirectionControls(legacy.name);
  assert.equal(fixed, "ניסוי מסלול 2");
  await store.put({ ...legacy, name: fixed }, 1);
  assert.equal((await store.get(1)).name, fixed);
  assert.equal((await store.get(await store.duplicate(1, "Copy"))).name, "Copy");
  // The codec: the current rule by default, the stored rule only on request.
  assert.equal(parseScenario(legacy).ok, false);
  assert.deepEqual(parseScenario(legacy, "stored"), { ok: true, value: legacy });
  assert.match(S.nameRuleIssue(legacy.name), why);
  assert.equal(S.nameRuleIssue(fixed), null);
  assert.equal(parseScenario({ ...base, name: "Bad\u0007" }, "stored").ok, false);
  // Export of a stored row keeps its bytes (a backup); export of anything else stays strict.
  assert.throws(
    () => exportScenario(legacy),
    (e) => why.test(e.message),
  );
  assert.equal(await exportScenario(legacy, "stored").text(), JSON.stringify(legacy));
  // Importing that file is refused with the readable reason, as the amendment requires.
  const back = await importScenario(exportScenario(legacy, "stored"));
  assert.equal(back.ok, false);
  assert.match(back.message, why);
  assert.equal(idb.connections, 0);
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

test("TASK-0108: expectedMerge is optional, round-trips and is checked against the recipe", async () => {
  const merge = { absorbed: "Star 2", survivor: "Star 1", timeS: 86_400 };
  const binary = { ...empty, edits: [star(1), star(1, [3e9, 0, 0])] };
  // Old saves have no such field and decode without one.
  assert.equal("expectedMerge" in parseScenario(binary).value, false);
  const recipe = { ...binary, expectedMerge: merge };
  const parsed = parseScenario(recipe);
  assert.deepEqual(parsed, { ok: true, value: recipe });
  assert.notEqual(parsed.value.expectedMerge, merge, "the record is copied");
  const text = S.serializeScenario(parsed.value);
  assert.deepEqual(parseScenarioJson(text), parsed);
  assert.deepEqual(await importScenario(exportScenario(recipe)), parsed);
  // Both bodies are in the system the recipe builds (merges happen only while the run advances).
  invalid({ ...recipe, expectedMerge: { ...merge, absorbed: "Star 3" } }, /collision.*"Star 3"/);
  invalid({ ...recipe, expectedMerge: { ...merge, survivor: "Earth" } }, /collision.*"Earth"/);
  invalid({ ...recipe, expectedMerge: { ...merge, survivor: "Star 2" } }, /itself/);
  for (const timeS of [0, -1, "86400", Number.NaN, null, Infinity]) {
    invalid({ ...recipe, expectedMerge: { ...merge, timeS } }, /time/);
  }
  invalid({ ...recipe, expectedMerge: { ...merge, day: 1 } }, /unsupported field "day"/);
  const { timeS: _t, ...noTime } = merge;
  invalid({ ...recipe, expectedMerge: noTime }, /missing timeS/);
  invalid({ ...recipe, expectedMerge: [merge] }, /JSON object/);
  // A name the engine never shows (displayed-name safety) cannot be recorded.
  invalid({ ...recipe, expectedMerge: { ...merge, absorbed: "Star\u202E 2" } }, /direction/);
  invalid({ ...recipe, expectedMerge: { ...merge, absorbed: "\u3164" } }, /visible/);
  // Version 1 had no collisions to record.
  invalid({
    ...base,
    version: 1,
    expectedMerge: { absorbed: "Mars", survivor: "Earth", timeS: 1 },
  });
  // recipeFromHistory passes it through.
  const header = { name: "Binary", createdAt: base.createdAt, appVersion: "0.1.0", preset: 2 };
  const built = S.recipeFromHistory({ ...header, expectedMerge: merge }, binary.edits);
  assert.deepEqual(built.value.expectedMerge, merge);
  assert.equal("expectedMerge" in S.recipeFromHistory(header, binary.edits).value, false);
});
