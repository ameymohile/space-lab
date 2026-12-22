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
  server: { host: "127.0.0.1" },
  preview: { host: "127.0.0.1" },
});
