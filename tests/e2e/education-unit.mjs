// Education catalog integrity in Node, no browser. Run: node tests/e2e/education-unit.mjs
import "./ts-hooks.mjs";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const edu = await import("../../apps/web/src/education/index.ts");
const { entries, fieldHelp, getEntry, getBodyEntry, getTemplateEntry, getStarKindEntry } = edu;

const CLASSES = new Set([
  "observed",
  "established-theory",
  "approximation",
  "generated",
  "hypothetical",
  "artistic",
]);
const nonEmpty = (s) => typeof s === "string" && s.trim().length > 0;
const SRC = fileURLToPath(new URL("../../apps/web/src", import.meta.url));

function sourceFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const p = join(dir, d.name);
    if (d.isDirectory()) return sourceFiles(p);
    return /\.tsx?$/.test(d.name) ? [p] : [];
  });
}

test("ids are unique, lowercase and resolvable", () => {
  const seen = new Set();
  for (const e of entries) {
    assert.match(e.id, /^[a-z0-9]+(-[a-z0-9]+)*$/, e.id);
    assert.ok(!seen.has(e.id), `duplicate id ${e.id}`);
    seen.add(e.id);
    assert.equal(getEntry(e.id), e);
  }
  assert.equal(getEntry("no-such-topic"), undefined);
});

test("every entry is complete, classified and sourced", () => {
  for (const e of entries) {
    assert.ok(CLASSES.has(e.classification), `${e.id}: classification ${e.classification}`);
    for (const k of ["title", "beginner", "advanced"]) assert.ok(nonEmpty(e[k]), `${e.id}.${k}`);
    assert.ok(e.established.length > 0 && e.established.every(nonEmpty), `${e.id}.established`);
    assert.ok(e.limitations.length > 0 && e.limitations.every(nonEmpty), `${e.id}.limitations`);
    for (const eq of e.equations ?? []) {
      assert.ok(nonEmpty(eq.tex) && nonEmpty(eq.plain) && nonEmpty(eq.meaning), `${e.id} equation`);
    }
    assert.ok(e.sources.length > 0, `${e.id} has no sources`);
    const urls = new Set();
    for (const s of e.sources) {
      assert.ok(nonEmpty(s.title) && nonEmpty(s.publisher), `${e.id} source metadata`);
      const u = new URL(s.url);
      assert.equal(u.protocol, "https:", `${e.id} ${s.url}`);
      assert.ok(!urls.has(s.url), `${e.id} repeats ${s.url}`);
      urls.add(s.url);
      if (s.accessed !== undefined) assert.match(s.accessed, /^\d{4}-\d{2}-\d{2}$/);
    }
  }
});

test("TASK-0026 topics exist", () => {
  for (const id of [
    "main-sequence",
    "present-day-sun",
    "red-dwarfs",
    "f-stars",
    "b-stars",
    "stellar-colour",
    "spectral-classes",
    "black-holes",
    "binary-stars",
    "equilibrium-temperature",
    "habitable-zone",
    "super-earths",
    "mini-neptunes",
    "hot-jupiters",
    "ice-giants",
    "ocean-worlds",
    "asteroids",
    "comets",
    "collisions-merging",
    "close-encounters",
    "horizons-epoch",
    "system-masses",
    "osculating-orbits",
  ]) {
    assert.ok(getEntry(id), `missing ${id}`);
  }
});

test("body lookups match the preset names", () => {
  for (const name of ["Sun", "Mercury", "Venus", "Earth", "Mars", "Nova"]) {
    assert.equal(getBodyEntry(name)?.title, name);
  }
  assert.equal(getBodyEntry("Star 1"), undefined);
});

