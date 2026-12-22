export type Edit =
  | { type: "setMass"; name: string; massKg: number }
  | { type: "addPlanet"; orbitM: number; massKg: number }
  | { type: "removeBody"; name: string };

export type Scenario = {
  schema: "space-lab/scenario";
  version: 1;
  name: string;
  createdAt: string;
  appVersion: string;
  preset: 0 | 1;
  edits: Edit[];
  view?: { selected?: string; trueScale?: boolean; guides?: boolean };
};

export type Result = { ok: true; value: Scenario } | { ok: false; message: string };

const MAX_BYTES = 64 * 1024;
const MAX_NAME = 80;
const TOO_LARGE = "The scenario exceeds the 64 KiB limit.";
const INNER = ["Sun", "Mercury", "Venus", "Earth", "Mars"];
const SOLAR = [...INNER, "Moon", "Jupiter", "Saturn", "Uranus", "Neptune", "Pluto"];

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("The scenario and each of its edits and view settings must be JSON objects.");
  }
  const proto = Object.getPrototypeOf(value);
  if (proto !== null && proto !== Object.prototype) {
    throw new Error("Use plain JSON objects in the scenario.");
  }
  // Read only own data fields, without invoking getters or inheriting defaults.
  const fields: Record<string, unknown> = Object.create(null);
  for (const key of Reflect.ownKeys(value)) {
    const field = Object.getOwnPropertyDescriptor(value, key);
    if (typeof key !== "string" || !field?.enumerable || !("value" in field)) {
      throw new Error("The scenario contains an unsupported field.");
    }
    fields[key] = field.value;
  }
  return fields;
}

function checkKeys(value: object, allowed: string[]) {
  if (Object.keys(value).some((key) => !allowed.includes(key))) {
    throw new Error("The scenario contains an unsupported field.");
  }
}

function positive(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    throw new Error(`${label} must be a positive, finite number.`);
  }
  return value;
}

function bodyName(value: unknown, bodies: Set<string>): string {
  if (typeof value !== "string" || !bodies.has(value)) {
    throw new Error("The scenario refers to a body that is missing at this step.");
  }
  return value;
}

// Track names in replay order. Only the lab can check physical limits and encounters.
function readEdit(value: unknown, bodies: Set<string>): Edit {
  const edit = record(value);
  switch (edit.type) {
    case "setMass":
      checkKeys(edit, ["type", "name", "massKg"]);
      return {
        type: edit.type,
        name: bodyName(edit.name, bodies),
        massKg: positive(edit.massKg, "Mass in kg"),
      };
    case "addPlanet":
      checkKeys(edit, ["type", "orbitM", "massKg"]);
      if (bodies.has("Nova")) throw new Error("Remove Nova before adding another planet.");
      bodies.add("Nova");
      return {
        type: edit.type,
        orbitM: positive(edit.orbitM, "Orbit radius in metres"),
        massKg: positive(edit.massKg, "Mass in kg"),
      };
    case "removeBody": {
      checkKeys(edit, ["type", "name"]);
      const name = bodyName(edit.name, bodies);
      if (name === "Sun" || bodies.size <= 2) {
        throw new Error("Keep the Sun and at least one other body.");
      }
      bodies.delete(name);
      return { type: edit.type, name };
    }
    default:
      throw new Error("The scenario contains an unknown edit type.");
  }
}

function readEdits(value: unknown, bodies: Set<string>): Edit[] {
  if (!Array.isArray(value) || value.length > 64) {
    throw new Error("Provide a list of at most 64 edits.");
  }
  // A JSON array has one own key per entry plus its length.
  if (Reflect.ownKeys(value).length !== value.length + 1) {
    throw new Error("The edits list must contain only consecutive entries.");
  }
  const edits: Edit[] = [];
  for (let index = 0; index < value.length; index++) {
    const entry = Object.getOwnPropertyDescriptor(value, index);
    if (!entry?.enumerable || !("value" in entry)) {
      throw new Error("The edits list contains a missing or invalid entry.");
    }
    edits.push(readEdit(entry.value, bodies));
  }
  return edits;
}

