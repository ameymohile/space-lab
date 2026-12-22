// Scenario v1: a reproducible recipe (preset + ordered edits), not a state dump.
// Contract: docs/contracts/scenario-v1.md. Every input here is untrusted (files, IndexedDB rows).

export type Edit =
  | { type: "setMass"; name: string; massKg: number }
  | { type: "addPlanet"; orbitM: number; massKg: number }
  | { type: "removeBody"; name: string };

export type ScenarioView = { selected?: string; trueScale?: boolean; guides?: boolean };

export type Scenario = {
  schema: typeof SCENARIO_SCHEMA;
  version: typeof SCENARIO_VERSION;
  name: string;
  createdAt: string;
  appVersion: string;
  preset: Preset;
  edits: Edit[];
  view?: ScenarioView;
};

export type Result = { ok: true; value: Scenario } | { ok: false; message: string };

export const SCENARIO_SCHEMA = "space-lab/scenario";
export const SCENARIO_VERSION = 1;
export const MAX_SCENARIO_BYTES = 64 * 1024;
export const MAX_EDITS = 64;
export const MAX_NAME_CHARS = 80;
const MAX_APP_VERSION = 32;
/** The body the adapter creates for addPlanet (wasm-v1). One at a time. */
export const ADDED_BODY = "Nova";

const INNER = ["Sun", "Mercury", "Venus", "Earth", "Mars"] as const;
/** Starting bodies per preset (wasm-v1.md v1.2). Order is irrelevant here; names are exact. */
export const PRESET_BODIES = [
  INNER,
  [...INNER, "Jupiter", "Saturn", "Uranus", "Neptune", "Moon", "Pluto"],
] as const;
export type Preset = 0 | 1;

const TOO_LARGE = "The scenario file is larger than the 64 KiB limit.";
const HEADER_KEYS = ["schema", "version", "name", "createdAt", "appVersion", "preset", "edits"];
const TOP_KEYS = [...HEADER_KEYS, "view"];
// C0/C1 controls and unpaired UTF-16 surrogates have no business in a display name.
const BAD_TEXT = /[\p{Cc}\p{Cs}]/u;

/** Thrown for invalid input. Its message is a user-readable sentence. */
export class ScenarioError extends Error {
  override name = "ScenarioError";
}

function fail(message: string): never {
  throw new ScenarioError(message);
}

/** Quote untrusted text for an error message: short, escaped, no control characters. */
function quote(text: string): string {
  const short = [...text].slice(0, 24).join("");
  return JSON.stringify(short.length < text.length ? `${short}…` : short);
}

function isPlainObject(value: unknown): value is object {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === null || proto === Object.prototype;
}

/** An own, enumerable data property, read without invoking getters or the prototype chain. */
function ownData(value: object, key: string | number): { found: boolean; value?: unknown } {
  const field = Object.getOwnPropertyDescriptor(value, key);
  if (!field) return { found: false };
  if (!field.enumerable || !("value" in field)) fail("The scenario contains an unsupported field.");
  return { found: true, value: field.value };
}

/**
 * Copy a plain JSON object into a null-prototype record, rejecting any key outside `allowed`
 * on first sight. `__proto__`, `constructor` and friends are just unknown keys here, so they
 * can never reach an object with a live prototype.
 */
function record(value: unknown, allowed: readonly string[], where: string) {
  if (!isPlainObject(value)) fail(`${where} must be a JSON object.`);
  const fields: Record<string, unknown> = Object.create(null);
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key !== "string") fail(`${where} contains an unsupported field.`);
    if (!allowed.includes(key)) fail(`${where} contains the unsupported field ${quote(key)}.`);
    fields[key] = ownData(value, key).value;
  }
  return fields;
}

function positive(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    fail(`${label} must be a positive, finite number.`);
  }
  return value;
}

function presentBody(value: unknown, bodies: Set<string>, where: string): string {
  if (typeof value !== "string") fail(`${where} must name a body.`);
  if (!bodies.has(value)) fail(`${where} names ${quote(value)}, which is not in the system then.`);
  return value;
}

