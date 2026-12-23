import { expect, test, type Page } from "@playwright/test";
import { ANGEETHI, GUEST, OWNER, billOf, clearDemoLimits, demoApi, openTable, openTableMenu, orderOne, resetVenue, sql, staffPage, venueTables } from "./helpers";

const GOOGLE = "https://g.page/r/e2e-review/review";
const COMMENT = "e2e: naan came cold";
const VENUE = `(SELECT id FROM restaurant WHERE slug = '${ANGEETHI}')`;
let link = "NULL"; // the venue's own Google link as an SQL literal

test.beforeEach(() => {
  clearDemoLimits();
  // Not this test's link, which a killed run can leave behind.
  link = sql(`SELECT coalesce(quote_literal(nullif(google_review_url, '${GOOGLE}')), 'NULL') FROM restaurant WHERE slug = '${ANGEETHI}'`);
});
// Shared dev data: put it back even when the test fails.
test.afterEach(async () => {
  sql(`DELETE FROM review WHERE comment = '${COMMENT}' AND restaurant_id = ${VENUE}`);
  sql(`UPDATE restaurant SET google_review_url = ${link} WHERE slug = '${ANGEETHI}'`);
  await resetVenue(ANGEETHI);
});

async function settleCash(orderId: string) {
  const staff = await demoApi("staff", ANGEETHI);
  const bill = `/api/restaurants/${ANGEETHI}/bills/${billOf(orderId)}`;
  const { preview_standard } = await (await staff.get(bill)).json();
  const res = await staff.post(`${bill}/settle`, {
    data: { payment_method: "cash", expected_method: "cash", expected_total: preview_standard.total },
  });
  expect(res.ok()).toBeTruthy();
  await staff.dispose();
}

/** A page whose language is not the visit's redirects to the menu, so change the visit's. */
async function setLanguage(page: Page, language: "en" | "ur") {
  expect((await page.request.patch(`${GUEST}/api/guest/session`, { data: { language } })).ok()).toBeTruthy();
}

test("a paid guest reviews the visit; the owner reads it, staff cannot", async ({ page, browser }) => {
  sql(`UPDATE restaurant SET google_review_url = '${GOOGLE}' WHERE slug = '${ANGEETHI}'`);
  const table = Object.values(await venueTables(ANGEETHI)).find((t) => t.kind !== "counter")!;
  await openTable(ANGEETHI, table.label);
  await openTableMenu(page, table.qr_token, "en");
  const orderId = await orderOne(page, "Naan");
  await expect(page.getByText("How was your visit?")).toBeHidden();
  await settleCash(orderId);

  // The same order page in Urdu, right to left.
  await setLanguage(page, "ur");
  await page.goto(`${GUEST}/ur/orders/${orderId}`);
  const urdu = page.getByRole("group", { name: "آپ کا تجربہ کیسا رہا؟" });
  await expect(urdu).toBeVisible();
  expect(await urdu.evaluate((el) => getComputedStyle(el).direction)).toBe("rtl");

  await setLanguage(page, "en");
  await page.goto(`${GUEST}/en/orders/${orderId}`);
  const google = page.getByRole("link", { name: "Review us on Google" });
  await expect(google).toHaveAttribute("href", GOOGLE);
  await page.getByRole("radio", { name: "2 out of 5 stars" }).press("Space");
  await page.getByRole("button", { name: "Didn't like Naan" }).click();
  await page.getByLabel(/Anything to add/).fill(COMMENT);
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.getByText("Thank you for your feedback!")).toBeFocused();
  await expect(google).toBeVisible();
  await page.reload();
  await expect(page.getByText("Thank you for your feedback!")).toBeVisible();

  const ownerCtx = await browser.newContext();
  const owner = await ownerCtx.newPage();
  await owner.goto(`${OWNER}/login`);
  await owner.getByRole("button", { name: "Enter as demo owner" }).click();
  await expect(owner).not.toHaveURL(/\/login$/);
  await owner.goto(`${OWNER}/reviews`);
  await owner.getByRole("combobox", { name: "Venue" }).selectOption(ANGEETHI);
  const mine = owner.getByRole("listitem").filter({ hasText: COMMENT });
  await expect(mine).toContainText("2 of 5 stars");
  await expect(mine).toContainText("Didn't like: Naan");
  await ownerCtx.close();

  const staffCtx = await browser.newContext();
  const staff = await staffCtx.newPage();
  await staffPage(staff, ANGEETHI);
  await staff.goto(`${OWNER}/reviews`);
  await expect(staff.getByText("Only owners can see reviews.")).toBeVisible();
  await staffCtx.close();
});
