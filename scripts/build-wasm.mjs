#!/usr/bin/env node
// Build crates/simulation-wasm for wasm32 and copy it to apps/web/public/lab.wasm.
// Node >= 22, no dependencies. Uses the repo-local .tools toolchain when one is
// found in the repo root or an ancestor directory (task worktrees live inside
// the main checkout's .tools/), otherwise cargo on PATH. Fails loudly.
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, statSync } from "node:fs";
import { delimiter, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function findTools(start) {
  for (let dir = start; ; dir = dirname(dir)) {
    const tools = join(dir, ".tools");
    const cargoBin = join(tools, "cargo", "bin");
    if (existsSync(join(tools, "rustup")) && existsSync(cargoBin)) return { tools, cargoBin };
    if (dirname(dir) === dir) return null;
  }
}

function fail(message) {
  console.error(`build-wasm: ${message}`);
  process.exit(1);
}

const env = { ...process.env };
const found = findTools(root);
if (found) {
  env.RUSTUP_HOME = join(found.tools, "rustup");
  env.CARGO_HOME = join(found.tools, "cargo");
  env.PATH = `${found.cargoBin}${delimiter}${env.PATH ?? ""}`;
  console.log(`build-wasm: using toolchain in ${found.tools}`);
} else {
  console.log("build-wasm: no .tools toolchain found, using cargo on PATH");
}

const args = ["build", "-p", "simulation-wasm", "--release", "--target", "wasm32-unknown-unknown"];
console.log(`build-wasm: cargo ${args.join(" ")}`);
const result = spawnSync("cargo", args, { cwd: root, env, stdio: "inherit" });
if (result.error) fail(`could not run cargo: ${result.error.message}`);
if (result.status !== 0) fail(`cargo exited with status ${result.status ?? result.signal}`);

const targetDir = env.CARGO_TARGET_DIR ? resolve(root, env.CARGO_TARGET_DIR) : join(root, "target");
const source = join(targetDir, "wasm32-unknown-unknown", "release", "simulation_wasm.wasm");
if (!existsSync(source)) fail(`expected build output missing: ${source}`);
const outDir = join(root, "apps", "web", "public");
mkdirSync(outDir, { recursive: true });
const dest = join(outDir, "lab.wasm");
copyFileSync(source, dest);
console.log(`build-wasm: wrote ${dest} (${statSync(dest).size} bytes)`);
