import { expect, test, type Page } from "@playwright/test";
import { NOOR, TIKKA, clearDemoLimits, openTable, openTableMenu, venueTables } from "./helpers";

// Speech is stubbed: the fake recogniser "hears" window.__say; the fake synthesiser records
// what was spoken in window.__spoken. The mock model answers from the facts the API sent.
type Box = Record<string, unknown>;

async function fakeSpeech(page: Page, withRecognition = true) {
  await page.addInitScript((withRec: boolean) => {
    const w = window as unknown as Record<string, unknown>;
    w.__spoken = [];
    Object.defineProperty(window, "speechSynthesis", {
      configurable: true,
      value: {
        // No voices: Chromium rejects a plain object as utterance.voice, and the panel then speaks in the page language.
        getVoices: () => [],
        speak: (u: { text: string }) => (w.__spoken as string[]).push(u.text),
        cancel: () => {},
      },
    });
    class FakeRecognition {
      lang = "";
      interimResults = false;
      continuous = false;
      onresult: ((e: unknown) => void) | null = null;
      onerror: ((e: unknown) => void) | null = null;
      onend: (() => void) | null = null;
      start() {
        w.__lang = this.lang;
        setTimeout(() => {
          const said = String(w.__say ?? "");
          this.onresult?.({ results: [Object.assign([{ transcript: said }], { isFinal: true })] });
          this.onend?.();
        }, 50);
      }
      stop() {}
      abort() {}
    }
    const value = withRec ? FakeRecognition : undefined;
    Object.defineProperty(window, "SpeechRecognition", { configurable: true, value });
    Object.defineProperty(window, "webkitSpeechRecognition", { configurable: true, value });
  }, withRecognition);
}

async function seatAndOpen(page: Page, slug: string, lang: "en" | "ar" = "en") {
  const table = Object.values(await venueTables(slug)).find((t) => t.kind !== "counter")!;
  await openTable(slug, table.label);
  await openTableMenu(page, table.qr_token, lang);
}

const say = (page: Page, text: string) => page.evaluate((t) => ((window as unknown as Box).__say = t), text);
const read = (page: Page, key: string) => page.evaluate((k) => (window as unknown as Box)[k], key);

test.beforeEach(() => clearDemoLimits());

test("Tikka Town: ask by voice, hear the answer, open the dish", async ({ page }) => {
  await fakeSpeech(page);
  await seatAndOpen(page, TIKKA);
  await say(page, "what's your best dish");
  await page.getByRole("button", { name: "Ask Tikka Town" }).click();
  await page.getByRole("button", { name: "Talk to your waiter" }).click();

  await expect(page.getByText("what's your best dish")).toBeVisible();
  await expect(page.getByText("Our Lamb Chops is the kitchen's signature.")).toBeVisible();
  expect(await read(page, "__lang")).toBe("en-GB");
  // The panel also speaks "" inside the tap to unlock iOS speech; only the reply counts.
  await expect
    .poll(async () => ((await read(page, "__spoken")) as string[]).filter(Boolean))
    .toEqual(["Our Lamb Chops is the kitchen's signature."]);

  const card = page.getByRole("group", { name: "Lamb Chops" });
  await expect(card).toContainText("£15.95"); // the seed price, from the server, not the model
  await expect(card).toContainText("Top pick");

  await page.getByRole("button", { name: "See Lamb Chops" }).click();
  await expect(page.getByRole("dialog").getByRole("heading", { name: "Lamb Chops" })).toBeVisible();
});

test("Add on a dish card behaves like the menu's +", async ({ page }) => {
  await fakeSpeech(page, false);
  await seatAndOpen(page, TIKKA);
  await page.getByRole("button", { name: "Ask Tikka Town" }).click();
  await page.getByPlaceholder(/Ask about dishes/).fill("what's your best dish");
  await page.getByRole("button", { name: "Send" }).click();
  // Lamb Chops has a required spice choice with no default, so Add opens its sheet (needsPage).
  await page.getByRole("button", { name: "Add Lamb Chops" }).click();
  await expect(page.getByRole("dialog").getByRole("heading", { name: "Lamb Chops" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^View order/ })).toHaveCount(0); // nothing added yet
});

test("Noor & Za'atar: Arabic, right to left, by voice", async ({ page }) => {
  await fakeSpeech(page);
  await seatAndOpen(page, NOOR, "ar");
  await expect(page.locator('[lang="ar"][dir="rtl"]').filter({ has: page.locator("main") })).toHaveCount(1);
  await say(page, "ما هو أفضل طبق؟");
  await page.getByRole("button", { name: "اسأل Noor & Za'atar" }).click();
  await page.getByRole("button", { name: "تحدّث مع النادل" }).click();

  await expect(page.getByText(/^طبقنا المميز هو /)).toBeVisible();
  expect(await read(page, "__lang")).toBe("ar-AE");
  const see = page.getByRole("button", { name: /^عرض / }).first();
  const dish = (await see.innerText()).replace(/^عرض /, "");
  await see.click();
  await expect(page.getByRole("dialog").getByRole("heading", { name: dish })).toBeVisible();
});

test("without speech support the waiter is typed", async ({ page }) => {
  await fakeSpeech(page, false);
  await seatAndOpen(page, TIKKA);
  await page.getByRole("button", { name: "Ask Tikka Town" }).click();
  await expect(page.getByRole("button", { name: "Talk to your waiter" })).toHaveCount(0);
  await page.getByPlaceholder(/Ask about dishes/).fill("how many people does it serve?");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText(/^The Lamb Chops serves \d/)).toBeVisible();
});

test("an allergy question gets the fixed staff answer", async ({ page }) => {
  await fakeSpeech(page, false);
  await seatAndOpen(page, TIKKA);
  await page.getByRole("button", { name: "Ask Tikka Town" }).click();
  await page.getByPlaceholder(/Ask about dishes/).fill("Are the Lamb Chops safe for a nut allergy?");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText(/^I can't confirm a dish is safe for an allergy\. Lamb Chops/)).toBeVisible();
});
