import { defineConfig } from "vitest/config";

// Some tests plan hundreds of campaigns. That is seconds of work, and several times that on a busy computer. How fast the simulator is has its own test.
export default defineConfig({ test: { testTimeout: 60_000, hookTimeout: 60_000 } });
