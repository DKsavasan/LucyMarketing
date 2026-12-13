import { globSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { NextConfig } from "next";

const app = fileURLToPath(new URL("../", import.meta.url));
const require = createRequire(resolve(app, "package.json"));
let config: NextConfig;

beforeAll(async () => {
  process.env.NEXT_PUBLIC_SUPABASE_URL ||= "http://127.0.0.1:55321";
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||= "a-made-up-key-for-this-test";
  config = (await import("../next.config.ts")).default;
});
const included = () => Object.values(config.outputFileTracingIncludes ?? {}).flat().flatMap((pattern) => {
  const files = globSync(pattern, { cwd: app }).map((file) => resolve(app, file));
  expect(files, `${pattern} matches no file`).not.toHaveLength(0);
  return files;
});

describe("next.config.ts", () => {
  it("leaves out of the bundle only packages this app can load by itself", () => {
    const { dependencies } = JSON.parse(readFileSync(resolve(app, "package.json"), "utf8")) as { dependencies: Record<string, string> };
    expect(config.serverExternalPackages).toEqual(expect.arrayContaining(["sharp", "@resvg/resvg-js", "satori", "ffmpeg-static", "fontkit"]));
    for (const name of config.serverExternalPackages ?? []) {
      expect(Object.keys(dependencies)).toContain(name);
      expect(() => require.resolve(name), name).not.toThrow();
    }
  });

  it("tells browsers to keep to https wherever the site runs on https, and forbids framing everywhere", async () => {
    const sentFor = async (url: string) => {
      vi.resetModules();
      vi.stubEnv("NEXT_PUBLIC_APP_URL", url);
      const { default: fresh } = (await import("../next.config.ts")) as { default: NextConfig };
      vi.unstubAllEnvs();
      return Object.fromEntries((await fresh.headers!())[0]!.headers.map((h) => [h.key, h.value]));
    };
    expect(await sentFor("https://app.example.com")).toMatchObject({ "Strict-Transport-Security": expect.stringContaining("max-age=63072000"), "X-Frame-Options": "DENY", "X-Content-Type-Options": "nosniff" });
    expect(await sentFor("http://localhost:3200")).not.toHaveProperty("Strict-Transport-Security");
  });

  it("carries the files the renderer reads while running", () => {
    const files = included();
    expect(files.filter((file) => file.endsWith(".ttf"))).toHaveLength(5);
    expect(files).toContain(require("ffmpeg-static"));
  });
});
