// Scenario v2: a reproducible recipe (preset + ordered edits), not a state dump.
// Contract: docs/contracts/scenario-v2.md (v1: scenario-v1.md). Every input here is untrusted
// (files, IndexedDB rows). v1 recipes decode and are upgraded in memory; the encoder writes v2.
import type { Vec3 } from "../model";

/** The scenario-v1 edits. They stay valid in v2. */
export type Edit =
  | { type: "setMass"; name: string; massKg: number }
  | { type: "addPlanet"; orbitM: number; massKg: number }
  | { type: "removeBody"; name: string };

/**
 * v2 builder edits, mirroring the worker-v1.3 requests without `id`. Bodies are referred to by
 * name: `host` replaces the host index, and setState's `name` replaces its `index`.
 */
export type BuilderEdit =
  | { type: "addStar"; kind: number; positionM: Vec3; velocityMS: Vec3 }
  | { type: "addCompanion"; kind: number; host: string; separationM: number }
  /** `massKg: null` uses the template default. */
  | { type: "addBody"; template: number; host: string; orbitM: number; massKg: number | null }
  | { type: "setState"; name: string; positionM: Vec3; velocityMS: Vec3 }
  /** worker-v1.5: the age in s of a builder main-sequence star (TASK-0038). */
  | { type: "setStarAge"; name: string; ageS: number }
  /**
   * worker-v1.6: the star `name` becomes star kind `kind` with the same mass, position and
   * velocity (TASK-0044). Kind 5 renames it "<name> (black hole)"; it is then a builder star.
   */
  | { type: "replaceStar"; name: string; kind: number };

export type ScenarioEdit = Edit | BuilderEdit;

/** worker-v1.4 science overlays. */
export type ScenarioOverlays = { hz: boolean; roche: boolean; lagrange: boolean };

export type ScenarioView = {
  selected?: string;
  trueScale?: boolean;
  guides?: boolean;
  overlays?: ScenarioOverlays;
};

/**
 * TASK-0108 (scenario-v2 "Runs with a collision"): the first merge the recipe's run is expected
 * to have once it plays, as the engine reported it. `timeS` is the end of the step in which the
 * bodies touched, in s since day 0. Metadata only: replay never sends it to the engine.
 */
export type ExpectedMerge = { absorbed: string; survivor: string; timeS: number };

export type Scenario = {
  schema: typeof SCENARIO_SCHEMA;
  version: typeof SCENARIO_VERSION;
  name: string;
  createdAt: string;
  appVersion: string;
  preset: Preset;
  edits: ScenarioEdit[];
  view?: ScenarioView;
  expectedMerge?: ExpectedMerge;
};

export type Result = { ok: true; value: Scenario } | { ok: false; message: string };

/**
 * Which name rule a read applies (scenario-v1 amendment, "Revision (stored rows)"). "current":
 * the displayed-name safety rule, for imported files and every write. "stored": the rule in force
 * before the amendment, for rows already in IndexedDB (and exporting such a row as a backup), so
 * an older save with, e.g., an RLM in a Hebrew name still loads, exports and can be renamed.
 */
export type NameRule = "current" | "stored";

export const SCENARIO_SCHEMA = "space-lab/scenario";
export const SCENARIO_VERSION = 2;
export const MAX_SCENARIO_BYTES = 64 * 1024;
export const MAX_EDITS = 64;
export const MAX_NAME_CHARS = 80;
/** Longest body name an edit or the view may refer to (v2). */
export const MAX_BODY_NAME_CHARS = 64;
/** The engine's body cap (simulation-core MAX_BODIES). */
export const MAX_BODIES = 16;
const MAX_APP_VERSION = 32;
/** The body the adapter creates for addPlanet (wasm-v1). One at a time. */
export const ADDED_BODY = "Nova";

const INNER = ["Sun", "Mercury", "Venus", "Earth", "Mars"] as const;
/** Starting bodies per preset (wasm-v1.md v1.2, v1.3). Order is irrelevant here; names are exact. */
export const PRESET_BODIES = [
  INNER,
  [...INNER, "Jupiter", "Saturn", "Uranus", "Neptune", "Moon", "Pluto"],
  [],
] as const;
export type Preset = 0 | 1 | 2;
/** Preset 2, "Empty space": zero bodies, built with builder edits. */
export const EMPTY_PRESET = 2;
const EPOCH_PRESET = 1;

