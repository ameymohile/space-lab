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
  },
  define: { __APP_VERSION__: JSON.stringify(appVersion) },
  worker: { format: "es" },
  server: { host: "127.0.0.1" },
  preview: { host: "127.0.0.1" },
});
