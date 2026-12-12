import { describe, expect, it } from "vitest";
import { bannedMatcher, brandTheme, changeSpeed, checkpoints, contrastRatio, cosineSimilarity, createRandom, dateInZone, daysBetweenInZone, dueCheckpoints, findBannedPhrases, graphemeLength, hexToOklch, nearestColourName, numbersIn, oklchToHex, realTimeOf, simNow, specificity, speedFor, startOfDay, trigramSimilarity, truncate, unsupportedNumbers } from "../../src/index.ts";

describe("banned phrases", () => {
  const rows = [{ phrase: "game changer" }, { phrase: "unlock" }, { phrase: "not just .{1,30}, it's", kind: "pattern" }, { phrase: "today's fast-paced world" }, { phrase: "(", kind: "pattern" }, { phrase: "eşsiz" }, { phrase: "guaranteed", scope: "policy", reason: "Risky claim" }];
  it("matches whole words, any case, spacing, hyphen or quote style", () => {
    const find = (t: string) => findBannedPhrases(t, rows).map((m) => m.phrase);
    expect(find("A real GAME-CHANGER.")).toEqual(["game changer"]);
    expect(find("game\n changer")).toEqual(["game changer"]);
    expect(find("Unlocked doors and endgame changers")).toEqual([]);
    expect(find("In today’s fast paced world")).toEqual(["today's fast-paced world"]);
    expect(find("It’s not just a boot, it’s a home")).toHaveLength(1);
    expect(find("Eşsiz lezzet")).toEqual(["eşsiz"]);
    expect(find("")).toEqual([]);
  });
  it("reports where, filters by scope and survives a broken pattern", () => {
    const m = bannedMatcher(rows);
    expect(m.invalid.map((i) => i.phrase)).toEqual(["("]);
    expect(m.find("Results guaranteed, unlock now")).toMatchObject([{ index: 8, scope: "policy", reason: "Risky claim" }, { index: 20 }]);
    expect(m.find("Results guaranteed, unlock now", ["policy"])).toHaveLength(1);
  });
});

describe("similarity", () => {
  it("handles zero vectors and mismatched lengths", () => {
    expect(cosineSimilarity([1, 2, 3], [2, 4, 6])).toBeCloseTo(1, 10);
    expect(cosineSimilarity([1, 0], [0, 1])).toBe(0);
    expect(cosineSimilarity([0, 0], [1, 1])).toBe(0);
    expect(() => cosineSimilarity([1], [1, 2])).toThrow();
  });
  it("scores trigrams like pg_trgm", () => {
    expect(trigramSimilarity("word", "two words")).toBeCloseTo(0.363636, 4);
    expect(trigramSimilarity("Warm boots", "warm boots!")).toBe(1);
    expect(trigramSimilarity("", "x")).toBe(0);
  });
});

describe("length and cutting", () => {
  it("always fits, and never cuts an emoji or leaves a comma hanging", () => {
    expect(truncate("Warm boots, made in Izmir", 13)).toBe("Warm boots…");
    expect(truncate("short", 10)).toBe("short");
    expect(truncate("👨‍👩‍👧‍👦👨‍👩‍👧‍👦👨‍👩‍👧‍👦", 2)).toBe("👨‍👩‍👧‍👦…");
    const random = createRandom(3), parts = ["boots", "👨‍👩‍👧‍👦", "é", " ", ",", "a very long sentence", "çay", "🇹🇷", "-"];
    for (let i = 0; i < 300; i++) {
      const text = Array.from({ length: 1 + Math.floor(random() * 12) }, () => parts[Math.floor(random() * parts.length)]).join(""), max = Math.floor(random() * 30);
      const cut = truncate(text, max);
      expect(graphemeLength(cut)).toBeLessThanOrEqual(max);
      expect(cut).not.toMatch(/�/);
    }
  });
});

describe("specificity", () => {
  const facts = ["Wool-lined boots for $49, made in Izmir by Deri Atölyesi", "Rated 4.8 by 1,250 buyers", "Free returns for 60 days"];
  it("rewards facts and punishes fluff and made-up numbers", () => {
    const strong = specificity("Wool-lined boots, $49. 1250 buyers rate them 4.8.", facts), fluff = specificity("Elevate your everyday with the perfect choice", facts), invented = specificity("Boots 90% of people love, 7 awards", facts);
    expect(strong.score).toBeGreaterThan(6);
    expect(strong.unsupportedNumbers).toEqual([]);
    expect(fluff.score).toBeLessThan(2);
    expect(invented.unsupportedNumbers).toEqual(["90", "7"]);
    expect(specificity("Made in Izmir", facts).properNouns).toEqual(["Izmir"]);
    expect(specificity("", facts).score).toBe(0);
    expect(specificity("🥾🥾", []).score).toBe(0);
  });
  it("reads numbers the same in any style", () => {
    expect(numbersIn("1,250 or 1250 or 1.250,50 or 4.8 or 4,8")).toEqual(["1250", "1250", "1250.5", "4.8", "4.8"]);
    expect(unsupportedNumbers("60 days, 61 nights", ["60 days"])).toEqual(["61"]);
  });
});

