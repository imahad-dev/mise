"use client";

import React, { use, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AllergenChip } from "../../../components/allergen-chip";
import { AllergyLine } from "../../../components/AllergyPicker";
import { CartTotal } from "../../../components/CartTotal";
import { CallWaiter } from "../../../components/CallWaiter";
import { CodeEntry } from "../../../components/CodeEntry";
import { Masthead } from "../../../components/Masthead";
import { mainIngredients } from "../../../lib/ingredients";
import { useVenue } from "../../../components/BrandShell";
import { ScanAgain } from "../../../components/ScanAgain";
import { DishSheet } from "../../../components/DishSheet";
import { FavouritesStrip } from "../../../components/FavouritesStrip";
import { ChatPanel } from "../../../components/chat-panel";
import { useTableStatus } from "../../../hooks/use-table-status";
import { getDictionary } from "../../../i18n";
import {
  MAX_ITEMS_PER_ORDER,
  cartQuantity,
  changedDish,
  claimRestore,
  orderOutcome,
  orderStage,
  rememberNumber,
  rememberedNumber,
  sentOrderId,
  soldOutChoices,
  soldOutIds,
} from "../../../lib/ordering";
import {
  cartChoiceText,
  defaultPicks,
  matchedAllergens,
  needsPage,
  pickedChoices,
  staleLines,
  worstStatus,
  type CartChoice,
  type ChoiceGroup,
} from "../../../lib/choices";
import { Badge, Button, Sheet, formatPrice as formatAmount } from "ui";
import { menuTaxNote, serviceLine } from "../../../lib/pay";
import {
  addToCart,
  calculateCartTotal,
  clearCart,
  getCart,
  hasAllergenRisk,
  lineKey,
  refreshCart,
  saveCart,
  setAllergenAcknowledged,
  toOrderPayload,
  updateCartItemQuantity,
  type CartState,
} from "../../../lib/cart";

interface MenuItem {
  id: string;
  category: string;
  price: string | number;
  name: string;
  description?: string | null;
  ingredients: string[];
  allergens: string[];
  allergen_status: "contains" | "unverified" | "no_declared_match";
  matched_allergens?: string[];
  allergen_verified: boolean;
  dietary_verified: boolean;
  is_vegetarian: boolean;
  is_vegan: boolean;
  is_gluten_free: boolean;
  available: boolean;
  featured?: boolean;
  options?: MenuOption[];
  image_url?: string | null;
  serves_min?: number | null;
  serves_max?: number | null;
  spice_level?: number | null;
  choice_groups?: ChoiceGroup[];
}

interface MenuOption {
  id: string;
  label: string;
  price: string;
  serves_min?: number | null;
  serves_max?: number | null;
}

interface MenuResponse {
  restaurant: {
    id: string;
    name: string;
    currency: string;
    /** The optional service on table bills; "0.0000" where none applies. */
    service_charge_rate: string;
    /** True where menu prices already include VAT. */
    prices_include_tax: boolean;
  };
  table_id?: string | null;
  table_label?: string | null;
  table_kind?: "table" | "counter" | null;
  items: MenuItem[];
}