test("builder template and star-kind lookups resolve", () => {
  for (let t = 0; t < 18; t++) {
    const e = getTemplateEntry(t);
    if (e !== undefined) assert.ok(getEntry(e.id));
  }
  for (const [t, id] of [
    [10, "super-earths"],
    [11, "mini-neptunes"],
    [12, "hot-jupiters"],
    [13, "ice-giants"],
    [14, "ocean-worlds"],
    [16, "asteroids"],
    [17, "comets"],
  ]) {
    assert.equal(getTemplateEntry(t)?.id, id);
  }
  for (let k = 0; k < 6; k++) assert.ok(getStarKindEntry(k), `star kind ${k}`);
  assert.equal(getStarKindEntry(5)?.id, "black-holes");
  assert.equal(getTemplateEntry(99), undefined);
  assert.equal(getStarKindEntry(-1), undefined);
  for (const id of edu.builderTopicIds) assert.ok(getEntry(id), id);
});

test("fieldHelp has the required keys, each one sentence of text", () => {
  for (const k of [
    "mass",
    "radius",
    "distanceFromSun",
    "speed",
    "period",
    "energyDrift",
    "position",
    "velocity",
    "momentumDrift",
    "angularDrift",
    "eccentricity",
    "semiMajorAxis",
    "equilibriumTemperature",
    "habitableZone",
    "luminosity",
    "effectiveTemperature",
  ]) {
    assert.ok(nonEmpty(fieldHelp[k]), `fieldHelp.${k}`);
  }
  for (const [k, v] of Object.entries(fieldHelp)) {
    assert.ok(/[.!?]$/.test(v), `fieldHelp.${k} ends a sentence`);
  }
});

test("every key and topic id the UI references exists", async () => {
  const files = sourceFiles(SRC).filter((f) => !f.includes(`${join("src", "education")}`));
  const used = new Set();
  let topics = 0;
  for (const f of files) {
    const text = readFileSync(f, "utf8");
    for (const m of text.matchAll(/<FieldHelp\s+field="([A-Za-z]+)"/g)) used.add(m[1]);
    const ids = new Set();
    for (const m of text.matchAll(/getEntry\(\s*"([a-z0-9-]+)"\s*\)/g)) ids.add(m[1]);
    // Experiments.tsx's entry ids
    for (const m of text.matchAll(/entryId: "([a-z0-9-]+)"/g)) ids.add(m[1]);
    // Learn.tsx's TOPICS list
    const list = text.match(/const TOPICS = \[([\s\S]*?)\]/);
    if (list) for (const m of list[1].matchAll(/"([a-z0-9-]+)"/g)) ids.add(m[1]);
    if (ids.size === 0) continue;
    // Each page bundles only its own entries (TASK-0099): an id must resolve, to the catalog's
    // entry, in the education module the file imports, not just in the whole catalog.
    const from = /import \{[^}]*\bgetEntry\b[^}]*\} from "\.\.\/education(\/[A-Za-z]+)?"/.exec(
      text,
    );
    assert.ok(from, `${f} references topic ids but imports no getEntry`);
    const scoped = await import(join(SRC, "education", `${from[1] ?? "/index"}.ts`));
    for (const id of ids) {
      assert.ok(getEntry(id), `UI uses missing topic ${id}`);
      assert.equal(scoped.getEntry(id), getEntry(id), `${f}: ${id} not in education${from[1]}`);
      topics++;
    }
  }
  assert.ok(used.size > 0, "no FieldHelp usages found; the scan pattern is stale");
  for (const k of used) assert.ok(Object.hasOwn(fieldHelp, k), `UI uses missing fieldHelp.${k}`);
  assert.ok(topics > 0, "no topic ids found; the scan pattern is stale");
});

// TASK-0106 (TASK-0101 open issue): the inspector shows this help next to "Distance from <host>",
// and the host is not always the Sun (a builder star, or the black hole that replaced it).
test("distanceFromSun help names the reference body generically", () => {
  const help = fieldHelp.distanceFromSun;
  assert.doesNotMatch(help, /Sun/, help);
  assert.match(help, /quarter/, help);
});
