import { expect, test } from "@playwright/test";
import { ANGEETHI, clearDemoLimits, openTable, openTableMenu, venueTables } from "./helpers";

// Typed questions through the mock model: code decides the dish, its spice and the group plan.
test.beforeEach(() => clearDemoLimits());

test("Angeethi House: follow-up spice question, language switch keeps the chat, group plan", async ({ page }) => {
  const table = Object.values(await venueTables(ANGEETHI)).find((t) => t.kind !== "counter")!;
  await openTable(ANGEETHI, table.label);
  await openTableMenu(page, table.qr_token, "en");

  await page.getByRole("button", { name: "Ask Angeethi House" }).click();
  const ask = async (text: string) => {
    await page.getByPlaceholder(/Ask about dishes|کھانوں اور اجزاء/).fill(text);
    await page.getByRole("button", { name: /^(Send|بھیجیں)$/ }).click();
  };

  await ask("what's your best dish");
  await expect(page.getByText(/Chicken Tikka/).first()).toBeVisible();
  await ask("is it spicy?");
  await expect(page.getByText("Chicken Tikka is medium spicy.")).toBeVisible();

  await page.getByRole("button", { name: "اردو", exact: true }).click();
  await page.waitForURL(/\/ur\//);
  await expect(page.getByText("Chicken Tikka is medium spicy.")).toBeVisible(); // the chat was kept
  await ask("ہم 4 افراد ہیں");
  await expect(page.getByText(/^4 افراد کے لیے:/)).toBeVisible();
});
