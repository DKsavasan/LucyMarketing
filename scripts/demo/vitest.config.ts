import { fileURLToPath } from "node:url";

const at = (path: string) => fileURLToPath(new URL(path, import.meta.url));
/** Runs the demo preparation outside the app, with the same aliases the app's tests use. See ikea.sh. */
export default {
  root: at("../../apps/web"),
  resolve: { alias: [{ find: /^@\//, replacement: at("../../apps/web/src/") }, { find: /^@test\//, replacement: at("../../apps/web/test/") }, { find: "server-only", replacement: at("../../apps/web/test/empty.ts") }] },
  test: { dir: at("."), include: ["**/*.run.ts"], environment: "node", globals: true, testTimeout: 1_800_000, hookTimeout: 60_000, maxWorkers: 1 },
};
