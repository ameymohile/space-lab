import assert from "node:assert/strict";
import test from "node:test";
import { exportScenario, importScenario, parseScenario } from "./scenario.js";
import { scenarioStore } from "./store.js";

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
  assert.equal(result.ok, false);
  assert.match(result.message, pattern);
}

test("v1 survives migration, JSON export and file import without sharing references", async () => {
  const recipe = {
    ...base,
    preset: 1,
    edits: [remove("Moon"), mass, add, remove("Nova"), add, { ...mass, name: "Nova" }],
    view: { selected: "Nova", guides: false, trueScale: true },
  };
  const parsed = parseScenario(recipe);
  assert.deepEqual(parsed, { ok: true, value: recipe });
  assert.notEqual(parsed.value.edits[1], mass);
  assert.notEqual(parsed.value.view, recipe.view);
  const blob = exportScenario(recipe);
  assert.equal(blob.type, "application/json");
  assert.deepEqual(await importScenario(new File([blob], "recipe.json")), parsed);
  assert.deepEqual(parseScenario(base), { ok: true, value: base });
  assert.ok(parseScenario({ ...base, createdAt: "2026-01-01T00:00:00Z" }).ok);
});

test("rejects malformed headers and gives future versions a specific error", () => {
  for (const value of [null, [], true, 0, "{}", {}, new Date()]) invalid(value);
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
    { preset: "0" },
    { preset: 2 },
    { preset: NaN },
    { name: 10 },
    { name: "  " },
    { appVersion: "" },
    { appVersion: 1 },
    { createdAt: 0 },
    { createdAt: "2026-02-29T00:00:00Z" },
    { createdAt: "bad date" },
    { edits: {} },
    { view: null },
    { view: undefined },
    { view: [] },
    { view: { selected: 2 } },
    { view: { guides: 1 } },
    { view: { trueScale: "yes" } },
  ]) {
    invalid({ ...base, ...patch });
  }
  invalid({ ...base, version: 2, extra: true }, /newer version/);
});

test("rejects unknown fields at every level and unsupported commands", () => {
  invalid({ ...base, elapsedS: 3600 });
  invalid({ ...base, ["__proto__"]: {} });
  invalid({ ...base, view: { camera: true } });
  for (const edit of [
    null,
    [],
    { type: "play" },
    { ...mass, index: 3 },
    { ...add, name: "Nova" },
    { ...remove("Earth"), massKg: 1 },
    { type: "setMass", index: 0, massKg: 1 },
  ]) {
    invalid({ ...base, edits: [edit] });
  }
});

test("rejects accessors without reading them", () => {
  let called = false;
  const getter = {
    enumerable: true,
    get() {
      called = true;
      return mass;
    },
  };
  invalid(Object.defineProperty({ ...base }, "schema", getter));
  invalid({ ...base, edits: Object.defineProperty([], 0, getter) });
  assert.equal(called, false);
});

test("requires finite positive SI values", () => {
  for (const value of [0, -1, NaN, Infinity, -Infinity, null, undefined, "1", true]) {
    for (const edit of [
      { ...mass, massKg: value },
      { ...add, orbitM: value },
      { ...add, massKg: value },
    ]) {
      invalid({ ...base, edits: [edit] });
    }
  }
});

test("checks body presence in edit order and final selection", () => {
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
    invalid({ ...base, edits });
  }
  invalid({ ...base, edits: [remove("Earth")], view: { selected: "Earth" } });
  assert.ok(parseScenario({ ...base, preset: 1, view: { selected: "Pluto" } }).ok);
});

test("accepts exactly 80 code points and 64 edits, rejecting gaps and overflow", () => {
  const name = "🌍".repeat(80);
  const edits = Array(64).fill(mass);
  assert.ok(parseScenario({ ...base, name, edits }).ok);
  invalid({ ...base, name: `${name}x` });
  invalid({ ...base, edits: [...edits, mass] });
  invalid({ ...base, edits: Array(2) });
  invalid({ ...base, edits: Object.assign([], { extra: 1 }) });
});

test("rejects oversized files before reading and bounds the encoded recipe", async () => {
  const json = JSON.stringify({ ...base, name: "🌍" });
  const padding = " ".repeat(65536 - Buffer.byteLength(json));
  const file = new File([json, padding], "limit.json");
  assert.ok((await importScenario(file)).ok);
  const large = new File([file, " "], "large.json");
  large.arrayBuffer = () => assert.fail("Oversized input was read");
  assert.match((await importScenario(large)).message, /64 KiB/);
  const huge = { ...base, appVersion: "é".repeat(32768) };
  invalid(huge, /64 KiB/);
  assert.throws(() => exportScenario(huge), /64 KiB/);
});

test("file errors, invalid UTF-8, malformed JSON and invalid recipes return readable errors", async () => {
  const bytes = Buffer.from(JSON.stringify(base));
  bytes[bytes.indexOf(base.name)] = 255;
  for (const part of ["{", bytes, JSON.stringify({ ...base, preset: 9 })]) {
    const result = await importScenario(new File([part], "bad.json"));
    assert.equal(result.ok, false);
    assert.match(result.message, /\.$/);
  }
  const unreadable = new File([], "missing.json");
  unreadable.arrayBuffer = async () => {
    throw new Error("read failed");
  };
  assert.equal((await importScenario(unreadable)).ok, false);
});

test("storage rejects invalid writes and reports missing IndexedDB in Node", async () => {
  await assert.rejects(scenarioStore.delete("autosave"), /valid saved scenario/);
  await assert.rejects(scenarioStore.put(base, "autosave"), /valid saved scenario/);
  await assert.rejects(scenarioStore.put({ ...base, name: "" }), /scenario name/);
  await assert.rejects(scenarioStore.saveAutosave({ ...base, version: 2 }), /newer version/);
  await assert.rejects(scenarioStore.list(), /storage is unavailable/);
  await assert.rejects(scenarioStore.put(base), /storage is unavailable/);
});
