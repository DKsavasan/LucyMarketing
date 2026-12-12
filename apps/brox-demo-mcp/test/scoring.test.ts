import { describe, expect, it } from "vitest";
import type { BroxQuestionKey, BroxTwinAnswer } from "@marketone/core";
import { agreementOf, confidenceOf, itemResults, type ItemGrouping } from "../src/scoring.ts";

const say = (twin: number, itemId: string, scores: Partial<Record<BroxQuestionKey, number>>): BroxTwinAnswer[] => Object.entries(scores).map(([question, score]) => ({ twinRef: `tw_${twin}`, itemId, question: question as BroxQuestionKey, score, answer: `${question} ${score}` }));
const all = (n: number) => ({ stop: n, relevance: n, trust: n, intent: n });
const grouped = (itemId: string, understoodCorrectly: number): [string, ItemGrouping] => [itemId, { itemId, understoodCorrectly, topReasons: ["r"], objections: ["o"], feelings: ["calm"], phrases: [] }];

describe("item results", () => {
  it("weighs intent most", () => {
    const answers = [...say(1, "a", { stop: 1, relevance: 1, trust: 1, intent: 5 }), ...say(1, "b", { stop: 5, relevance: 1, trust: 1, intent: 1 })];
    const [first, second] = itemResults(["a", "b"], answers);
    expect([first!.itemId, first!.score, second!.score]).toEqual(["a", 2.4, 1.8]);
  });
  it("puts an ad most people misread last, whatever it scored", () => {
    const answers = [...say(1, "a", all(5)), ...say(1, "b", all(2))];
    expect(itemResults(["a", "b"], answers, new Map([grouped("a", 0.4), grouped("b", 0.9)])).map((i) => i.itemId)).toEqual(["b", "a"]);
  });
  it("settles close scores with best and worst votes", () => {
    const answers = [1, 2, 3].flatMap((t) => [...say(t, "a", { ...all(3), head_to_head: 1 }), ...say(t, "b", { ...all(3), head_to_head: 5 })]);
    const result = itemResults(["a", "b"], answers);
    expect(result.map((i) => [i.itemId, i.bestVotes, i.worstVotes, i.rank])).toEqual([["b", 3, 0, 1], ["a", 0, 3, 2]]);
  });
  it("uses people's own words while there is no summary", () => {
    const answers: BroxTwinAnswer[] = [{ twinRef: "1", itemId: "a", question: "stop", score: 5, answer: "Nice door" }, { twinRef: "1", itemId: "a", question: "barrier", score: null, answer: "No money" }, { twinRef: "1", itemId: "a", question: "feeling", score: null, answer: "calm, Calm, bored" }];
    expect(itemResults(["a"], answers)[0]).toMatchObject({ topReasons: ["Nice door"], objections: ["No money"], feelings: ["calm", "bored"], questions: { offer: null } });
  });
});

describe("confidence", () => {
  const people = (scores: number[]) => scores.flatMap((s, i) => say(i, "a", all(s)));
  const base = { asked: 40, answered: 40, sector: { label: "Fitness", prior: 0.85, typical: 0.85, known: true }, final: true };
  it("falls with disagreement, a small panel and a weak sector", () => {
    expect(agreementOf(people([3, 3, 3]))).toBe(1);
    expect(agreementOf(people([1, 5, 1, 5]))).toBe(0);
    const of = (over: object) => confidenceOf({ ...base, items: [], answers: people([2, 3, 3, 4]), ...over }).overall;
    expect(of({ answered: 10 })).toBeLessThan(of({}));
    expect(of({ answers: people([1, 5, 1, 5]) })).toBeLessThan(of({}));
    expect(of({ sector: { label: "Restaurants", prior: 0.5, typical: 0.85, known: true } })).toBeLessThan(of({}));
  });
  it("says so in plain words", () => {
    const { caveats, sectorPrior } = confidenceOf({ ...base, answered: 12, items: itemResults(["a"], people([1, 5])), answers: people([1, 5]), sector: { label: "Restaurants", prior: 0.5, typical: 0.85, known: true } });
    expect(sectorPrior).toBe(0.5);
    expect(caveats.join(" ")).toMatch(/invented people.*less reliable for restaurants.*28 of 40 people did not answer.*Only 12 people.*disagreed a lot/);
    expect(caveats.join(" ")).not.toMatch(/—|–/);
  });
});
