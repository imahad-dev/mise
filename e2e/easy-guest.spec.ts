import { expect, test } from "@playwright/test";
import { ANGEETHI, OWNER, approveOrder, openTable, openTableMenu, placeOrder, resetVenue, staffPage, venueTables } from "./helpers";

// The easy path: one question, the full cost before ordering, a way back to the order, and the
// kitchen seeing that two phones sit at one table.

const PHONE = { viewport: { width: 375, height: 812 } };

test.beforeEach(() => resetVenue(ANGEETHI));
test.afterAll(() => resetVenue(ANGEETHI));

test("No allergies: no tick, both totals before ordering, and the way back to pay", async ({ browser }) => {
  await openTable(ANGEETHI, "T1");
  const qr = (await venueTables(ANGEETHI)).T1.qr_token;
  const phone = await browser.newContext(PHONE);
  const guest = await phone.newPage();
  await openTableMenu(guest, qr);
  await expect(guest.getByText("No allergies", { exact: true })).toBeVisible();
  await expect(guest.getByRole("link", { name: /Your order/ })).toHaveCount(0); // nothing ordered yet

  await guest.getByRole("button", { name: "Add Naan", exact: true }).click();
  await guest.getByRole("button", { name: /View order · 1/ }).click();
  const cart = guest.getByRole("dialog", { name: "Your Order" });
  await expect(cart.getByText(/^Total with cash \(\d+% tax\)$/)).toBeVisible();
  await expect(cart.getByText(/^Total by card or app \(\d+% tax\)$/)).toBeVisible();
  await expect(cart.getByRole("checkbox")).toHaveCount(0);
  await expect(cart.getByRole("button", { name: "Confirm Order" })).toBeEnabled();
  const first = await placeOrder(guest);

  await guest.getByRole("link", { name: "Order more" }).click();
  await expect(guest.getByRole("link", { name: "Your order", exact: true })).toBeVisible(); // on no bill yet
  await approveOrder(first);
  await guest.reload();
  await guest.getByRole("link", { name: "Your order · Pay" }).click();
  await expect(guest).toHaveURL(new RegExp(`/orders/${first}$`));
  await expect(guest.getByRole("button", { name: "Pay bill" })).toBeVisible();

  // A second phone at the table is a second ticket: each says so.
  const other = await (await browser.newContext(PHONE)).newPage();
  await openTableMenu(other, qr);
  await other.getByRole("button", { name: "Add Raita", exact: true }).click();
  await other.getByRole("button", { name: /View order/ }).click();
  await placeOrder(other);
  const staff = await (await browser.newContext()).newPage();
  await staffPage(staff, ANGEETHI);
  await staff.goto(`${OWNER}/kitchen`);
  await expect(staff.getByText("Table T1: 2 orders")).toHaveCount(2);
});

test("an allergy named on the menu warns at once, and can be taken back", async ({ browser }) => {
  await openTable(ANGEETHI, "T2");
  const guest = await (await browser.newContext(PHONE)).newPage();
  await openTableMenu(guest, (await venueTables(ANGEETHI)).T2.qr_token);
  await guest.getByRole("button", { name: "Add Naan", exact: true }).click();

  const change = async (allergen: string) => {
    await guest.getByRole("button", { name: "Change" }).click();
    const sheet = guest.getByRole("dialog", { name: "Any food allergies?" });
    await sheet.getByRole("button", { name: allergen, exact: true }).click();
    await sheet.getByRole("button", { name: "Save" }).click();
    await expect(sheet).toBeHidden();
  };
  await change("Gluten");
  await expect(guest.getByText("Avoiding: Gluten")).toBeVisible();
  await guest.getByRole("button", { name: /View order/ }).click();
  const cart = guest.getByRole("dialog", { name: "Your Order" });
  await expect(cart.getByText("Contains: Gluten")).toBeVisible(); // the dish already in the cart too
  await expect(cart.getByRole("button", { name: "Confirm Order" })).toBeDisabled();
  await guest.keyboard.press("Escape");

  await change("Gluten");
  await expect(guest.getByText("No allergies", { exact: true })).toBeVisible();
  await guest.getByRole("button", { name: /View order/ }).click();
  await expect(cart.getByRole("checkbox")).toHaveCount(0);
});
