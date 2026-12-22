import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const fromRoot = (path: string): string => fileURLToPath(new URL(path, import.meta.url));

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
  worker: { format: "es" },
  server: { host: "127.0.0.1" },
  preview: { host: "127.0.0.1" },
});
