import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const at = (path: string) => fileURLToPath(new URL(path, import.meta.url));
export default defineConfig({
  resolve: { alias: [{ find: /^@\//, replacement: at("./src/") }, { find: "server-only", replacement: at("./test/empty.ts") }] },
  test: { include: ["test/**/*.test.ts", "src/**/*.test.ts"], environment: "node", maxWorkers: 2, testTimeout: 30_000, hookTimeout: 60_000 },
});