describe("demo clock", () => {
  const clock = { realAnchor: "2026-12-12T10:00:00Z", simAnchor: "2026-12-20T00:00:00Z", speed: speedFor(14, 120) };
  it("plays 14 days in two minutes", () => {
    expect(simNow(clock, new Date("2026-12-12T10:02:00Z")).toISOString()).toBe("2027-01-03T00:00:00.000Z");
    expect(realTimeOf(clock, new Date("2027-01-03T00:00:00Z"))?.toISOString()).toBe("2026-12-12T10:02:00.000Z");
    expect(realTimeOf({ ...clock, speed: 0 }, new Date())).toBeNull();
  });
  it("does not jump when the speed changes", () => {
    const at = new Date("2026-12-12T10:01:00Z");
    expect(simNow(changeSpeed(clock, at, 1), at).getTime()).toBe(simNow(clock, at).getTime());
  });
});

describe("days in a time zone", () => {
  it("counts calendar days across daylight saving", () => {
    expect(daysBetweenInZone(new Date("2026-03-28T23:30:00Z"), new Date("2026-03-30T22:30:00Z"), "Europe/Berlin")).toBe(2);
    expect(dateInZone(new Date("2026-12-12T22:00:00Z"), "Europe/Istanbul")).toBe("2026-12-13");
  });
  it("finds midnight in any zone, clock changes included", () => {
    for (const zone of ["UTC", "America/New_York", "Asia/Kolkata", "Pacific/Auckland", "Europe/Berlin", "America/Santiago", "Africa/Cairo"]) for (let d = 1; d <= 28; d++) for (const month of ["03", "04", "09", "10"]) {
      const day = `2026-${month}-${String(d).padStart(2, "0")}`, start = startOfDay(day, zone);
      expect(dateInZone(start, zone)).toBe(day);
      expect(dateInZone(new Date(start.getTime() - 1000), zone) < day).toBe(true);
    }
  });
  it("makes checkpoints due when their last day is over", () => {
    const launchedAt = new Date("2026-12-12T15:00:00Z"), timeZone = "America/New_York";
    expect(checkpoints(launchedAt, timeZone).map((c) => [c.day, c.since, c.until])).toEqual([[1, "2026-12-12", "2026-12-12"], [3, "2026-12-12", "2026-12-14"], [7, "2026-12-12", "2026-12-18"], [14, "2026-12-12", "2026-12-25"]]);
    expect(dueCheckpoints({ launchedAt, timeZone, now: new Date("2026-12-13T04:59:00Z") })).toEqual([]);
    expect(dueCheckpoints({ launchedAt, timeZone, now: new Date("2026-12-19T05:00:00Z"), done: [1] }).map((c) => c.day)).toEqual([3, 7]);
  });
});

describe("colour", () => {
  it("survives a round trip", () => {
    for (const hex of ["#000000", "#ffffff", "#00606b", "#ff5a1f", "#39ff14", "#123456", "#fafafa"]) expect(oklchToHex(hexToOklch(hex)!)).toBe(hex);
    expect(hexToOklch("teal")).toBeNull();
    expect(hexToOklch("#abc")).toEqual(hexToOklch("#aabbcc"));
    expect(contrastRatio("#000", "#fff")).toBeCloseTo(21, 5);
  });
  it("is readable for every brand colour, on the accent and on the page", () => {
    const random = createRandom(11), any = Array.from({ length: 400 }, () => "#" + Math.floor(random() * 0xffffff).toString(16).padStart(6, "0"));
    for (const hex of ["#000000", "#ffffff", "#ffff00", "#39ff14", "#ff00ff", "#00ffff", "#808080", "#fffffe", null, "nonsense", ...any]) {
      const t = brandTheme(hex);
      expect(contrastRatio(t.accentLight, t.onAccentLight), `${hex} light`).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(t.accentDark, t.onAccentDark), `${hex} dark`).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(t.accentLight, "#f6f6f6"), `${hex} light text`).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(t.accentDark, "#1a1a1a"), `${hex} dark text`).toBeGreaterThanOrEqual(4.5);
      expect(t.hue).toBeGreaterThanOrEqual(0);
      expect(t.hue).toBeLessThanOrEqual(360);
    }
  });
  it("leaves a colour alone that already works, and keeps the hue of one that does not", () => {
    expect(brandTheme("#00606b").accentLight).toBe("#00606b");
    const yellow = brandTheme("#ffe600"), hue = hexToOklch(yellow.accentLight)!.h;
    expect(Math.abs(hue - yellow.hue)).toBeLessThan(6);
  });
  it("names colours", () => {
    expect(nearestColourName("#00606b")).toBe("dark teal");
    expect(nearestColourName("#fe0000")).toBe("red");
    expect(nearestColourName("#010101")).toBe("black");
    expect(nearestColourName("x")).toBeNull();
  });
});