/** wasm-v1.3 star kinds 0-5. Every builder star, companions included, is named "Star n". */
export const STAR_KIND_COUNT = 6;
/** wasm-v1.9: the star kind that replaceStar renames, as "<name> (black hole)". */
export const BLACK_HOLE_KIND = 5;
const BLACK_HOLE_SUFFIX = " (black hole)";
/** The engine's rename for replaceStar kind 5: the suffix is added once (lab.rs `replace_star`). */
export const blackHoleName = (name: string): string =>
  name.endsWith(BLACK_HOLE_SUFFIX) ? name : `${name}${BLACK_HOLE_SUFFIX}`;
export const STAR_BASE_NAME = "Star";
/**
 * wasm-v1.3 template ids 0-17 and the base of the names the engine gives their bodies
 * (crates/simulation-wasm/src/lab.rs `TEMPLATES`). The persistence test checks this copy.
 */
export const TEMPLATE_BASE_NAMES = [
  "Mercury",
  "Venus",
  "Earth",
  "Mars",
  "Jupiter",
  "Saturn",
  "Uranus",
  "Neptune",
  "Moon",
  "Pluto",
  "Super-Earth",
  "Mini-Neptune",
  "Hot Jupiter",
  "Ice giant",
  "Ocean world",
  "Rocky world",
  "Asteroid",
  "Comet",
] as const;

/**
 * The name the engine gives the next builder body: "<base> n" with the smallest n >= 1 not
 * currently taken (lab.rs `label`). Deterministic in the current names, so replay from the same
 * preset reproduces every name. Names of removed bodies are reused.
 */
export function builderName(base: string, taken: ReadonlySet<string>): string {
  for (let n = 1; ; n++) {
    const name = `${base} ${n}`;
    if (!taken.has(name)) return name;
  }
}

const TOO_LARGE = "The scenario file is larger than the 64 KiB limit.";
const HEADER_KEYS = ["schema", "version", "name", "createdAt", "appVersion", "preset", "edits"];
const TOP_KEYS = [...HEADER_KEYS, "view", "expectedMerge"];
const MERGE_KEYS = ["absorbed", "survivor", "timeS"];
const V1_EDITS = ["setMass", "addPlanet", "removeBody"];
// C0/C1 controls and unpaired UTF-16 surrogates have no business in a display name.
const BAD_TEXT = /[\p{Cc}\p{Cs}]/u;
// scenario-v1 "displayed-name safety" (SECURITY-0087 L1): bidirectional controls and line or
// paragraph separators can reorder or break the sentences a name is shown in.
const BIDI_OR_BREAK = /[\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069\p{Zl}\p{Zp}]/u;
const BIDI_OR_BREAK_ALL = new RegExp(BIDI_OR_BREAK.source, "gu");
// A name of only whitespace and format characters (U+200B, U+2060, tag characters) shows as
// blank. scenario-v1 Revision 2: the Hangul fillers U+115F, U+1160, U+3164 and U+FFA0 are
// letters (Lo) to Unicode but render blank, so they count as invisible too.
const BLANK_TEXT = /^[\s\p{Cf}\u115F\u1160\u3164\uFFA0]*$/u;
// Characters escaped when untrusted text is quoted into a message.
const UNSAFE_QUOTED = /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/gu;

/** Thrown for invalid input. Its message is a user-readable sentence. */
export class ScenarioError extends Error {
  override name = "ScenarioError";
}

function fail(message: string): never {
  throw new ScenarioError(message);
}

/**
 * Quote untrusted text for an error message: short, escaped, no control characters. Format
 * characters (bidi controls included) and separators are shown as \u{…} so they cannot reorder
 * or break the sentence around the quote.
 */
export function quote(text: string): string {
  const short = [...text].slice(0, 24).join("");
  return JSON.stringify(short.length < text.length ? `${short}…` : short).replace(
    UNSAFE_QUOTED,
    (c) => `\\u{${(c.codePointAt(0) ?? 0).toString(16).toUpperCase()}}`,
  );
}

/** Why a display name breaks the displayed-name safety rule, or null if it is safe. */
function unsafeName(value: string): string | null {
  if (BIDI_OR_BREAK.test(value)) {
    return "contains a text-direction control or line break, which could disguise it";
  }
  if (BLANK_TEXT.test(value)) return "has no visible characters";
  return null;
}

