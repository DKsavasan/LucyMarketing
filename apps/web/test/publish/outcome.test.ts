import { describe, expect, it } from "vitest";
import { outcomeWords, type Outcome } from "@/server/publish/outcome.ts";

const came = (o: Partial<Outcome>): Outcome => ({ on: [], waiting: [], down: [], failed: [], ...o });

describe("what people hear after a launch", () => {
  it("says published only when an ad runs, and names the rest", () => {
    expect(outcomeWords("Bowls", [], came({ on: ["Meta", "Reddit"] })).notice).toEqual({ key: "published", title: "Bowls is published", body: "It is on Meta and Reddit." });
    expect(outcomeWords("Bowls", [], came({ on: ["Meta"], waiting: ["X"], down: ["Reddit"], failed: ["TikTok"] })).notice!.body).toBe("It is on Meta. X is still looking at the ads. Reddit turned down every ad. TikTok needs another try.");
  });
  it("says what it waits for while nothing runs yet", () => {
    expect(outcomeWords("Bowls", [], came({ waiting: ["Meta"] }))).toEqual({ good: true, label: "In review on Meta", notice: { key: "in-review", title: "Bowls is in review", body: "Meta is still looking at the ads. That can take a day, and you hear from us when it is done." } });
  });
  it("never calls a launch published that was turned down everywhere", () => {
    expect(outcomeWords("Bowls", [], came({ down: ["Meta"] }))).toEqual({ good: false, label: "Meta turned down every ad", notice: { key: "turned-down", title: "Bowls is not running yet", body: "Meta turned down every ad. Nothing is spending. Open it to send a fixed ad." } });
    // Each refusal has been told by itself already
    expect(outcomeWords("Bowls", [], came({ failed: ["Meta"] })).notice).toBeNull();
  });
  it("speaks about one more ad, not about the campaign", () => {
    expect(outcomeWords("Bowls", ["Blue bowl"], came({ on: ["Meta"] })).notice).toMatchObject({ title: '"Blue bowl" was added to Bowls', body: "It is on Meta." });
    expect(outcomeWords("Bowls", ["Blue bowl"], came({ down: ["Meta"] }))).toEqual({ good: false, label: 'Meta turned down "Blue bowl"', notice: null });
  });
});
