import { expect, test } from "@playwright/test";

test("serves the PetTrail entry point", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "PetTrail" })).toBeVisible();
});