/**
 * Why a scenario name breaks the current displayed-name safety rule, as a sentence that says how
 * to fix it, or null. A stored row read under the older rule can still fail this (M2).
 */
export function nameRuleIssue(name: string): string | null {
  const unsafe = unsafeName(name);
  return unsafe ? `The scenario name ${unsafe}. ${NEW_NAME}` : null;
}

/**
 * The name without bidirectional controls and line or paragraph separators: a suggested new name
 * for an older save, and safe text for aria-label strings. Other characters are kept.
 */
export function withoutDirectionControls(name: string): string {
  return name.replace(BIDI_OR_BREAK_ALL, "");
}

const NEW_NAME = "Choose a new name to save it.";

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

function nonNegative(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    fail(`${label} must be a finite number of 0 or more.`);
  }
  return value;
}

function finite(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isFinite(value))
    fail(`${label} must be a finite number.`);
  return value;
}

/** A catalog id: an integer in [0, count). The adapter owns the catalog it indexes. */
function catalogId(value: unknown, count: number, label: string): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value >= count) {
    fail(`${label} must be a whole number from 0 to ${count - 1}.`);
  }
  return value;
}

/** A real JSON array: plain prototype, no holes, no extra keys. Entries read as own data. */
function list(value: unknown, where: string, max: number, tooMany: string): unknown[] {
  if (!Array.isArray(value)) fail(`${where} must be a list.`);
  if (value.length > max) fail(tooMany);
  if (Object.getPrototypeOf(value) !== Array.prototype) fail(`${where} must be a JSON list.`);
  // A JSON array has exactly one own key per entry plus `length`: no holes, no extras.
  if (Reflect.ownKeys(value).length !== value.length + 1) fail(`${where} list is malformed.`);
  const entries: unknown[] = [];
  for (let index = 0; index < value.length; index++) {
    const entry = ownData(value, index);
    if (!entry.found) fail(`${where} list is malformed.`);
    entries.push(entry.value);
  }
  return entries;
}

function vector(value: unknown, label: string): Vec3 {
  const message = `${label} must be a list of three finite numbers.`;
  if (!Array.isArray(value) || value.length !== 3) fail(message);
  const [x, y, z] = list(value, label, 3, message).map((v) => finite(v, label));
  return [x as number, y as number, z as number];
}

/** The bodies in the system at the current replay step, tracked as the engine names them. */
type Staged = {
  preset: Preset;
  bodies: Set<string>;
  /** Bodies added by builder edits; only these accept setState. */
  builder: Set<string>;
  /** Builder stars; only these can host a companion. */
  stars: Set<string>;
  /** The preset's catalog Sun (index 0), which cannot be removed; null under Empty space. */
  primary: string | null;
  /** The name rule of this read. */
  rule: NameRule;
};

function presentBody(value: unknown, staged: Staged, where: string): string {
  if (typeof value !== "string") fail(`${where} must name a body.`);
  if (value.length > 2 * MAX_BODY_NAME_CHARS || [...value].length > MAX_BODY_NAME_CHARS) {
    fail(`${where} names a body with more than ${MAX_BODY_NAME_CHARS} characters.`);
  }
  const unsafe = staged.rule === "current" ? unsafeName(value) : null;
  if (unsafe) fail(`${where} names a body that ${unsafe}.`);
  if (!staged.bodies.has(value)) {
    fail(`${where} names ${quote(value)}, which is not in the system then.`);
  }
  return value;
}

function makeRoom(staged: Staged, where: string): void {
  if (staged.bodies.size >= MAX_BODIES) fail(`${where} would exceed ${MAX_BODIES} bodies.`);
}

function addBuilder(staged: Staged, base: string, star: boolean): void {
  const name = builderName(base, staged.bodies);
  staged.bodies.add(name);
  staged.builder.add(name);
  if (star) staged.stars.add(name);
}

