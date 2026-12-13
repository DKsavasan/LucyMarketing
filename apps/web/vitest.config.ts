import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const at = (path: string) => fileURLToPath(new URL(path, import.meta.url));
export default defineConfig({
  resolve: { alias: [{ find: /^@\//, replacement: at("./src/") }, { find: "server-only", replacement: at("./test/empty.ts") }] },
  test: { include: ["test/**/*.test.ts", "src/**/*.test.ts"], environment: "node",
    // Tests load the same keys as the app. Without this, one that forgets its stand-ins would spend real money
    env: { INTEGRATION_DOUBLES: process.env.INTEGRATION_DOUBLES ?? "1" },
    maxWorkers: 2, testTimeout: 30_000, hookTimeout: 60_000 },
});
