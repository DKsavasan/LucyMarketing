import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// The web app's own setup, for the one test here that uses its server code. Run from the repo root:
// bash -c 'source scripts/env.sh && npx vitest run --config deploy/test/vitest.config.ts'
const web = (path: string) => fileURLToPath(new URL(`../../apps/web/${path}`, import.meta.url));
export default defineConfig({
  root: fileURLToPath(new URL("../..", import.meta.url)),
  resolve: { alias: [{ find: /^@\//, replacement: web("src/") }, { find: "server-only", replacement: web("test/empty.ts") }, { find: "#support", replacement: web("test/support/db.ts") }] },
  test: { include: ["deploy/test/**/*.test.ts"], environment: "node", testTimeout: 60_000, hookTimeout: 60_000 },
});
