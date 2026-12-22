#!/usr/bin/env node
// One command for every gate: node scripts/check.mjs [--only=gate,gate]
// Runs each gate in order, prints PASS / FAIL / SKIPPED with a reason, and exits 1 if any failed.
// A gate whose prerequisite failed is SKIPPED (and named as such), never silently passed.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { delimiter, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const repo = resolve(scriptDir, "..");
const bin = (name) => join(repo, "node_modules", ".bin", name);

/** Walks up from this script to find a project-local Rust toolchain in `.tools/`. */
function findToolchain() {
  for (let dir = scriptDir; ; dir = dirname(dir)) {
    const tools = join(dir, ".tools");
    if (existsSync(join(tools, "cargo", "bin", "cargo"))) return tools;
    if (dirname(dir) === dir) return null;
  }
}

const tools = findToolchain();
const env = { ...process.env };
if (tools) {
  env.RUSTUP_HOME = join(tools, "rustup");
  env.CARGO_HOME = join(tools, "cargo");
  env.PATH = `${join(tools, "cargo", "bin")}${delimiter}${env.PATH ?? ""}`;
}
// node_modules may live in a parent directory (git worktrees share the main checkout's).
const nodeBin = (name) => {
  for (let dir = repo; ; dir = dirname(dir)) {
    const candidate = join(dir, "node_modules", ".bin", name);
    if (existsSync(candidate)) return candidate;
    if (dirname(dir) === dir) return bin(name);
  }
};

const run = (cmd, args) => {
  const r = spawnSync(cmd, args, { cwd: repo, env, encoding: "utf8", maxBuffer: 64 << 20 });
  const output = `${r.stdout ?? ""}${r.stderr ?? ""}`;
  if (r.error) return { ok: false, output: `${cmd}: ${r.error.message}` };
  return { ok: r.status === 0, output };
};

/** Last lines of output, without JS stack frames, so the actual error stays visible. */
const tail = (text, lines = 25) =>
  text
    .trimEnd()
    .split("\n")
    .filter((line) => !/^\s+at /.test(line))
    .slice(-lines)
    .join("\n");
const hasCargo = run("cargo", ["--version"]).ok;
const noCargo = "cargo not found (no .tools/cargo and none on PATH)";

/** Each gate returns { status: "PASS" | "FAIL" | "SKIPPED", detail }. */
const command = (cmd, args) => () => {
  const r = run(cmd, args);
  return { status: r.ok ? "PASS" : "FAIL", detail: r.ok ? "" : tail(r.output) };
};
const cargo = (args) => () =>
  hasCargo ? command("cargo", args)() : { status: "FAIL", detail: noCargo };
/** Node test scripts print "SKIPPED: reason" and exit 0 when a prerequisite is absent. */
const nodeTest =
  (file, args = []) =>
  () => {
    const r = run(process.execPath, [file, ...args]);
    const skip = /^SKIPPED: (.*)$/m.exec(r.output);
    if (r.ok && skip) return { status: "SKIPPED", detail: skip[1] };
    return { status: r.ok ? "PASS" : "FAIL", detail: r.ok ? "" : tail(r.output, 40) };
  };

// CI and milestone integration must exercise the browser: a missing Chrome or dist/ then FAILS
// instead of skipping. Enabled by --require-browser, CI=true, or SPACE_LAB_REQUIRE_BROWSER=1.
const requireBrowser =
  process.argv.includes("--require-browser") ||
  process.env.CI === "true" ||
  process.env.SPACE_LAB_REQUIRE_BROWSER === "1";

