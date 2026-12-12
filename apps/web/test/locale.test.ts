import { describe, expect, it } from "vitest";
import { countryOfZone, decodeLocale, encodeLocale, localeDefaults } from "@/lib/locale.ts";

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
  it("reads its own cookie and ignores a broken one", () => {
    expect(decodeLocale(encodeLocale({ timeZone: "Asia/Tokyo", language: "ja" }))).toEqual({ timeZone: "Asia/Tokyo", language: "ja" });
    expect(decodeLocale("{broken")).toEqual({});
  });
});
