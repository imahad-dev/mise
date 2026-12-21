import { expect, test, type Page } from "@playwright/test";
import { ANGEETHI, GUEST, OWNER, approveOrder, clearDemoLimits, openTable, openTableMenu, placeOrder, resetVenue, skipWelcome, sql, venueTables } from "./helpers";

// Code answers these three; the mock model is never asked.
test.beforeEach(() => clearDemoLimits());

const KARAHI = `(SELECT t.menu_item_id FROM menu_translation t JOIN menu_item m ON m.id = t.menu_item_id
  JOIN restaurant r ON r.id = m.restaurant_id WHERE r.slug = '${ANGEETHI}' AND t.language = 'en'
  AND t.name = 'Chicken Karahi')`;

// Both tests change shared dev data; put it back even when one fails.
test.afterEach(() => {
  sql(`UPDATE menu_item SET available = true WHERE id = ${KARAHI}`);
  sql(`UPDATE restaurant SET wifi_name = 'Angeethi-Guest', wifi_password = 'garam-naan-26' WHERE slug = '${ANGEETHI}'`);
});
test.afterAll(() => resetVenue(ANGEETHI));

async function openWaiter(page: Page) {
  await page.getByRole("button", { name: "Ask Angeethi House" }).click();
  return async (text: string) => {
    await page.getByPlaceholder(/Ask about dishes/).fill(text);
    await page.getByRole("button", { name: /^Send$/ }).click();
  };
}

const diningTable = async () => Object.values(await venueTables(ANGEETHI)).find((t) => t.kind !== "counter")!;

test("Angeethi House: Wi-Fi at an open table, a sold-out dish, ready time", async ({ page }) => {
  const table = await diningTable();
  await openTable(ANGEETHI, table.label);
  await openTableMenu(page, table.qr_token, "en");

  const ask = await openWaiter(page);
  await ask("what's the wifi?");
  await expect(page.getByText("Wi-Fi: Angeethi-Guest · password: garam-naan-26")).toBeVisible();

  sql(`UPDATE menu_item SET available = false WHERE id = ${KARAHI}`);
  await ask("do you have chicken karahi?");
  await expect(page.getByText(/^Chicken Karahi is sold out today\. From the same section:/)).toBeVisible();

  // The visit's first order waits for staff; orderOne would approve it, so place it by hand.
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Add Naan", exact: true }).click();
  await page.getByRole("button", { name: /View order/ }).click();
  const orderId = await placeOrder(page);
  // Same guest session: scanning the QR again would start a new one, and the order is its owner's.
  await page.goto(`${GUEST}/en/menu`);
  await skipWelcome(page);
  const askAgain = await openWaiter(page);
  await askAgain("how long for my food?");
  await expect(page.getByText("Your first order is waiting for staff to approve it.")).toBeVisible();

  await approveOrder(orderId);
  await askAgain("how long for my food?");
  await expect(page.getByText(/^Your order went to the kitchen \d+ min ago/)).toBeVisible();
});

test("Angeethi House: the owner changes the Wi-Fi and the waiter gives the new one", async ({ page, browser }) => {
  const table = await diningTable();
  await openTable(ANGEETHI, table.label);

  const ownerCtx = await browser.newContext();
  const owner = await ownerCtx.newPage();
  await owner.goto(`${OWNER}/login`);
  await owner.getByRole("button", { name: "Enter as demo owner" }).click();
  await expect(owner).not.toHaveURL(/\/login$/);
  await owner.goto(`${OWNER}/tables`);
  await owner.getByRole("combobox", { name: "Venue" }).selectOption(ANGEETHI);

  const name = owner.getByLabel("Wi-Fi name");
  const password = owner.getByLabel("Wi-Fi password");
  await expect(name).toHaveValue("Angeethi-Guest");
  await name.fill("Chai-Corner");
  await password.fill("karak-chai-99");
  await owner.getByRole("button", { name: "Save settings" }).click();
  await expect(owner.getByRole("status").filter({ hasText: "Saved" })).toBeVisible();

  await owner.reload();
  await owner.getByRole("combobox", { name: "Venue" }).selectOption(ANGEETHI);
  await expect(owner.getByLabel("Wi-Fi name")).toHaveValue("Chai-Corner");
  await expect(owner.getByLabel("Wi-Fi password")).toHaveValue("karak-chai-99");
  await ownerCtx.close();

  await openTableMenu(page, table.qr_token, "en");
  const ask = await openWaiter(page);
  await ask("what's the wifi password?");
  await expect(page.getByText("Wi-Fi: Chai-Corner · password: karak-chai-99")).toBeVisible();
});