// Track names in replay order. Only the adapter can check physical ranges and encounters.
function readEdit(value: unknown, bodies: Set<string>, step: number): Edit {
  const where = `Edit ${step}`;
  if (!isPlainObject(value)) fail(`${where} must be a JSON object.`);
  const type = ownData(value, "type").value;
  switch (type) {
    case "setMass": {
      const edit = record(value, ["type", "name", "massKg"], where);
      return {
        type,
        name: presentBody(edit.name, bodies, where),
        massKg: positive(edit.massKg, `${where}: the mass in kg`),
      };
    }
    case "addPlanet": {
      const edit = record(value, ["type", "orbitM", "massKg"], where);
      const orbitM = positive(edit.orbitM, `${where}: the orbit radius in metres`);
      const massKg = positive(edit.massKg, `${where}: the mass in kg`);
      if (bodies.has(ADDED_BODY)) fail(`${where} adds a planet, but ${ADDED_BODY} already exists.`);
      bodies.add(ADDED_BODY);
      return { type, orbitM, massKg };
    }
    case "removeBody": {
      const edit = record(value, ["type", "name"], where);
      const name = presentBody(edit.name, bodies, where);
      if (name === "Sun") fail(`${where} removes the Sun, which must stay.`);
      if (bodies.size <= 2) fail(`${where} would leave fewer than two bodies.`);
      bodies.delete(name);
      return { type, name };
    }
    default:
      fail(`${where} has an unknown type. Use setMass, addPlanet or removeBody.`);
  }
}

function readEdits(value: unknown, bodies: Set<string>): Edit[] {
  if (!Array.isArray(value)) fail("The edits must be a list.");
  if (value.length > MAX_EDITS) fail(`A scenario can hold at most ${MAX_EDITS} edits.`);
  if (Object.getPrototypeOf(value) !== Array.prototype) fail("The edits must be a JSON list.");
  // A JSON array has exactly one own key per entry plus `length`: no holes, no extras.
  if (Reflect.ownKeys(value).length !== value.length + 1) fail("The edits list is malformed.");
  const edits: Edit[] = [];
  for (let index = 0; index < value.length; index++) {
    const entry = ownData(value, index);
    if (!entry.found) fail("The edits list is malformed.");
    edits.push(readEdit(entry.value, bodies, index + 1));
  }
  return edits;
}

function readView(value: unknown, bodies: Set<string>): ScenarioView {
  const fields = record(value, ["selected", "trueScale", "guides"], "The view settings");
  const view: ScenarioView = {};
  if ("selected" in fields) view.selected = presentBody(fields.selected, bodies, "The selection");
  for (const key of ["trueScale", "guides"] as const) {
    if (!(key in fields)) continue;
    const flag = fields[key];
    if (typeof flag !== "boolean") fail(`The ${key} setting must be true or false.`);
    view[key] = flag;
  }
  return view;
}

function readName(value: unknown): string {
  const message = `Give the scenario a name of 1 to ${MAX_NAME_CHARS} characters.`;
  // Cheap bound first: a code point is at most two UTF-16 units.
  if (typeof value !== "string" || value.length > 2 * MAX_NAME_CHARS) fail(message);
  if (!value.trim() || [...value].length > MAX_NAME_CHARS) fail(message);
  if (BAD_TEXT.test(value)) fail("The scenario name contains control or invalid characters.");
  return value;
}

function isTimestamp(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 30) return false;
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/.test(value)) return false;
  const time = Date.parse(value);
  if (!Number.isFinite(time)) return false;
  // Reject calendar rollover (e.g. February 30) even when Date.parse accepts it.
  const iso = new Date(time).toISOString();
  return value === iso || value === iso.replace(".000Z", "Z");
}

function readVersion(value: object): number {
  const version = ownData(value, "version").value;
  if (typeof version !== "number" || !Number.isSafeInteger(version) || version < 1) {
    fail("The scenario version is missing or invalid.");
  }
  if (version > SCENARIO_VERSION) {
    fail(
      `This scenario was saved by a newer version of Space Lab (scenario version ${version}). ` +
        "Update Space Lab to open it.",
    );
  }
  return version;
}