const gates = [
  { id: "fmt", name: "cargo fmt --check", fn: cargo(["fmt", "--all", "--check"]) },
  {
    id: "clippy",
    name: "cargo clippy (deny warnings)",
    fn: cargo(["clippy", "--workspace", "--all-targets", "--", "-D", "warnings"]),
  },
  { id: "cargo-test", name: "cargo test", fn: cargo(["test", "--workspace"]) },
  { id: "tsc", name: "tsc typecheck", fn: command(nodeBin("tsc"), ["-p", "tsconfig.json"]) },
  { id: "biome", name: "biome check", fn: command(nodeBin("biome"), ["check", "."]) },
  {
    id: "worker-unit",
    name: "worker runtime (mock ABI)",
    fn: nodeTest("tests/e2e/worker-unit.mjs"),
  },
  {
    id: "audio-unit",
    name: "sonification mapping",
    fn: nodeTest("tests/e2e/audio-unit.mjs"),
  },
  {
    id: "persistence-unit",
    name: "scenario parsing and store",
    fn: nodeTest("tests/e2e/persistence-unit.mjs"),
  },
  {
    id: "conic-unit",
    name: "placement conics",
    fn: nodeTest("tests/e2e/conic-unit.mjs"),
  },
  {
    id: "education-unit",
    name: "education content integrity",
    fn: nodeTest("tests/e2e/education-unit.mjs"),
  },
  { id: "stars-unit", name: "nearby-star catalogue", fn: nodeTest("tests/e2e/stars-unit.mjs") },
  {
    id: "stars-v2-data",
    name: "Gaia DR3 25 pc catalogue files",
    fn: nodeTest("tests/e2e/stars-v2-data.mjs"),
  },
  {
    id: "graphs-unit",
    name: "graph ring buffer and ticks",
    fn: nodeTest("tests/e2e/graphs-unit.mjs"),
  },
  {
    id: "build-wasm",
    name: "build lab.wasm",
    fn: () =>
      existsSync(join(repo, "scripts", "build-wasm.mjs"))
        ? command(process.execPath, ["scripts/build-wasm.mjs"])()
        : { status: "FAIL", detail: "scripts/build-wasm.mjs not found (written by TASK-0005)" },
  },
  {
    id: "abi-wasm",
    name: "abi.ts against lab.wasm",
    after: ["build-wasm"],
    fn: nodeTest("tests/e2e/abi-wasm.mjs"),
  },
  {
    id: "relativity-unit",
    name: "relativity mirrors and deflection table against lab.wasm",
    after: ["build-wasm"],
    fn: nodeTest("tests/e2e/relativity-unit.mjs"),
  },
  {
    id: "relativity-units",
    name: "relativity lensing geometry helpers (units.ts) against lab.wasm",
    after: ["build-wasm"],
    fn: nodeTest("tests/e2e/relativity-units.mjs"),
  },
  {
    id: "wormhole-unit",
    name: "wormhole (hypothetical) exports and table against lab.wasm",
    after: ["build-wasm"],
    fn: nodeTest("tests/e2e/wormhole-unit.mjs"),
  },
  {
    id: "stellar-unit",
    name: "stellar worker against lab.wasm",
    after: ["build-wasm"],
    fn: nodeTest("tests/e2e/stellar-unit.mjs"),
  },
  {
    id: "state-fixes",
    name: "STATE-M1c regressions against lab.wasm",
    after: ["build-wasm"],
    fn: nodeTest("tests/e2e/state-fixes.mjs"),
  },
  {
    id: "galaxy-unit",
    name: "galaxy worker against lab.wasm",
    after: ["build-wasm"],
    fn: nodeTest("tests/e2e/galaxy-unit.mjs"),
  },
  {
    id: "vite-build",
    name: "vite build",
    after: ["tsc"],
    fn: command(nodeBin("vite"), ["build"]),
  },
  {
    id: "e2e",
    name: "e2e smoke (Chrome)",
    after: ["build-wasm", "vite-build"],
    fn: nodeTest("tests/e2e/smoke.mjs", requireBrowser ? ["--require-browser"] : []),
  },
];

const only = process.argv
  .find((a) => a.startsWith("--only="))
  ?.slice("--only=".length)
  .split(",")
  .filter(Boolean);
if (only) {
  const unknown = only.filter((id) => !gates.some((g) => g.id === id));
  if (unknown.length > 0) {
    console.error(
      `Unknown gate(s): ${unknown.join(", ")}. Known: ${gates.map((g) => g.id).join(", ")}`,
    );
    process.exit(2);
  }
}

console.log(`Space Lab checks in ${repo}`);
console.log(tools ? `Rust toolchain: ${tools}` : "Rust toolchain: cargo on PATH");
console.log(
  `Browser run: ${requireBrowser ? "required" : "optional (SKIP if Chrome or dist/ is missing)"}`,
);
const results = new Map();
for (const gate of gates) {
  if (only && !only.includes(gate.id)) continue;
  const blocked = (gate.after ?? []).filter((id) => results.has(id) && results.get(id) !== "PASS");
  const started = Date.now();
  const { status, detail } =
    blocked.length > 0
      ? { status: "SKIPPED", detail: `prerequisite did not pass: ${blocked.join(", ")}` }
      : gate.fn();
  results.set(gate.id, status);
  const secs = ((Date.now() - started) / 1000).toFixed(1);
  const reason = status === "SKIPPED" ? ` (${detail})` : "";
  console.log(`${status.padEnd(7)} ${gate.name} [${secs}s]${reason}`);
  if (status === "FAIL" && detail) console.log(detail.replace(/^/gm, "    | "));
}

const counts = { PASS: 0, FAIL: 0, SKIPPED: 0 };
for (const s of results.values()) counts[s] += 1;
console.log(`\n${counts.PASS} passed, ${counts.FAIL} failed, ${counts.SKIPPED} skipped`);
process.exit(counts.FAIL > 0 ? 1 : 0);
