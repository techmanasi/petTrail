// S1: the whole demo in two browsers, with invented data and no photo, so it
// needs neither the embedding service nor a model key (run with LLM_FAKE=1).
import { expect, test, type Browser, type Page } from "@playwright/test";

const EMPTY_STYLE = { version: 8, sources: {}, layers: [] };

/** A phone-sized browser whose maps load an empty local style, so no tile server is used. */
async function phone(browser: Browser) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await context.route("https://tiles.openfreemap.org/**", route =>
    route.request().url().endsWith("/styles/liberty") ? route.fulfill({ json: EMPTY_STYLE }) : route.abort());
  return context.newPage();
}

async function enterPoint(page: Page, lat: string, lon: string) {
  // Without a drawn map the fields are already open and there is no toggle button.
  const toggle = page.getByRole("button", { name: "Enter coordinates" });
  const latitude = page.getByLabel("Latitude");
  await expect(toggle.or(latitude).first()).toBeVisible();
  if (!(await latitude.isVisible())) await toggle.click();
  await latitude.fill(lat);
  await page.getByLabel("Longitude").fill(lon);
}

test("lost report, sighting, messages, confirmation, then log, share and flyer", async ({ browser }) => {
  const run = Date.now().toString(36);
  const petName = `Biscuit ${run}`;
  const owner = await phone(browser);
  const finder = await phone(browser);

  const petId = await test.step("the owner reports a lost pet", async () => {
    await owner.goto("/lost");
    await expect(owner.getByRole("button", { name: "Create account" }).first()).toBeVisible();
    await owner.getByLabel("Username").fill(`e2e-owner-${run}`);
    await owner.getByLabel("Password").fill("e2e-pass-123");
    await owner.getByLabel("Pet name").fill(petName);
    await owner.getByLabel("Description").fill("Small ginger cat with white paws.");
    await owner.getByLabel("General area").fill("Paper Park");

    // A tap on the untouched map lands in the configured city, not on the other side of the world.
    const map = owner.getByRole("region", { name: /Location map/ });
    // CI runners may have no WebGL, so no map is drawn there; typed coordinates below still run.
    const drawn = await map.locator("canvas").waitFor({ timeout: 15_000 }).then(() => true, () => false);
    if (drawn) {
      await map.click();
      await expect(owner.getByText(/Pin placed at 2[45]\.\d+ degrees north, 55\.\d+ degrees east/)).toBeVisible();
    } else {
      test.info().annotations.push({ type: "skipped", description: "map tap: no map canvas in this browser" });
    }
    await enterPoint(owner, "25.1970", "55.2740");

    await owner.getByLabel("Ownership question").fill("Which toy is the favourite?");
    await owner.getByLabel("Private answer").fill("blue mouse");
    await owner.getByRole("checkbox", { name: /publish this lost pet report/ }).check();
    await owner.getByRole("checkbox", { name: /automated photo and text extraction/ }).check();
    await owner.getByRole("button", { name: "Save lost report" }).click();
    const hq = owner.getByRole("link", { name: "Open Owner HQ" });
    await expect(hq).toBeVisible();
    return (await hq.getAttribute("href"))!.split("/").pop()!;
  });

  await test.step("a finder reports a sighting without an account and writes to the owner", async () => {
    await finder.goto(`/sighting?petId=${petId}`);
    await expect(finder.getByText(`Reporting a possible sighting for ${petName}`)).toBeVisible();
    await finder.getByLabel("What did you see?").fill("Ginger cat with white paws by the benches.");
    await finder.getByLabel("General area or landmark").fill("Paper Park benches");
    await enterPoint(finder, "25.1990", "55.2760");
    await finder.getByRole("checkbox", { name: /submit this sighting report/ }).check();
    await finder.getByRole("checkbox", { name: /automated photo and text extraction/ }).check();
    await finder.getByRole("button", { name: "Send sighting" }).click();
    await expect(finder.getByText("Sent. Thank you.")).toBeVisible();
    await expect(finder.getByText("Messages left: 3")).toBeVisible();
    await finder.getByLabel("Message the owner").fill("The cat is still by the benches.");
    await finder.getByRole("button", { name: "Send message" }).click();
    await expect(finder.getByText("Messages left: 2")).toBeVisible();
  });

  await test.step("the owner replies and the finder reads it", async () => {
    await owner.goto(`/pet/${petId}`);
    await expect(owner.getByText("The cat is still by the benches.")).toBeVisible();
    await owner.getByLabel("Reply about sighting #1").fill("Thank you, coming now.");
    await owner.getByRole("button", { name: "Send reply" }).click();
    // The box clears only after the reply is saved; its own text would match too early.
    await expect(owner.getByLabel("Reply about sighting #1")).toHaveValue("");
    await expect(owner.getByText("Thank you, coming now.")).toBeVisible();
    await finder.getByRole("button", { name: "Check for replies" }).click();
    await expect(finder.getByText("Thank you, coming now.")).toBeVisible();
  });

  await test.step("the owner taps the map pin and confirms the sighting", async () => {
    const map = owner.getByRole("region", { name: /Map of the search area/ });
    const pin = map.getByRole("link", { name: /Sighting 1, waiting for owner/ });
    const check = owner.getByRole("link", { name: /check sighting #?1$/i }).first();
    await expect(check).toBeVisible();
    // With no WebGL the search area is a list and there is no pin to tap.
    if (await pin.waitFor({ timeout: 15_000 }).then(() => true, () => false)) {
      const [box, pinBox] = [(await map.boundingBox())!, (await pin.boundingBox())!];
      expect(pinBox.x).toBeGreaterThanOrEqual(box.x);
      expect(pinBox.y).toBeGreaterThanOrEqual(box.y);
      expect(pinBox.x + pinBox.width).toBeLessThanOrEqual(box.x + box.width);
      expect(pinBox.y + pinBox.height).toBeLessThanOrEqual(box.y + box.height);
      await pin.click();
    } else {
      await check.click();
    }
    await owner.getByLabel("Your answer").fill("Blue mouse");
    await owner.getByRole("button", { name: `Yes, that's ${petName}` }).click();
    await expect(owner.getByText("Confirmed. The search area now centres on this sighting")).toBeVisible();
  });

  await test.step("agent log, share page and printable flyer", async () => {
    // The agent runs after the response, so reload until its steps are written.
    await expect(async () => {
      await owner.goto(`/log/${petId}`);
      await expect(owner.getByRole("heading", { name: "Search plan" })).toBeVisible({ timeout: 5_000 });
    }).toPass({ timeout: 60_000 });

    await finder.goto(`/share/${petId}`);
    await expect(finder.getByText("This page shows only the general area.")).toBeVisible();
    await expect(finder.getByRole("link", { name: "Report a sighting" })).toBeVisible();

    await owner.goto(`/flyer/${petId}`);
    await expect(owner.getByRole("button", { name: "Print A4 flyer" })).toBeEnabled();
    await expect(owner.locator('img[src^="data:image"]')).toHaveCount(4);
  });
});
