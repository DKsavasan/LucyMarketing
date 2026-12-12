import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { admin, alsoRemove, hasLocalDb, removePeople } from "../test/support/db.ts";

test.skip(!hasLocalDb, "needs the local database values");
test.afterAll(removePeople);

test("signing up, out and in again @phone", async ({ page }) => {
  const email = `test-e2e-${randomUUID().slice(0, 8)}@example.com`;
  const password = `pw-${randomUUID()}`;

  await page.goto("/campaigns");
  await expect(page).toHaveURL(/\/signin\?next=%2Fcampaigns$/);

  await page.goto("/signup");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("short");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByText("Choose a longer password, at least 8 characters.")).toBeVisible();
  await expect(page.getByLabel("Email")).toHaveValue(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/onboarding$/);

  const user = (await admin.from("profiles").select("id").eq("email", email).single()).data!;
  alsoRemove(user.id);
  await page.goto("/signin");
  await expect(page).not.toHaveURL(/signin/);

  await page.request.post("/auth/signout");
  await page.goto("/ads");
  await expect(page).toHaveURL(/\/signin\?next=%2Fads$/);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("not the password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByText("That email and password do not match.")).toBeVisible();
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).not.toHaveURL(/signin/);
});
