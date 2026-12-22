import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const fromRoot = (path: string): string => fileURLToPath(new URL(path, import.meta.url));

const appVersion: string = JSON.parse(readFileSync(fromRoot("./package.json"), "utf8")).version;

// The app lives in apps/web; the build lands in dist/ at the repository root.
// lab.wasm is copied to apps/web/public by `npm run build:wasm` and served as /lab.wasm.
export default defineConfig({
  root: fromRoot("./apps/web"),
  publicDir: fromRoot("./apps/web/public"),
  base: "/",
  build: {
    outDir: fromRoot("./dist"),
    emptyOutDir: true,
    target: "es2022",
    // Third-party licence notices (SECURITY-0087 L3): React, ReactDOM, scheduler and three are
    // MIT, and their notices must travel with any copy of dist/. Vite collects the licence text
    // of every bundled package into this file.
    license: { fileName: "third-party-licenses.md" },
    // three in its own chunk (TASK-0051, docs/PERFORMANCE.md): parsed in parallel with the app
    // chunk and cacheable across app releases. Measured: median first-snapshot time 4 to 12 ms
    // lower on localhost (20 loads each); transfer +0.5 KB.
    rolldownOptions: {
      output: {
        codeSplitting: { groups: [{ name: "three", test: /node_modules[\\/]three[\\/]/ }] },
      },
    },
  },
  define: { __APP_VERSION__: JSON.stringify(appVersion) },
  worker: { format: "es" },
  // Own ports, not Vite's 5173/4173 (SECURITY-0087 L4): the saved scenarios live in IndexedDB,
  // whose origin includes the port, so another local Vite project must not share it. strictPort
  // fails loudly instead of moving to a port that may be another project's origin. Tests that
  // start a server themselves pass port 0 (any free port).
  server: { host: "127.0.0.1", port: 47120, strictPort: true },
  preview: { host: "127.0.0.1", port: 47121, strictPort: true },
});