// Track names in replay order. Only the adapter can check physical ranges and encounters.
function readEdit(value: unknown, staged: Staged, step: number, source: number): ScenarioEdit {
  const where = `Edit ${step}`;
  if (!isPlainObject(value)) fail(`${where} must be a JSON object.`);
  const type = ownData(value, "type").value;
  if (source === 1 && typeof type === "string" && !V1_EDITS.includes(type)) {
    fail(
      `${where} has an unknown type for a version 1 scenario. Use setMass, addPlanet or removeBody.`,
    );
  }
  switch (type) {
    case "setMass": {
      const edit = record(value, ["type", "name", "massKg"], where);
      return {
        type,
        name: presentBody(edit.name, staged, where),
        massKg: positive(edit.massKg, `${where}: the mass in kg`),
      };
    }
    case "addPlanet": {
      const edit = record(value, ["type", "orbitM", "massKg"], where);
      const orbitM = positive(edit.orbitM, `${where}: the orbit radius in metres`);
      const massKg = positive(edit.massKg, `${where}: the mass in kg`);
      if (staged.preset === EMPTY_PRESET)
        fail(`${where} adds Nova, which Empty space does not allow.`);
      if (staged.bodies.has(ADDED_BODY)) {
        fail(`${where} adds a planet, but ${ADDED_BODY} already exists.`);
      }
      makeRoom(staged, where);
      staged.bodies.add(ADDED_BODY);
      return { type, orbitM, massKg };
    }
    case "removeBody": {
      const edit = record(value, ["type", "name"], where);
      const name = presentBody(edit.name, staged, where);
      // Empty space has no Sun and no minimum (lab.rs remove_body); other presets keep both.
      if (staged.preset !== EMPTY_PRESET) {
        if (name === staged.primary) fail(`${where} removes the Sun, which must stay.`);
        if (staged.bodies.size <= 2) fail(`${where} would leave fewer than two bodies.`);
      }
      staged.bodies.delete(name);
      staged.builder.delete(name);
      staged.stars.delete(name);
      return { type, name };
    }
    case "addStar": {
      const edit = record(value, ["type", "kind", "positionM", "velocityMS"], where);
      const kind = catalogId(edit.kind, STAR_KIND_COUNT, `${where}: the star kind`);
      const positionM = vector(edit.positionM, `${where}: the position in metres`);
      const velocityMS = vector(edit.velocityMS, `${where}: the velocity in m/s`);
      makeRoom(staged, where);
      addBuilder(staged, STAR_BASE_NAME, true);
      return { type, kind, positionM, velocityMS };
    }
    case "addCompanion": {
      const edit = record(value, ["type", "kind", "host", "separationM"], where);
      const kind = catalogId(edit.kind, STAR_KIND_COUNT, `${where}: the star kind`);
      const host = presentBody(edit.host, staged, where);
      if (!staged.stars.has(host)) fail(`${where} needs a star added by the builder as its host.`);
      const separationM = positive(edit.separationM, `${where}: the separation in metres`);
      makeRoom(staged, where);
      addBuilder(staged, STAR_BASE_NAME, true);
      return { type, kind, host, separationM };
    }
    case "addBody": {
      const edit = record(value, ["type", "template", "host", "orbitM", "massKg"], where);
      if (!("massKg" in edit)) fail(`${where}: the mass in kg must be a number or null.`);
      const count = TEMPLATE_BASE_NAMES.length;
      const template = catalogId(edit.template, count, `${where}: the template`);
      const host = presentBody(edit.host, staged, where);
      const orbitM = positive(edit.orbitM, `${where}: the orbit radius in metres`);
      const massKg =
        edit.massKg === null ? null : positive(edit.massKg, `${where}: the mass in kg`);
      makeRoom(staged, where);
      addBuilder(staged, TEMPLATE_BASE_NAMES[template] as string, false);
      return { type, template, host, orbitM, massKg };
    }
    case "setState": {
      const edit = record(value, ["type", "name", "positionM", "velocityMS"], where);
      const name = presentBody(edit.name, staged, where);
      if (staged.preset === EPOCH_PRESET) {
        fail(`${where} sets a state, which the observed Solar System preset does not allow.`);
      }
      if (!staged.builder.has(name))
        fail(`${where} sets the state of a body not added by the builder.`);
      const positionM = vector(edit.positionM, `${where}: the position in metres`);
      const velocityMS = vector(edit.velocityMS, `${where}: the velocity in m/s`);
      return { type, name, positionM, velocityMS };
    }
    case "setStarAge": {
      // worker-v1.5. Only builder stars can be aged; the adapter checks kind, t_MS and range.
      const edit = record(value, ["type", "name", "ageS"], where);
      const name = presentBody(edit.name, staged, where);
      if (!staged.stars.has(name)) fail(`${where} ages a body that is not a builder star.`);
      return { type, name, ageS: nonNegative(edit.ageS, `${where}: the age in seconds`) };
    }
    case "replaceStar": {
      // worker-v1.6. The catalog Sun or a builder star; the adapter checks the kind's mass limits.
      const edit = record(value, ["type", "name", "kind"], where);
      const name = presentBody(edit.name, staged, where);
      if (name !== staged.primary && !staged.stars.has(name)) {
        fail(`${where} replaces a body that is not a star.`);
      }
      const kind = catalogId(edit.kind, STAR_KIND_COUNT, `${where}: the star kind`);
      const renamed = kind === BLACK_HOLE_KIND ? blackHoleName(name) : name;
      if (renamed !== name && staged.bodies.has(renamed)) {
        fail(`${where} would give two bodies the name ${quote(renamed)}.`);
      }
      staged.bodies.delete(name);
      staged.builder.delete(name);
      staged.stars.delete(name);
      staged.bodies.add(renamed);
      staged.builder.add(renamed);
      staged.stars.add(renamed);
      if (staged.primary === name) staged.primary = renamed;
      return { type, name, kind };
    }
    default:
      fail(
        `${where} has an unknown type. Use setMass, addPlanet, removeBody, addStar, ` +
          "addCompanion, addBody, setState, setStarAge or replaceStar.",
      );
  }
}

