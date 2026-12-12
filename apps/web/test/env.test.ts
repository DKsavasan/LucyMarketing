import { describe, expect, it } from "vitest";
import { parsePublicEnv, parseServerEnv } from "@/env.ts";

const key = "k".repeat(40);
const good = { NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:55321", NEXT_PUBLIC_SUPABASE_ANON_KEY: key, SUPABASE_SERVICE_ROLE_KEY: key };

describe("environment", () => {
  it("fills defaults and treats blank values as not set", () => {
    const env = parseServerEnv({ ...good, ADS_MODE: "", FAL_KEY: " ", ADMIN_EMAILS: "A@x.com, b@x.com" });
    expect(env).toMatchObject({ ADS_MODE: "demo", FAL_KEY: undefined, ADMIN_EMAILS: ["a@x.com", "b@x.com"], INTEGRATION_DOUBLES: false, NEXT_PUBLIC_APP_URL: "http://localhost:3200" });
  });
  it("refuses the other app's Supabase project, in the browser and on the server", () => {
    const bad = { ...good, NEXT_PUBLIC_SUPABASE_URL: "https://rgnennjfrgrdohzobnts.supabase.co" };
    expect(() => parseServerEnv(bad)).toThrow(/belongs to another app/);
    expect(() => parsePublicEnv(bad)).toThrow(/belongs to another app/);
    expect(() => parseServerEnv({ ...good, SUPABASE_DB_URL: "postgres://postgres.rgnennjfrgrdohzobnts:x@host/postgres" })).toThrow(/belongs to another app/);
  });
  it("refuses an ads mode other than demo or live", () => {
    expect(() => parseServerEnv({ ...good, ADS_MODE: "sandbox" })).toThrow(/ADS_MODE/);
    expect(parseServerEnv({ ...good, ADS_MODE: "live" }).ADS_MODE).toBe("live");
  });
  it("names what is missing without printing any value", () => {
    const run = () => parseServerEnv({ ...good, SUPABASE_SERVICE_ROLE_KEY: "short-secret" });
    expect(run).toThrow(/SUPABASE_SERVICE_ROLE_KEY/);
    expect(run).not.toThrow(/short-secret/);
  });
  it("reads test doubles and refuses them in production", () => {
    expect(parseServerEnv({ ...good, INTEGRATION_DOUBLES: "1" }).INTEGRATION_DOUBLES).toBe(true);
    expect(parseServerEnv({ ...good, INTEGRATION_DOUBLES: "fal, pano" }).INTEGRATION_DOUBLES).toEqual(["fal", "pano"]);
    expect(() => parseServerEnv({ ...good, INTEGRATION_DOUBLES: "everything" })).toThrow(/may only list/);
    expect(() => parseServerEnv({ ...good, INTEGRATION_DOUBLES: "1", VERCEL_ENV: "production" })).toThrow(/development only/);
  });
});
