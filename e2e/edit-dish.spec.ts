import { expect, test } from "@playwright/test";
import { OWNER, TIKKA, acknowledgeAllergens, openTable, openTableMenu, placeOrder, resetVenue, sql, venueTables } from "./helpers";

// An owner corrects a dish while a guest already has it in the cart.
const DISH = "Garlic Naan";

test("an owner's new price and allergens reach a cart before the guest can order", async ({ browser }) => {
  test.setTimeout(120_000);
  await resetVenue(TIKKA);
  await openTable(TIKKA, "T1");
  const [id, price, allergens, gf, verified] = sql(
    `SELECT m.id, m.price, m.allergens, m.is_gluten_free, m.allergen_verified FROM menu_item m
     JOIN restaurant r ON r.id = m.restaurant_id JOIN menu_translation t ON t.menu_item_id = m.id
     WHERE r.slug = '${TIKKA}' AND t.language = 'en' AND t.name = '${DISH}'`,
  ).split("|");
  const phone = await browser.newContext({ viewport: { width: 375, height: 812 } });
  const desk = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    const guest = await phone.newPage();
    await openTableMenu(guest, (await venueTables(TIKKA)).T1.qr_token);
    await guest.getByRole("button", { name: `Add ${DISH}`, exact: true }).click();

    const owner = await desk.newPage();
    const login = await owner.request.post(`${OWNER}/api/auth/demo-login`, { data: { role: "owner" } });
    expect(login.ok()).toBeTruthy();
    await owner.addInitScript((slug) => localStorage.setItem("mise.venue", slug), TIKKA);
    await owner.goto(`${OWNER}/menu`);
    await owner.getByRole("table").getByRole("button", { name: `Edit, ${DISH}` }).click();
    const sheet = owner.getByRole("dialog", { name: DISH });
    await sheet.getByLabel("Price", { exact: true }).fill("9.75");
    await sheet.getByLabel("sesame", { exact: true }).check();
    await sheet.getByRole("button", { name: /^Mark / }).click();
    await expect(sheet.getByRole("alert")).toContainText("Save the dish first");
    await owner.screenshot({ path: "test-results/screens/edit-dish-1280.png" });
    await sheet.getByRole("button", { name: "Save dish" }).click();
    await expect(sheet.getByText("Contains gluten, milk, eggs, sesame")).toBeVisible();
    await expect(sheet.getByText("Allergens not checked")).toBeVisible();
    await owner.setViewportSize({ width: 390, height: 800 });
    await owner.screenshot({ path: "test-results/screens/edit-dish-390.png" });
    expect(await owner.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

    await guest.getByRole("button", { name: /View order/ }).click();
    await acknowledgeAllergens(guest);
    await guest.getByRole("button", { name: "Confirm Order" }).click();
    const cart = guest.getByRole("dialog", { name: "Your Order" });
    await expect(cart.getByText("A price on the menu has just changed.")).toBeVisible();
    await expect(cart.getByText("£9.75").first()).toBeVisible();
    await guest.screenshot({ path: "test-results/screens/price-changed-375.png" });
    const order = await placeOrder(guest);
    expect(sql(`SELECT total FROM orders WHERE id = '${order}'`)).toBe("9.75");
  } finally {
    await phone.close();
    await desk.close();
    sql(
      `UPDATE menu_item SET price = ${price}, allergens = '${allergens}', is_gluten_free = '${gf}', allergen_verified = '${verified}' WHERE id = '${id}'`,
    );
    await resetVenue(TIKKA);
  }
});