function readEdits(value: unknown, staged: Staged, source: number): ScenarioEdit[] {
  const tooMany = `A scenario can hold at most ${MAX_EDITS} edits.`;
  const entries = list(value, "The edits", MAX_EDITS, tooMany);
  return entries.map((entry, index) => readEdit(entry, staged, index + 1, source));
}

function flag(value: unknown, key: string): boolean {
  if (typeof value !== "boolean") fail(`The ${key} setting must be true or false.`);
  return value;
}

function readView(value: unknown, staged: Staged, source: number): ScenarioView {
  const keys = ["selected", "trueScale", "guides", ...(source === 1 ? [] : ["overlays"])];
  const fields = record(value, keys, "The view settings");
  const view: ScenarioView = {};
  if ("selected" in fields) view.selected = presentBody(fields.selected, staged, "The selection");
  for (const key of ["trueScale", "guides"] as const) {
    if (key in fields) view[key] = flag(fields[key], key);
  }
  if ("overlays" in fields) {
    const overlays = record(fields.overlays, ["hz", "roche", "lagrange"], "The overlay settings");
    for (const key of ["hz", "roche", "lagrange"]) {
      if (!(key in overlays)) fail(`The overlay settings are missing ${key}.`);
    }
    view.overlays = {
      hz: flag(overlays.hz, "hz overlay"),
      roche: flag(overlays.roche, "roche overlay"),
      lagrange: flag(overlays.lagrange, "lagrange overlay"),
    };
  }
  return view;
}

/**
 * TASK-0108. No edit follows the merge (the UI refuses to save one that does), so both bodies are
 * in the system the recipe builds: merges happen only while the run advances, after every edit.
 */
function readExpectedMerge(value: unknown, staged: Staged): ExpectedMerge {
  const where = "The recorded collision";
  const fields = record(value, MERGE_KEYS, where);
  for (const key of MERGE_KEYS) {
    if (!(key in fields)) fail(`${where} is missing ${key}.`);
  }
  const absorbed = presentBody(fields.absorbed, staged, where);
  const survivor = presentBody(fields.survivor, staged, where);
  if (absorbed === survivor) fail(`${where} names a body merging into itself.`);
  const timeS = positive(fields.timeS, `${where}: the time in seconds`);
  return { absorbed, survivor, timeS };
}

