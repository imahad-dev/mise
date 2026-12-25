import { expect, test, type Page } from "@playwright/test";
import {
  ANGEETHI,
  OWNER,
  billOf,
  clearDemoLimits,
  demoApi,
  openTable,
  openTableMenu,
  placeOrder,
  resetVenue,
  staffPage,
  venueTables,
} from "./helpers";

async function ownerSignsIn(page: Page) {
  await page.goto(`${OWNER}/login`);
  await page.getByRole("button", { name: "Enter as demo owner" }).click();
  await expect(page).toHaveURL(`${OWNER}/`);
}

async function paidToday(page: Page) {
  const res = await page.request.get(`${OWNER}/api/restaurants/${ANGEETHI}/today`);
  expect(res.ok()).toBeTruthy();
  return Number((await res.json()).paid_total);
}

test.describe.serial("Today", () => {
  test.beforeEach(() => clearDemoLimits());
  test.beforeAll(() => resetVenue(ANGEETHI));

  test("an owner settles from Today and the bill becomes a brick", async ({ page, browser }) => {
    await openTable(ANGEETHI, "T1");
    const guest = await (await browser.newContext()).newPage();
    await openTableMenu(guest, (await venueTables(ANGEETHI)).T1.qr_token);
    await guest.getByRole("button", { name: "Add Naan", exact: true }).click();
    await guest.getByRole("button", { name: /View order/ }).click();
    const order = await placeOrder(guest); // not orderOne: that approves the order through the API

    await ownerSignsIn(page);
    await page.getByRole("combobox", { name: "Venue" }).selectOption(ANGEETHI);
    const t1 = page
      .getByRole("region", { name: "Tables" })
      .getByRole("listitem")
      .filter({ has: page.getByText("T1", { exact: true }) });
    await t1.getByRole("button", { name: "Approve, T1" }).click();
    await expect(t1.getByText("In the kitchen")).toBeVisible();

    await guest.getByRole("button", { name: "Pay bill" }).click();
    await guest.getByRole("dialog", { name: "Pay bill" }).getByRole("button", { name: /^Cash/ }).click();

    const before = await paidToday(page);
    const brick = page.locator(`[data-bill="${billOf(order)}"]`); // the order joins a bill when approved
    await expect(brick).toHaveCount(0);
    await t1.getByRole("button", { name: "Settle bill, T1" }).click();
    const sheet = page.getByRole("dialog", { name: /^Table T1 · Bill no\. \d{4}$/ });
    await sheet.getByRole("button", { name: "Confirm received" }).click();
    await expect(sheet).toBeHidden();
    await expect(page).toHaveURL(`${OWNER}/`); // stays on Today

    await expect(t1.getByText("Needs clearing")).toBeVisible();
    await expect(brick).toBeVisible();
    // One Naan is Rs 60 in data/seed/angeethi_house.json.
    expect(await paidToday(page)).toBe(before + 60);
    const total = (before + 60).toLocaleString("en-US");
    await expect(page.getByRole("img", { name: new RegExp(`^Rs\\s${total} paid on \\d+ bills?\\.`) })).toBeVisible();
    await t1.getByRole("button", { name: "Mark cleared, T1" }).click();
    await expect(t1.getByRole("button", { name: "Open table, T1" })).toBeVisible();
  });

  test("staff see the room and never the sales", async ({ page }) => {
    await staffPage(page, ANGEETHI);
    const asked: string[] = [];
    page.on("request", (r) => asked.push(new URL(r.url()).pathname));
    await page.goto(`${OWNER}/`);
    await expect(page.getByRole("region", { name: "Tables" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Bills" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Sales" })).toHaveCount(0);
    await expect(page.getByText(/still on the tables|usual|sales|reviews/i)).toHaveCount(0);
    expect(asked).toContain(`/api/restaurants/${ANGEETHI}/floor`);
    expect(asked.filter((path) => /\/(today|reviews)$/.test(path))).toEqual([]);
    const staff = await demoApi("staff", ANGEETHI);
    expect((await staff.get(`/api/restaurants/${ANGEETHI}/today`)).status()).toBe(403);
    await staff.dispose();
  });

  test("every page is reachable from the phone tabs", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await ownerSignsIn(page);
    const tabs = page.getByRole("navigation", { name: "Main" });
    const arrivedAt = async (path: string, heading: string) => {
      await expect(page).toHaveURL(`${OWNER}${path}`);
      await expect(page.getByRole("heading", { level: 1, name: heading, exact: true })).toBeVisible();
      // Visible only: a closed bill sheet keeps its own "Loading…" in the DOM.
      await expect(page.getByText(/^Loading/).locator("visible=true")).toHaveCount(0, { timeout: 30_000 });
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow, `${path} scrolls sideways`).toBeLessThanOrEqual(0);
    };
    await tabs.getByRole("link", { name: "Floor" }).click();
    await arrivedAt("/floor", "Floor");
    await tabs.getByRole("link", { name: "Bills" }).click();
    await arrivedAt("/bills", "Bills");
    for (const [link, path, heading] of [
      ["Sales", "/sales", "Sales"],
      ["Reviews", "/reviews", "Reviews"],
      ["What-if", "/ai", "What-if"],
      ["Menu", "/menu", "Menu"],
      ["Tables & QR", "/tables", "Tables and QR codes"],
    ]) {
      await tabs.getByRole("button", { name: "More" }).click();
      await page.getByRole("dialog", { name: "More" }).getByRole("link", { name: link }).click();
      await arrivedAt(path, heading);
    }
    await tabs.getByRole("link", { name: "Kitchen" }).click();
    await arrivedAt("/kitchen", "Kitchen");
  });
});