/**
 * Upgrade a recipe of an older scenario version to the current one, before strict validation.
 * Version 1 is current, so this is the identity. A future v2 adds `if (version === 1) ...` steps
 * that return a v2-shaped object; validation then only ever sees the current shape.
 */
export function migrate(value: object, version: number): object {
  if (version === SCENARIO_VERSION) return value;
  return fail("The scenario version is missing or invalid.");
}

/** Validate an untrusted value. Throws ScenarioError. The result shares no references. */
export function requireScenario(value: unknown): Scenario {
  if (!isPlainObject(value)) fail("This is not a Space Lab scenario.");
  if (ownData(value, "schema").value !== SCENARIO_SCHEMA) {
    fail("This is not a Space Lab scenario.");
  }
  const data = record(migrate(value, readVersion(value)), TOP_KEYS, "The scenario");
  for (const key of HEADER_KEYS) {
    if (!(key in data)) fail(`The scenario is missing its ${key} field.`);
  }
  const name = readName(data.name);
  if (!isTimestamp(data.createdAt)) {
    fail("The creation date must be a UTC time such as 2026-01-01T00:00:00.000Z.");
  }
  const appVersion = data.appVersion;
  if (
    typeof appVersion !== "string" ||
    appVersion.length > MAX_APP_VERSION ||
    !/^[\x21-\x7e]+$/.test(appVersion)
  ) {
    fail(`The app version must be 1 to ${MAX_APP_VERSION} printable ASCII characters.`);
  }
  const preset = data.preset;
  if (preset !== 0 && preset !== 1) fail("The starting preset must be 0 or 1.");
  const bodies = new Set<string>(PRESET_BODIES[preset]);
  const scenario: Scenario = {
    schema: SCENARIO_SCHEMA,
    version: SCENARIO_VERSION,
    name,
    createdAt: data.createdAt,
    appVersion,
    preset,
    edits: readEdits(data.edits, bodies),
  };
  if ("view" in data) scenario.view = readView(data.view, bodies);
  return scenario;
}

/** Validate an untrusted value without throwing. */
export function parseScenario(value: unknown): Result {
  try {
    return { ok: true, value: requireScenario(value) };
  } catch (error) {
    // Never surface engine messages (e.g. stack overflow) as if they were user guidance.
    const message = error instanceof ScenarioError ? error.message : "The scenario is invalid.";
    return { ok: false, message };
  }
}

/** Parse untrusted JSON text, enforcing the byte cap before JSON.parse. No eval, no reviver. */
export function parseScenarioJson(text: string): Result {
  if (text.length > MAX_SCENARIO_BYTES) return { ok: false, message: TOO_LARGE };
  if (new TextEncoder().encode(text).length > MAX_SCENARIO_BYTES) {
    return { ok: false, message: TOO_LARGE };
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { ok: false, message: "The file is not valid JSON." };
  }
  return parseScenario(value);
}

/** Compact JSON for a validated recipe. Throws ScenarioError if the recipe is invalid. */
export function serializeScenario(scenario: Scenario): string {
  return JSON.stringify(requireScenario(scenario));
}

export function exportScenario(scenario: Scenario): Blob {
  return new Blob([serializeScenario(scenario)], { type: "application/json" });
}

/** Read an untrusted file. The size cap applies before any byte is read. */
export async function importScenario(file: Blob): Promise<Result> {
  if (file.size > MAX_SCENARIO_BYTES) return { ok: false, message: TOO_LARGE };
  let bytes: ArrayBuffer;
  try {
    bytes = await file.arrayBuffer();
  } catch {
    return { ok: false, message: "The file could not be read." };
  }
  // A lying `size` must not bypass the cap.
  if (bytes.byteLength > MAX_SCENARIO_BYTES) return { ok: false, message: TOO_LARGE };
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return { ok: false, message: "The file is not UTF-8 text." };
  }
  return parseScenarioJson(text);
}