function readName(value: unknown, rule: NameRule): string {
  const message = `Give the scenario a name of 1 to ${MAX_NAME_CHARS} characters.`;
  // Cheap bound first: a code point is at most two UTF-16 units.
  if (typeof value !== "string" || value.length > 2 * MAX_NAME_CHARS) fail(message);
  if (!value.trim() || [...value].length > MAX_NAME_CHARS) fail(message);
  if (BAD_TEXT.test(value)) fail("The scenario name contains control or invalid characters.");
  if (rule === "current") {
    const issue = nameRuleIssue(value);
    if (issue) fail(issue);
  }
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
 * A v1 recipe is a v2 recipe with `version: 1`, so the upgrade is the identity: validation then
 * applies the v1 subset (presets 0 and 1, v1 edits, no overlays) and always outputs version 2.
 */
export function migrate(value: object, version: number): object {
  if (version === 1 || version === SCENARIO_VERSION) return value;
  return fail("The scenario version is missing or invalid.");
}

/**
 * Validate an untrusted value. Throws ScenarioError. The result shares no references. `rule`
 * "stored" is only for rows already in IndexedDB; see NameRule.
 */
export function requireScenario(value: unknown, rule: NameRule = "current"): Scenario {
  if (!isPlainObject(value)) fail("This is not a Space Lab scenario.");
  if (ownData(value, "schema").value !== SCENARIO_SCHEMA) {
    fail("This is not a Space Lab scenario.");
  }
  const source = readVersion(value);
  const data = record(migrate(value, source), TOP_KEYS, "The scenario");
  for (const key of HEADER_KEYS) {
    if (!(key in data)) fail(`The scenario is missing its ${key} field.`);
  }
  const name = readName(data.name, rule);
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
  if (source === 1 && preset !== 0 && preset !== 1) {
    fail("The starting preset of a version 1 scenario must be 0 or 1.");
  }
  if (preset !== 0 && preset !== 1 && preset !== 2) fail("The starting preset must be 0, 1 or 2.");
  const staged: Staged = {
    preset,
    bodies: new Set<string>(PRESET_BODIES[preset]),
    builder: new Set<string>(),
    stars: new Set<string>(),
    primary: preset === EMPTY_PRESET ? null : "Sun",
    rule,
  };
  const scenario: Scenario = {
    schema: SCENARIO_SCHEMA,
    version: SCENARIO_VERSION,
    name,
    createdAt: data.createdAt,
    appVersion,
    preset,
    edits: readEdits(data.edits, staged, source),
  };
  if ("view" in data) scenario.view = readView(data.view, staged, source);
  if ("expectedMerge" in data) {
    if (source === 1) fail("A version 1 scenario cannot record a collision.");
    scenario.expectedMerge = readExpectedMerge(data.expectedMerge, staged);
  }
  return scenario;
}

/** One successful step of the UI's edit log: a recipe edit, a preset load, or a reset. */
export type HistoryEntry =
  ScenarioEdit | { type: "loadPreset"; preset: number } | { type: "reset" };

export type RecipeHeader = {
  name: string;
  createdAt: string;
  appVersion: string;
  /** The preset in effect before the first history entry. */
  preset: number;
  view?: ScenarioView;
  /** TASK-0108: the first merge the run had, when no edit followed it. */
  expectedMerge?: ExpectedMerge;
};

/**
 * Build a validated v2 recipe from the edit log. Pure: no clock, no storage. `loadPreset`
 * switches the preset and clears the edits; `reset` clears the edits and keeps the preset.
 * Pass only edits the worker accepted. Returns the same results as `parseScenario`, e.g. when
 * more than MAX_EDITS edits remain or a name does not resolve.
 */
export function recipeFromHistory(header: RecipeHeader, history: readonly HistoryEntry[]): Result {
  let preset = header.preset;
  let edits: ScenarioEdit[] = [];
  for (const entry of history) {
    if (entry.type === "loadPreset") {
      preset = entry.preset;
      edits = [];
    } else if (entry.type === "reset") {
      edits = [];
    } else {
      edits.push(entry);
    }
  }
  const recipe: Record<string, unknown> = {
    schema: SCENARIO_SCHEMA,
    version: SCENARIO_VERSION,
    name: header.name,
    createdAt: header.createdAt,
    appVersion: header.appVersion,
    preset,
    edits,
  };
  if (header.view !== undefined) recipe.view = header.view;
  if (header.expectedMerge !== undefined) recipe.expectedMerge = header.expectedMerge;
  return parseScenario(recipe);
}

/** Validate an untrusted value without throwing. */
export function parseScenario(value: unknown, rule: NameRule = "current"): Result {
  try {
    return { ok: true, value: requireScenario(value, rule) };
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

/**
 * Compact JSON for a validated recipe. Throws ScenarioError if the recipe is invalid. Pass
 * "stored" only to export a row read from IndexedDB as it is stored (a backup of older work).
 */
export function serializeScenario(scenario: Scenario, rule: NameRule = "current"): string {
  return JSON.stringify(requireScenario(scenario, rule));
}

export function exportScenario(scenario: Scenario, rule: NameRule = "current"): Blob {
  return new Blob([serializeScenario(scenario, rule)], { type: "application/json" });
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