function readView(value: unknown, bodies: Set<string>) {
  const fields = record(value);
  checkKeys(fields, ["selected", "trueScale", "guides"]);
  const view: NonNullable<Scenario["view"]> = {};
  if (Object.hasOwn(fields, "selected")) view.selected = bodyName(fields.selected, bodies);
  for (const key of ["trueScale", "guides"] as const) {
    if (!Object.hasOwn(fields, key)) continue;
    const flag = fields[key];
    if (typeof flag !== "boolean") throw new Error(`The ${key} setting must be true or false.`);
    view[key] = flag;
  }
  return view;
}

function migrate(input: Record<string, unknown>): Record<string, unknown> {
  // Future versions can upgrade earlier recipes here before current-schema validation.
  if (input.version === 1) return input;
  if (typeof input.version === "number" && Number.isInteger(input.version) && input.version > 1) {
    throw new Error("This scenario needs a newer version of Space Lab.");
  }
  throw new Error("The scenario version is missing or invalid.");
}

function isTimestamp(value: unknown): value is string {
  if (typeof value !== "string" || !Number.isFinite(Date.parse(value))) return false;
  // Reject calendar rollover (e.g. February 30) even when Date.parse accepts it.
  const iso = new Date(value).toISOString();
  return value === iso || value === iso.replace(".000Z", "Z");
}

export function requireScenario(value: unknown): Scenario {
  const input = record(value);
  if (input.schema !== "space-lab/scenario") throw new Error("Choose a Space Lab scenario.");
  const data = migrate(input);
  checkKeys(data, [
    "schema",
    "version",
    "name",
    "createdAt",
    "appVersion",
    "preset",
    "edits",
    "view",
  ]);
  const { name, createdAt, appVersion, preset, edits } = data;
  // A Unicode code point occupies at most two UTF-16 code units.
  if (
    typeof name !== "string" ||
    name.length > 2 * MAX_NAME ||
    !name.trim() ||
    [...name].length > MAX_NAME
  ) {
    throw new Error(`Enter a scenario name of 1 to ${MAX_NAME} characters.`);
  }
  if (!isTimestamp(createdAt)) {
    throw new Error("Use a valid UTC creation date such as 2026-01-01T00:00:00.000Z.");
  }
  if (typeof appVersion !== "string" || !appVersion.trim()) {
    throw new Error("Include the app version that created this scenario.");
  }
  if (appVersion.length > MAX_BYTES) throw new Error(TOO_LARGE);
  if (preset !== 0 && preset !== 1) throw new Error("Choose a supported starting preset.");
  const bodies = new Set(preset === 0 ? INNER : SOLAR);
  const scenario: Scenario = {
    schema: "space-lab/scenario",
    version: 1,
    name,
    createdAt,
    appVersion,
    preset,
    edits: readEdits(edits, bodies),
  };
  if (Object.hasOwn(data, "view")) scenario.view = readView(data.view, bodies);
  if (new TextEncoder().encode(JSON.stringify(scenario)).length > MAX_BYTES)
    throw new Error(TOO_LARGE);
  return scenario;
}

export function parseScenario(value: unknown): Result {
  try {
    return { ok: true, value: requireScenario(value) };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : "Invalid scenario." };
  }
}

export function exportScenario(scenario: Scenario): Blob {
  return new Blob([JSON.stringify(requireScenario(scenario))], { type: "application/json" });
}

export async function importScenario(file: File): Promise<Result> {
  if (file.size > MAX_BYTES) return { ok: false, message: TOO_LARGE };
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
    return parseScenario(JSON.parse(text));
  } catch {
    return { ok: false, message: "Could not read the scenario. Choose a UTF-8 JSON file." };
  }
}
