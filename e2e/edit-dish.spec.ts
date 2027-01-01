import { expect, test } from "@playwright/test";
import { ANGEETHI, OWNER, TIKKA, acknowledgeAllergens, demoApi, openTable, openTableMenu, placeOrder, resetVenue, sql, venueTables } from "./helpers";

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

test("a guest's yes to one dish's warning doesn't cover a warning that came later on another", async ({ browser }) => {
  await resetVenue(TIKKA);
  await openTable(TIKKA, "T1");
  const OTHER = "Pilau Rice";
  const row = (name: string) =>
    sql(
      `SELECT m.id, m.allergen_verified FROM menu_item m
       JOIN restaurant r ON r.id = m.restaurant_id JOIN menu_translation t ON t.menu_item_id = m.id
       WHERE r.slug = '${TIKKA}' AND t.language = 'en' AND t.name = '${name}'`,
    ).split("|");
  const [dish, other] = [row(DISH), row(OTHER)];
  const check = ([id]: string[], verified: string) =>
    sql(`UPDATE menu_item SET allergen_verified = '${verified}' WHERE id = '${id}'`);
  const phone = await browser.newContext({ viewport: { width: 375, height: 812 } });
  try {
    check(dish, "t");
    check(other, "f");
    const guest = await phone.newPage();
    // Only a guest who named an allergy is warned; neither dish declares lupin.
    await openTableMenu(guest, (await venueTables(TIKKA)).T1.qr_token, "en", ["Lupin"]);
    for (const name of [DISH, OTHER]) await guest.getByRole("button", { name: `Add ${name}`, exact: true }).click();
    await guest.getByRole("button", { name: /View order/ }).click();
    const cart = guest.getByRole("dialog", { name: "Your Order" });
    const yes = cart.getByRole("checkbox");
    await yes.check();
    await expect(cart.locator("b", { hasText: OTHER })).not.toContainText(DISH);

    check(dish, "f");
    await cart.getByRole("button", { name: "Confirm Order" }).click();
    await expect(cart.locator("b", { hasText: OTHER })).toContainText(DISH);
    await expect(yes).not.toBeChecked();
    await guest.screenshot({ path: "test-results/screens/new-warning-375.png" });
    await placeOrder(guest);
  } finally {
    await phone.close();
    check(dish, dish[1]);
    check(other, other[1]);
    await resetVenue(TIKKA);
  }
});