export default function GuestMenuPage({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = use(params);
  const router = useRouter();
  const dict = getDictionary(lang);
  const { Motif, Loader } = useVenue();

  const [menu, setMenu] = useState<MenuResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [expired, setExpired] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cart, setCart] = useState<CartState>(getCart());
  const [cartOpen, setCartOpen] = useState(false);
  const [dishOpen, setDishOpen] = useState<MenuItem | null>(null);
  // Stable, or the dish page's Back handler re-runs and pushes another history entry.
  const closeDish = useCallback(() => {
    setDishOpen(null);
    setDishChanged(false);
  }, []);
  // The dish page opened because the guest's pick is gone: it says so, as it covers the order bar.
  const [dishChanged, setDishChanged] = useState(false);
  const [submittingOrder, setSubmittingOrder] = useState(false);
  const [orderError, setOrderError] = useState<string | null>(null);
  const { status, reload: loadStatus } = useTableStatus();
  const [codeOpen, setCodeOpen] = useState(false);
  const [code, setCode] = useState("");
  const [codeMessage, setCodeMessage] = useState<string | null>(null);
  const [lockedUntil, setLockedUntil] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [notice, setNotice] = useState<string | null>(null);
  // Unknown status reads as open: the server still refuses an order the table can't take.
  const mode = status?.table_state ?? "open";
  const closedText = { open: null, waiting: dict.order.waiting, closed: dict.order.thanks, ended: dict.pay.visitEnded }[
    mode
  ];
  const barText = closedText ?? notice;
  // Only a guest who named an allergy is warned and asked; while that is unknown, everyone is.
  const noAllergies = status?.allergens_to_avoid?.length === 0;
  const requiresAck = !noAllergies && hasAllergenRisk(cart);

  const lockedFor = Math.max(0, Math.ceil((lockedUntil - now) / 1000));
  useEffect(() => {
    if (lockedUntil <= Date.now()) return;
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, [lockedUntil]);

  // Load menu from /api/guest/menu; sets it and returns it, or null after a redirect.
  const fetchMenu = useCallback(async (): Promise<MenuResponse | null> => {
    const res = await fetch("/api/guest/menu");
    if (res.status === 401) {
      setExpired(true);
      return null;
    }
    if (!res.ok) {
      throw new Error(`Failed to load menu (${res.status})`);
    }
    const data = (await res.json()) as MenuResponse;
    setMenu(data);
    return data;
  }, []);

  useEffect(() => {
    async function loadMenu() {
      try {
        await fetchMenu();
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setLoading(false);
      }
    }
    loadMenu();
  }, [fetchMenu]);

  // Back from a declined first order: its dishes go back in the cart, once.
  useEffect(() => {
    if (!menu) return;
    const orderId = new URLSearchParams(window.location.search).get("restore");
    if (!orderId) return;
    router.replace(`/${lang}/menu`);
    void (async () => {
      try {
        const res = await fetch(`/api/orders/${encodeURIComponent(orderId)}`);
        if (!res.ok) return;
        const order = (await res.json()) as {
          status: string;
          cancel_reason?: string | null;
          items: {
            menu_item_id: string;
            option_id?: string | null;
            choices?: { choice_id: string }[];
            quantity: number;
            notes?: string | null;
          }[];
        };
        if (orderStage(order.status, order.cancel_reason) !== "declined") return;
        setNotice(dict.order.declined);
        if (!claimRestore(orderId)) return;
        let updated: CartState | null = null;
        for (const line of order.items) {
          const item = menu.items.find((i) => i.id === line.menu_item_id);
          const option = item?.options?.find((o) => o.id === line.option_id);
          const groups = item?.choice_groups ?? [];
          const ids = (line.choices ?? []).map((c) => c.choice_id);
          const picks = pickedChoices(groups, ids);
          // A dish whose size or choices have gone stays out: never swapped for something else.
          if (!item || item.available === false || (line.option_id && !option) || (!line.option_id && item.options?.length) || picks.length !== ids.length) continue;
          updated = addToCart(
            {
              menuItemId: item.id,
              name: item.name,
              price: Number(item.price),
              notes: line.notes ?? undefined,
              allergenStatus: worstStatus(item.allergen_status, groups, ids),
              matchedAllergens: matchedAllergens(item.matched_allergens, groups, ids),
            },
            line.quantity,
            option && { id: option.id, label: option.label, price: Number(option.price) },
            picks,
          );
        }
        if (updated) setCart({ ...updated });
      } catch {
        // the guest can still add the dishes again by hand
      }
    })();
  }, [menu, lang, router, dict.order.declined]);

  // One tap from the menu: no size, and the dish's defaults fill every required group.
  const handleAddToCart = (item: MenuItem) => {
    setNotice(null);
    const groups = item.choice_groups ?? [];
    const picks = defaultPicks(groups);
    const updated = addToCart(
      {
        menuItemId: item.id,
        name: item.name,
        price: Number(item.price),
        allergenStatus: worstStatus(item.allergen_status, groups, picks),
        matchedAllergens: matchedAllergens(item.matched_allergens, groups, picks),
      },
      1,
      undefined,
      pickedChoices(groups, picks),
    );
    setCart({ ...updated });
  };

  const handleUpdateQuantity = (
    menuItemId: string,
    qty: number,
    notes?: string,
    optionId?: string,
    choiceIds?: string[],
  ) => {
    const updated = updateCartItemQuantity(menuItemId, qty, notes, optionId, choiceIds);
    setCart({ ...updated });
  };

  const handleAckChange = (ack: boolean) => {
    const updated = setAllergenAcknowledged(ack);
    setCart({ ...updated });
  };

  const showCode = (message: string | null) => {
    setCode("");
    setCodeMessage(message);
    setCartOpen(false);
    setCodeOpen(true);
  };

  const showError = (message: string) => {
    setCodeOpen(false);
    setOrderError(message);
    setCartOpen(true);
  };

  const handleCheckout = async (typedNumber?: string) => {
    if (cart.items.length === 0) return;

    if (cartQuantity(cart.items) > MAX_ITEMS_PER_ORDER) {
      showError(dict.order.tooBig);
      return;
    }

    if (requiresAck && !cart.acknowledged) {
      showError(dict.ui.allergenAckCheckbox);
      return;
    }

    // Asked once per phone, on the first order only; a retry resends the number already typed.
    const number = typedNumber ?? rememberedNumber();
    if (status?.code_required && !number) {
      showCode(null);
      return;
    }

    setSubmittingOrder(true);
    setOrderError(null);

    try {
      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...toOrderPayload(cart), ...(number && { code: number }) }),
      });

      if (res.ok) {
        const orderData = await res.json();
        rememberNumber(null);
        setNotice(null);
        clearCart();
        router.push(`/${lang}/orders/${orderData.id}${orderData.over_first_order_cap ? "?big=1" : ""}`);
        return;
      }

      const body = await res.json().catch(() => null);
      const outcome = orderOutcome(res.status, body);
      if (outcome === "code") {
        rememberNumber(null);
        showCode(number ? dict.order.numberWrong : null);
      } else if (outcome === "locked") {
        rememberNumber(null);
        setLockedUntil(Date.now() + 60_000);
        setNow(Date.now());
        showCode(dict.order.tooManyTries);
      } else if (outcome === "not_open") {
        // The cart stays open; its footer shows the waiting, thanks or scan-again message once
        // the status is back.
        setCodeOpen(false);
        setCartOpen(true);
        loadStatus();
      } else if (outcome === "already_sent") {
        // This cart was already sent (a retry after a lost answer): show that order, never a second.
        clearCart();
        setCart(getCart());
        router.push(`/${lang}/orders/${sentOrderId(body)}`);
      } else if (outcome === "unavailable" && soldOutIds(body).length > 0) {
        const gone = new Set(soldOutIds(body));
        const names = [...new Set(cart.items.filter((i) => gone.has(i.menuItemId)).map((i) => i.name))];
        const next = { ...cart, items: cart.items.filter((i) => !gone.has(i.menuItemId)) };
        saveCart(next);
        setCart(next);
        setMenu((m) => m && { ...m, items: m.items.map((i) => (gone.has(i.id) ? { ...i, available: false } : i)) });
        showError(dict.order.soldOut.replace("{names}", names.join(", ")));
      } else if (outcome === "choice_gone") {
        // The order stays in the cart with the line marked; the guest decides what to change.
        const gone = soldOutChoices(body);
        const goneIds = new Set(gone.map((c) => c.id));
        setMenu(
          (m) =>
            m && {
              ...m,
              items: m.items.map((i) => ({
                ...i,
                choice_groups: i.choice_groups?.map((g) => ({
                  ...g,
                  choices: g.choices.map((c) => (goneIds.has(c.id) ? { ...c, available: false } : c)),
                })),
              })),
            },
        );
        showError(dict.dish.choiceGone.replace("{names}", gone.map((c) => c.label).join(", ")));
      } else if (outcome === "choices_changed") {
        const id = changedDish(body);
        const fresh = await fetchMenu();
        const dish = fresh?.items.find((i) => i.id === id);
        // Only the lines the fresh menu refuses go; without a fresh menu the cart stays as it is.
        if (id && dish) {
          const stale = staleLines(cart.items, id, dish.choice_groups ?? [], dish.options);
          const next = { ...cart, items: cart.items.filter((i) => !stale.includes(i)) };
          saveCart(next);
          setCart(next);
        }
        setCartOpen(false);
        setNotice(dict.dish.changed);
        if (dish) {
          setDishOpen(dish);
          setDishChanged(true);
        }
      } else if (outcome === "allergen" || outcome === "prices_changed") {
        // The owner edited a dish since it went in the cart: show its new price and warning.
        const fresh = await fetchMenu();
        if (!fresh) return;
        const next = refreshCart(cart, fresh.items);
        saveCart(next);
        setCart(next);
        const repriced = calculateCartTotal(next) !== calculateCartTotal(cart);
        showError(repriced ? dict.order.pricesChanged : dict.ui.allergenWarningDescription);
      } else {
        showError(
          {
            ended: dict.pay.visitEnded,
            ask_waiter: dict.order.askWaiter,
            too_fast: dict.order.tooFast,
            too_big: dict.order.tooBig,
            unavailable: dict.order.unavailable,
            failed: dict.order.failed,
          }[outcome],
        );
      }
    } catch {
      showError(dict.order.failed);
    } finally {
      setSubmittingOrder(false);
    }
  };

  const handleCodeChange = (next: string) => {
    setCode(next);
    setCodeMessage(null);
    if (next.length === 4) {
      rememberNumber(next);
      void handleCheckout(next);
    }
  };

  // A changed allergy changes every warning: the menu's and those of the dishes already in the cart.
  const handleNeedsSaved = async () => {
    loadStatus();
    const fresh = await fetchMenu();
    if (!fresh) return;
    const next = refreshCart(getCart(), fresh.items);
    saveCart(next);
    setCart(next);
  };

  // Group items by category
  const categories = Array.from(new Set(menu?.items.map((i) => i.category) || []));
  const cartTotal = calculateCartTotal(cart);
  const cartCount = cartQuantity(cart.items);

  const formatPrice = (amount: number) =>
    formatAmount(amount, menu?.restaurant?.currency || "EUR", lang);

  if (expired) return <ScanAgain lang={lang} />;

  if (loading) {
    return (
      <div className="min-h-screen bg-paper text-ink flex items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <Loader label={dict.ui.loadingMenu} />
        </div>
      </div>
    );
  }

  if (error || !menu) {
    return (
      <div className="min-h-screen bg-paper text-ink flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-card border border-line rounded-2xl p-6 text-center space-y-4">
          <p className="text-sm text-danger-fg">{error || dict.ui.menuError}</p>
          <button
            onClick={() => window.location.reload()}
            className="min-h-11 px-4 py-2 bg-paper-2 text-sm font-medium rounded-xl hover:bg-line"
          >
            {dict.ui.retry}
          </button>
        </div>
      </div>
    );
  }

  const riskyNames = [...new Set(cart.items
    .filter((i) => i.allergenStatus !== "no_declared_match")
    .map((i) => i.name))];
  const catId = (cat: string) => `cat-${cat.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
  // A cart line is marked while any of its choices is sold out in the current menu.
  const soldOutChoiceIds = new Set(
    menu.items.flatMap((i) => (i.choice_groups ?? []).flatMap((g) => g.choices.filter((c) => !c.available).map((c) => c.id))),
  );
  const choiceText = (choices: CartChoice[]) =>
    cartChoiceText(choices, formatPrice, dict.dish.leaveOut);
  // Two lines of one dish differ by size or choices, so their buttons say which.
  const lineLabel = (verb: string, item: CartState["items"][number]) =>
    [verb, item.name, item.optionLabel, item.choices?.length ? choiceText(item.choices) : null]
      .filter(Boolean)
      .join(" ");

  const priceCell = (item: MenuItem) => {
    const options = item.options ?? [];
    return (
      <>
        {options.length > 0 && `${dict.menu.from} `}
        <span className="figure">
          {options.length > 0
            ? formatPrice(Math.min(...options.map((o) => Number(o.price))))
            : formatPrice(Number(item.price))}
        </span>
      </>
    );
  };

  // Bottom padding clears the fixed bottom stack (assistant, order bar, View order).
  return (
    <div className={`min-h-screen bg-paper text-ink ${barText ? "pb-80" : "pb-36"}`}>
      {/* Always mounted, so a screen reader hears each new bar message. */}
      <p aria-live="polite" className="sr-only">
        {barText}
      </p>
      <Masthead />
      <header className="sticky top-0 z-30 border-b border-line bg-paper/95 px-4 pt-4 backdrop-blur sm:px-6">
        <div className="mx-auto max-w-3xl">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              {menu.table_label && (
                <p className="text-sm font-semibold uppercase tracking-[0.14em] text-ink-muted">
                  {menu.table_kind === "counter" ? menu.table_label : `${dict.ui.table}: ${menu.table_label}`}
                </p>
              )}
              <h1 className="text-2xl text-ink">{menu.restaurant.name}</h1>
              {menu.table_kind === "counter" && (
                <p className="mt-0.5 text-sm font-semibold text-terracotta">{dict.counter.header}</p>
              )}
            </div>
            {mode !== "waiting" && <CallWaiter lang={lang} />}
          </div>
          {status && (
            <AllergyLine
              lang={lang}
              needs={{ allergens: status.allergens_to_avoid ?? [], diets: status.dietary_preferences ?? [] }}
              onSaved={handleNeedsSaved}
            />
          )}
          <nav aria-label={dict.ui.menuTitle} className="-mx-1 mt-1 flex gap-2 overflow-x-auto pb-3">
            {categories.map((cat) => (
              <a
                key={cat}
                href={`#${catId(cat)}`}
                className="flex min-h-11 items-center whitespace-nowrap rounded-full border border-line px-4 text-sm font-semibold text-ink hover:bg-line"
              >
                {cat}
              </a>
            ))}
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-3xl space-y-8 px-4 py-4 sm:px-6">
        <div className="text-sm text-ink-muted">
          <p>{menuTaxNote(menu.restaurant.prices_include_tax, dict)}</p>
          {/* Counter bills carry no service charge. */}
          {menu.table_kind !== "counter" && Number(menu.restaurant.service_charge_rate) > 0 && (
            <p>{serviceLine(menu.restaurant.service_charge_rate, dict.menu.serviceNotice, lang)}</p>
          )}
        </div>
        <FavouritesStrip items={menu.items} title={dict.menu.favourites} price={priceCell} onOpen={setDishOpen} />
        {categories.map((cat) => (
          <section key={cat} id={catId(cat)} className="scroll-mt-48">
            <h2 className="border-b border-line pb-1 text-lg font-semibold italic text-terracotta">
              {cat}
            </h2>
            <ul>
              {menu.items
                .filter((i) => i.category === cat)
                .map((item) => {
                  const isAvailable = item.available !== false;
                  return (
                    <li
                      key={item.id}
                      className={`border-b border-dotted border-line py-4 ${isAvailable ? "" : "opacity-50"}`}
                    >
                      <div className="flex items-baseline justify-between gap-3">
                        <h3 className="text-base font-semibold text-ink">
                          {isAvailable ? (
                            <button
                              type="button"
                              className="-my-2.5 min-h-11 py-2.5 text-start underline-offset-2 hover:underline"
                              onClick={() => setDishOpen(item)}
                            >
                              {item.name}
                            </button>
                          ) : (
                            item.name
                          )}
                        </h3>
                        <span className="whitespace-nowrap font-semibold text-ink">{priceCell(item)}</span>
                      </div>
                      {item.description && (
                        <p className="mt-0.5 text-base text-ink-muted">{item.description}</p>
                      )}
                      <div className="mt-2 flex items-center justify-between gap-3">
                        {/* Main ingredients; allergen and diet details live in the dish sheet. The list
                            warns only when the dish contains something this guest asked to avoid. */}
                        <div className="flex flex-wrap gap-1.5">
                          {item.allergen_status === "contains" && (
                            <AllergenChip
                              status={item.allergen_status}
                              matchedAllergens={item.matched_allergens}
                              locale={lang}
                            />
                          )}
                          {mainIngredients(item.ingredients).map((name) => (
                            <Badge key={name}>{name}</Badge>
                          ))}
                        </div>
                        {isAvailable ? (
                          <Button
                            size="icon"
                            aria-label={dict.ui.addDish.replace("{name}", () => item.name)}
                            onClick={() => (needsPage(item) ? setDishOpen(item) : handleAddToCart(item))}
                          >
                            +
                          </Button>
                        ) : (
                          <span className="text-sm italic text-ink-muted">{dict.ui.unavailable}</span>
                        )}
                      </div>
                    </li>
                  );
                })}
            </ul>
          </section>
        ))}
      </main>

      {/* One bottom stack: the assistant sits above the order bar, so neither covers a dish, and on
          the start side, away from the dishes' + buttons. The stack lets taps through its empty
          width; only its cards and buttons catch them. */}
      <div className="pointer-events-none fixed inset-x-4 bottom-4 z-40 mx-auto max-w-md space-y-2">
        <div className="flex items-end gap-2">
          <div className="pointer-events-auto">
            <ChatPanel
              locale={lang}
              docked
              onSeeDish={(id) => {
                const dish = menu?.items.find((i) => i.id === id);
                if (dish) setDishOpen(dish);
              }}
              onAddDish={(id) => {
                const dish = menu?.items.find((i) => i.id === id);
                if (!dish) return;
                // An unavailable dish opens its page so the guest sees why it can't be added.
                if (dish.available === false || needsPage(dish)) setDishOpen(dish);
                else handleAddToCart(dish);
              }}
            />
          </div>
          {status?.latest_order_id && (
            <Link
              href={`/${lang}/orders/${status.latest_order_id}`}
              className="btn-dark pointer-events-auto min-h-12 flex-1 text-base shadow-lg"
            >
              {status.latest_order_to_pay ? dict.menu.yourOrderPay : dict.menu.yourOrder}
            </Link>
          )}
        </div>
        {barText && (
          <div className="pointer-events-auto space-y-3 rounded-2xl border border-line bg-card p-4 shadow-lg">
            <Motif variant="bar" />
            <p className="text-base font-semibold text-ink">{barText}</p>
            {mode === "waiting" && (
              <div className="[&_button]:min-h-12 [&_button]:w-full [&_button]:text-base">
                <CallWaiter lang={lang} />
              </div>
            )}
          </div>
        )}
        {cartCount > 0 && (
          <Button
            className="pointer-events-auto min-h-12 w-full justify-between py-3.5 text-base"
            onClick={() => setCartOpen(true)}
          >
            <span>
              {dict.ui.checkout} · {cartCount}
            </span>
            <span>
              <span className="figure">{formatPrice(cartTotal)}</span>
              {!menu.restaurant.prices_include_tax && ` ${dict.menu.plusTax}`}
            </span>
          </Button>
        )}
      </div>

      <Sheet
        open={cartOpen}
        onClose={() => setCartOpen(false)}
        title={dict.ui.cartTitle}
        footer={
          cart.items.length > 0 && (
            <>
              {cartOpen && (
                <CartTotal
                  lang={lang}
                  currency={menu.restaurant.currency}
                  food={cartTotal}
                  pricesIncludeTax={menu.restaurant.prices_include_tax}
                />
              )}
              {mode === "open" ? (
                <Button
                  className="min-h-12 w-full text-base"
                  onClick={() => void handleCheckout()}
                  disabled={submittingOrder || (requiresAck && !cart.acknowledged)}
                >
                  {submittingOrder ? (
                    <span className="inline-flex items-center gap-2">
                      {/* Hidden from assistive tech so the name says "Placing order" once, from the visible text. */}
                      <span aria-hidden="true">
                        <Loader label={dict.ui.placingOrder} size="sm" />
                      </span>
                      {dict.ui.placingOrder}
                    </span>
                  ) : (
                    dict.ui.placeOrder
                  )}
                </Button>
              ) : (
                <p className="text-base font-semibold text-ink">{closedText}</p>
              )}
              <p className="text-sm text-ink-muted">{noAllergies ? dict.ui.noticeShort : dict.staffNotice}</p>
            </>
          )
        }
      >
        {orderError && (
          <div role="alert" className="rounded-xl bg-danger-bg p-3 text-base text-danger-fg">
            {orderError}
          </div>
        )}

        {cart.items.length === 0 ? (
          <p className="py-8 text-center text-sm text-ink-muted">{dict.ui.emptyCart}</p>
        ) : (
          <ul className="divide-y divide-line">
            {cart.items.map((item, idx) => (
              <li key={`${lineKey(item)}-${idx}`} className="space-y-2 py-3">
                <div className="flex items-center justify-between gap-3 text-base">
                  <span className="font-medium text-ink">
                    {item.optionLabel ? `${item.name} — ${item.optionLabel}` : item.name}
                  </span>
                  <span className="figure font-semibold text-ink">
                    {formatPrice(item.price * item.quantity)}
                  </span>
                </div>
                {item.choices && item.choices.length > 0 && (
                  <p
                    className={`text-sm ${item.choices.some((c) => soldOutChoiceIds.has(c.id)) ? "text-danger-fg" : "text-ink-muted"}`}
                  >
                    {choiceText(item.choices)}
                    {item.choices.some((c) => soldOutChoiceIds.has(c.id)) && ` · ${dict.dish.soldOut}`}
                  </p>
                )}
                <div className="flex items-center justify-between gap-3">
                  {!noAllergies && (
                    <AllergenChip
                      status={item.allergenStatus}
                      matchedAllergens={item.matchedAllergens}
                      locale={lang}
                    />
                  )}
                  <div className="ms-auto flex items-center gap-2">
                    <Button
                      variant="outline"
                      size="icon"
                      aria-label={lineLabel(dict.ui.decrease, item)}
                      onClick={() =>
                        handleUpdateQuantity(
                          item.menuItemId,
                          item.quantity - 1,
                          item.notes,
                          item.optionId,
                          item.choices?.map((c) => c.id),
                        )
                      }
                    >
                      −
                    </Button>
                    <span className="w-6 text-center text-base font-semibold tabular-nums">
                      {item.quantity}
                    </span>
                    <Button
                      variant="outline"
                      size="icon"
                      aria-label={lineLabel(dict.ui.increase, item)}
                      onClick={() =>
                        handleUpdateQuantity(
                          item.menuItemId,
                          item.quantity + 1,
                          item.notes,
                          item.optionId,
                          item.choices?.map((c) => c.id),
                        )
                      }
                    >
                      +
                    </Button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}

        {cart.items.length > 0 && requiresAck && (
          <div className="space-y-2 rounded-xl bg-danger-bg p-3.5 text-danger-fg">
            <p className="text-base font-semibold">⚠ {dict.ui.allergenWarningTitle}</p>
            <p className="text-sm">
              {dict.ui.allergenWarningDescription} <b>{riskyNames.join(", ")}</b>
            </p>
            <label className="flex cursor-pointer min-h-11 items-center gap-3 pt-1 text-base text-ink">
              <input
                type="checkbox"
                checked={cart.acknowledged}
                onChange={(e) => handleAckChange(e.target.checked)}
                className="h-6 w-6 shrink-0 accent-terracotta"
              />
              <span>{dict.ui.allergenAckCheckbox}</span>
            </label>
          </div>
        )}
      </Sheet>

      {dishOpen && (
        <DishSheet
          key={dishOpen.id}
          item={dishOpen}
          note={dishChanged ? dict.dish.changed : null}
          lang={lang}
          dict={dict}
          formatPrice={formatPrice}
          dietary={status?.dietary_preferences ?? []}
          noAllergies={noAllergies}
          onClose={closeDish}
          onAdd={(option, choices, quantity, allergenStatus, matched) => {
            setNotice(null);
            const updated = addToCart(
              {
                menuItemId: dishOpen.id,
                name: dishOpen.name,
                price: Number(dishOpen.price),
                allergenStatus,
                matchedAllergens: matched,
              },
              quantity,
              option,
              choices,
            );
            setCart({ ...updated });
          }}
        />
      )}

      <Sheet open={codeOpen} onClose={() => setCodeOpen(false)} title={dict.order.numberTitle}>
        {codeOpen && (
          <CodeEntry
            lang={lang}
            code={code}
            onChange={handleCodeChange}
            message={codeMessage}
            lockedFor={lockedFor}
            busy={submittingOrder}
          />
        )}
      </Sheet>

    </div>
  );
}
