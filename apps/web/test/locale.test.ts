import { describe, expect, it } from "vitest";
import { countryOfZone, dateLocale, decodeLocale, encodeLocale, localeDefaults } from "@/lib/locale.ts";

describe("first workspace defaults", () => {
  it("finds the country from the time zone", () => {
    expect(countryOfZone("Europe/London")).toBe("GB");
    expect(countryOfZone("Europe/Istanbul")).toBe("TR");
    expect(countryOfZone("America/New_York")).toBe("US");
    expect(countryOfZone("Not/AZone")).toBeNull();
  });
  it("prefers the host's country, then the time zone, then the language", () => {
    const browser = { timeZone: "Europe/Istanbul", language: "en-US" };
    expect(localeDefaults({ browser })).toEqual({ timeZone: "Europe/Istanbul", country: "TR", currency: "TRY", language: "en-US" });
    expect(localeDefaults({ browser, countryHeader: "DE" })).toMatchObject({ country: "DE", currency: "EUR" });
    expect(localeDefaults({ browser: {}, acceptLanguage: "en-GB,en;q=0.9" })).toEqual({ timeZone: "UTC", country: "GB", currency: "GBP", language: "en-GB" });
    expect(localeDefaults({ browser: { timeZone: "nonsense" } })).toMatchObject({ timeZone: "UTC", currency: "USD" });
  });
  it("writes dates in the order of the workspace's country, then its language, then its time zone", () => {
    const order = (i: Partial<Parameters<typeof dateLocale>[0]>) => dateLocale({ timeZone: "UTC", ...i });
    for (const country of ["GB", "DE", "TR", "IN", "AU", "BR"]) expect(order({ country }), country).toBe("en-GB");
    for (const country of ["US", "CA", "JP", "PH"]) expect(order({ country }), country).toBe("en-US");
    expect(order({ country: "GB", language: "en-US", timeZone: "America/New_York" })).toBe("en-GB");
    expect(order({ language: "en-GB", timeZone: "America/New_York" })).toBe("en-GB");
    expect(order({ timeZone: "Europe/Istanbul" })).toBe("en-GB");
    expect(order({ country: 7, language: null })).toBe("en-US");
  });
  it("reads its own cookie and ignores a broken one", () => {
    expect(decodeLocale(encodeLocale({ timeZone: "Asia/Tokyo", language: "ja" }))).toEqual({ timeZone: "Asia/Tokyo", language: "ja" });
    expect(decodeLocale("{broken")).toEqual({});
  });
});