test("an owner adds a dish, checks it, and removes it again", async ({ browser }) => {
  test.setTimeout(120_000);
  const NAME = `Seekh Kebab ${Date.now()}`;
  await resetVenue(ANGEETHI);
  await openTable(ANGEETHI, "T1");
  const phone = await browser.newContext({ viewport: { width: 375, height: 812 } });
  const desk = await browser.newContext({ viewport: { width: 390, height: 800 } });
  try {
    const guest = await phone.newPage();
    await openTableMenu(guest, (await venueTables(ANGEETHI)).T1.qr_token);
    const add = guest.getByRole("button", { name: `Add ${NAME}`, exact: true });

    const owner = await desk.newPage();
    expect((await owner.request.post(`${OWNER}/api/auth/demo-login`, { data: { role: "owner" } })).ok()).toBeTruthy();
    await owner.addInitScript((slug) => localStorage.setItem("mise.venue", slug), ANGEETHI);
    await owner.goto(`${OWNER}/menu`);
    await owner.getByRole("button", { name: "Add a dish" }).click();
    const form = owner.getByRole("dialog", { name: "Add a dish" });
    await owner.screenshot({ path: "test-results/screens/add-dish-390.png" });
    await form.getByLabel("Name in English").fill(NAME);
    await form.getByLabel("Name in Urdu").fill("سیخ کباب");
    await form.getByLabel("Section").fill("Grill");
    await form.getByLabel("Price").fill("1200");
    await form.getByLabel("Cost").fill("450");
    await form.getByRole("button", { name: "Add dish" }).click();
    const sheet = owner.getByRole("dialog", { name: NAME });
    await expect(sheet.getByText("Allergens not checked")).toBeVisible();
    await guest.reload();
    await expect(guest.getByRole("heading", { name: "Angeethi House" })).toBeVisible();
    await expect(add).toBeHidden();

    await sheet.getByRole("button", { name: "Mark allergens and diet checked" }).click();
    await expect(sheet.getByText("Allergens checked")).toBeVisible();
    await guest.reload();
    await add.click();

    await sheet.getByRole("button", { name: "Remove this dish" }).click();
    await owner.screenshot({ path: "test-results/screens/remove-dish-390.png" });
    await sheet.getByRole("button", { name: "Remove it" }).click();
    await expect(sheet).toBeHidden();
    await owner.screenshot({ path: "test-results/screens/menu-390.png" });
    expect(await owner.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

    // The guest who still has it in the cart is told, and it leaves the order.
    await guest.getByRole("button", { name: /View order/ }).click();
    await acknowledgeAllergens(guest);
    await guest.getByRole("button", { name: "Confirm Order" }).click();
    await expect(guest.getByText(`Sorry, sold out today: ${NAME}`)).toBeVisible();
  } finally {
    await phone.close();
    await desk.close();
    sql(`DELETE FROM menu_item WHERE id IN (SELECT menu_item_id FROM menu_translation WHERE name = '${NAME}')`);
    await resetVenue(ANGEETHI);
  }
});

test("an owner gives a dish sizes, and a guest whose size is removed chooses again", async ({ browser }) => {
  test.setTimeout(120_000);
  await resetVenue(TIKKA);
  await openTable(TIKKA, "T1");
  const phone = await browser.newContext({ viewport: { width: 375, height: 812 } });
  const desk = await browser.newContext({ viewport: { width: 390, height: 800 } });
  try {
    const owner = await desk.newPage();
    expect((await owner.request.post(`${OWNER}/api/auth/demo-login`, { data: { role: "owner" } })).ok()).toBeTruthy();
    await owner.addInitScript((slug) => localStorage.setItem("mise.venue", slug), TIKKA);
    await owner.goto(`${OWNER}/menu`);
    await owner.getByRole("button", { name: `Edit, ${DISH}` }).click();
    const sheet = owner.getByRole("dialog", { name: DISH });
    await sheet.getByRole("button", { name: "Add a size" }).click();
    await sheet.getByLabel("Size 1", { exact: true }).fill("Small");
    await sheet.getByRole("button", { name: "Add a size" }).click();
    await sheet.getByLabel("Size 2", { exact: true }).fill("Large");
    await sheet.getByLabel("Large Price").fill("6.50");
    await sheet.getByLabel("Large Cost").fill("1.20");
    await sheet.getByLabel("Large Price").scrollIntoViewIfNeeded();
    await owner.screenshot({ path: "test-results/screens/dish-sizes-390.png" });
    await sheet.getByRole("button", { name: "Save dish" }).click();
    await expect(sheet.getByLabel("Large serves from")).toBeVisible();

    const guest = await phone.newPage();
    await openTableMenu(guest, (await venueTables(TIKKA)).T1.qr_token);
    await guest.getByRole("button", { name: `Add ${DISH}`, exact: true }).click();
    const page = guest.getByRole("dialog", { name: DISH });
    await page.getByRole("radio", { name: /Large/ }).check({ force: true });
    await guest.screenshot({ path: "test-results/screens/guest-new-sizes-375.png" });
    await page.getByRole("button", { name: /£6\.50/ }).click();

    await sheet.getByRole("button", { name: "Remove size Large" }).click();
    await sheet.getByRole("button", { name: "Save dish" }).click();
    await expect(sheet.getByLabel("Large serves from")).toBeHidden();

    await guest.getByRole("button", { name: /View order/ }).click();
    await acknowledgeAllergens(guest);
    await guest.getByRole("button", { name: "Confirm Order" }).click();
    await expect(page.getByRole("alert")).toHaveText("This dish has changed. Please choose again.");
    await expect(page.getByRole("radio", { name: /Small/ })).toBeVisible();
    await expect(page.getByRole("radio", { name: /Large/ })).toBeHidden();
    await guest.screenshot({ path: "test-results/screens/guest-size-gone-375.png" });
  } finally {
    await phone.close();
    await desk.close();
    await resetVenue(TIKKA);
    const api = await demoApi("owner", TIKKA);
    expect((await api.post(`/api/restaurants/${TIKKA}/demo/reset`)).ok()).toBeTruthy();
    await api.dispose();
  }
  // The demo reset puts the menu back as it was, without the sizes.
  const sizes = sql(
    `SELECT count(*) FROM menu_item_option o JOIN menu_translation t USING (menu_item_id) JOIN menu_item m ON m.id = o.menu_item_id
     JOIN restaurant r ON r.id = m.restaurant_id WHERE r.slug = '${TIKKA}' AND t.name = '${DISH}'`,
  );
  expect(sizes).toBe("0");
});
