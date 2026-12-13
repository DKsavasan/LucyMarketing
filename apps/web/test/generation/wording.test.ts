import { expect, it } from "vitest";
import { many } from "@/server/brand/text.ts";

it("counts one thing as one thing", () => {
  expect([many(1, "fact"), many(2, "fact"), many(0, "photo"), many(1, "person", "people"), many(3, "person", "people")]).toEqual(["1 fact", "2 facts", "0 photos", "1 person", "3 people"]);
});
