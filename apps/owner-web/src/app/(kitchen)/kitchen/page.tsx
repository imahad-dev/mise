"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { LineChoice } from "ui";
import { KitchenChoices } from "../../../components/KitchenChoices";
import { Logo } from "../../../components/Logo";
import { useSse } from "../../../hooks/use-sse";
import { useVenue } from "../../../lib/venue";
import { activeLabel, allergenWords, keepUnits, ordersAtTable, ticketAge, uncheckedAllergens } from "../../../lib/kitchen";
import { isStale } from "../../../lib/floor";
import { clock } from "../../../lib/today";

interface KitchenOrderItem {
  id: string;
  menu_item_id: string;
  kitchen_name: string;
  option_label?: string | null;
  choices?: LineChoice[];
  quantity: number;
  notes?: string | null;
  allergens: string[];
  allergen_verified: boolean;
  conflict_with_order_allergens: boolean;
  matched_allergens: string[];
}

interface KitchenOrder {
  id: string;
  restaurant_id: string;
  table_id?: string | null;
  table_label?: string | null;
  status: string;
  allergens_to_avoid: string[];
  dietary_preferences: string[];
  allergen_conflict_acknowledged: boolean;
  placed_at: string;
  bumped_at?: string | null;
  items: KitchenOrderItem[];
  pickup_label?: string | null;
  pay_forward?: boolean;
}

interface OrdersResponse {
  orders: KitchenOrder[];
  timezone: string;
}

type Loaded = OrdersResponse & { loadedAt: number };

/** The ticket's name in large type, and as it is read out. */
function ticketName(order: KitchenOrder): { label: string; spoken: string } {
  if (order.pay_forward) return { label: "Shared chai", spoken: "Pay-it-forward · Chai" };
  if (order.pickup_label) return { label: order.pickup_label, spoken: `Pickup ${order.pickup_label}` };
  if (order.table_label) return { label: order.table_label, spoken: `Table ${order.table_label}` };
  return { label: "Takeaway", spoken: "Takeaway" };
}

export default function KitchenDisplayPage() {
  const router = useRouter();
  const { venue, loading, error: venueError, retry } = useVenue();
  const slug = venue?.slug;
  const [actionError, setActionError] = useState<string | null>(null);

  const [soundEnabled, setSoundEnabled] = useState(false);
  const [serverTimeOffset, setServerTimeOffset] = useState(0);
  const [currentTime, setCurrentTime] = useState(Date.now());
  const wakeLockRef = useRef<WakeLockSentinel | null>(null);
  const knownOrderIdsRef = useRef<Set<string>>(new Set());
  const audioRef = useRef<HTMLAudioElement | null>(null);

  // Initialize audio element
  useEffect(() => {
    audioRef.current = new Audio("/alert.wav");
  }, []);

  // Every second: the clock, the ticket ages and the seconds left to bring an order back
  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  // Screen Wake Lock API: request on load and on visibilitychange
  useEffect(() => {
    async function requestWakeLock() {
      if (typeof navigator !== "undefined" && "wakeLock" in navigator) {
        try {
          wakeLockRef.current = await (navigator as Navigator & { wakeLock: { request: (type: string) => Promise<WakeLockSentinel> } }).wakeLock.request("screen");
        } catch {
          // Wake lock may fail if battery/permission restricts it
        }
      }
    }

    if (slug) {
      void requestWakeLock();
      const onVisibilityChange = () => {
        if (document.visibilityState === "visible") {
          void requestWakeLock();
        }
      };
      document.addEventListener("visibilitychange", onVisibilityChange);
      return () => {
        document.removeEventListener("visibilitychange", onVisibilityChange);
        wakeLockRef.current?.release?.();
      };
    }
  }, [slug]);

  // Fetch kitchen orders with server time offset tracking
  const fetchOrders = useCallback(async (): Promise<Loaded> => {
    if (!slug) throw new Error("No venue selected");
    const res = await fetch(`/api/restaurants/${slug}/kitchen/orders`);
    if (res.status === 401) {
      router.push("/login");
      throw new Error("Sign in required");
    }
    if (!res.ok) {
      throw new Error(`Failed to load kitchen stream (${res.status})`);
    }

    // Measure server time offset from Date response header to avoid clock skew
    const serverDateHeader = res.headers.get("date");
    if (serverDateHeader) {
      const serverDate = new Date(serverDateHeader).getTime();
      setServerTimeOffset(serverDate - Date.now());
    }

    return { ...((await res.json()) as OrdersResponse), loadedAt: Date.now() };
  }, [slug, router]);

  // Live updates, with polling as the fallback
  const {
    data,
    isReconnecting,
    error: loadError,
    refetch,
  } = useSse<Loaded>({
    url: slug ? `/api/restaurants/${slug}/kitchen/stream` : null,
    fetchState: fetchOrders,
    pollingIntervalMs: 4000,
    reloadMs: 15_000, // a lost message must not hide an order for longer
    enabled: Boolean(slug),
  });

  // Check for new orders to trigger audible alert
  useEffect(() => {
    if (!data?.orders) return;
    const currentOrders = data.orders.filter((o) => o.status === "placed");
    let hasNewOrder = false;

    currentOrders.forEach((order) => {
      if (!knownOrderIdsRef.current.has(order.id)) {
        hasNewOrder = true;
        knownOrderIdsRef.current.add(order.id);
      }
    });

    if (hasNewOrder && soundEnabled && audioRef.current) {
      audioRef.current.play().catch(() => {
        // Autoplay may be blocked if user has not interacted
      });
    }
  }, [data, soundEnabled]);

  const act = async (orderId: string, action: "bump" | "recall") => {
    setActionError(null);
    try {
      const res = await fetch(`/api/restaurants/${slug}/kitchen/orders/${orderId}/${action}`, {
        method: "POST",
      });
      if (res.status === 401) {
        router.push("/login");
        return;
      }
      if (action === "recall" && res.status === 409) {
        setActionError("Too late to bring it back: only within 60 seconds.");
        return;
      }
      if (!res.ok) throw new Error(`${action} failed (${res.status})`);
      await refetch();
    } catch {
      setActionError(action === "bump" ? "Couldn't mark it ready. Try again." : "Couldn't bring it back. Try again.");
    }
  };

  if (loading) {
    return (
      <div className="flex flex-1 items-center justify-center p-4">
        <p role="status" className="text-xl font-semibold">Loading the kitchen…</p>
      </div>
    );
  }

  if (venueError === "failed") {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-4 p-4">
        <p role="alert" className="text-xl font-semibold">
          Couldn&apos;t load your restaurants. Try again.
        </p>
        <button type="button" onClick={retry} className="btn-tile px-6 text-lg">
          Try again
        </button>
      </div>
    );
  }

  if (venueError === "no_venues") {
    return (
      <div className="flex flex-1 items-center justify-center p-4">
        <p className="text-xl font-semibold">This account is not linked to a restaurant yet.</p>
      </div>
    );
  }

  const allOrders = data?.orders || [];
  const placedOrders = allOrders.filter((o) => o.status === "placed");
  // Find the most recently bumped order (within 60s)
  const mostRecentBumped = allOrders
    .filter((o) => o.status === "bumped" && o.bumped_at)
    .sort((a, b) => new Date(b.bumped_at!).getTime() - new Date(a.bumped_at!).getTime())[0];

  const nowServer = currentTime + serverTimeOffset;
  // A stopped server can leave the stream open and silent, so the age of the last load counts too.
  const stale = data !== null && isStale(currentTime - data.loadedAt);

  let recallRemainingSeconds = 0;
  if (mostRecentBumped && mostRecentBumped.bumped_at) {
    const elapsedBumpSeconds = Math.floor(
      (nowServer - new Date(mostRecentBumped.bumped_at).getTime()) / 1000
    );
    recallRemainingSeconds = Math.min(60, Math.max(0, 60 - elapsedBumpSeconds));
  }

  return (
    <div className="flex flex-1 flex-col gap-4 p-4 sm:px-6">
      <header className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <Logo className="h-7 shrink-0" />
        <h1 className="text-[26px] leading-none">Kitchen</h1>
        {data && <span className="text-xl font-semibold">{activeLabel(placedOrders.length)}</span>}
        {mostRecentBumped && recallRemainingSeconds > 0 && (
          <button type="button" onClick={() => act(mostRecentBumped.id, "recall")} className="btn-tile px-4 text-lg">
            Bring back {ticketName(mostRecentBumped).label} ({recallRemainingSeconds} s)
          </button>
        )}
        <span className="narrow ml-auto text-[34px] leading-none">{clock(nowServer, data?.timezone)}</span>
        <button
          type="button"
          aria-pressed={soundEnabled}
          onClick={() => {
            const next = !soundEnabled;
            setSoundEnabled(next);
            if (next && audioRef.current) {
              audioRef.current.play().catch(() => {});
            }
          }}
          className={`btn-tile px-4 ${soundEnabled ? "bg-rail-2 text-cream" : ""}`}
        >
          {soundEnabled ? "Sound is on" : "Turn on sound"}
        </button>
        <Link href="/" className="btn-quiet text-cream">
          Leave kitchen
        </Link>
      </header>

      {/* Stays in view, under the demo strip, while a cook works on a ticket further down. */}
      <div className="sticky top-9 z-30 space-y-2 text-lg font-semibold empty:hidden">
        {actionError && (
          <div role="alert" className="flex items-center justify-between gap-3 rounded-[5px] bg-danger-bg px-4 py-2 text-danger-fg">
            <span>{actionError}</span>
            <button type="button" onClick={() => setActionError(null)} className="btn-quiet text-danger-fg">
              Close
            </button>
          </div>
        )}
        {(isReconnecting || stale) && (
          <p role="status" data-testid="kitchen-connection-lost-banner" className="rounded-[5px] bg-soon px-4 py-3 text-soon-ink">
            {stale
              ? `Not updating. Last updated ${clock(data.loadedAt + serverTimeOffset, data.timezone)}`
              : "Not updating live. Checking every few seconds."}
          </p>
        )}
      </div>

      {placedOrders.length === 0 ? (
        <p role="status" className="m-auto p-8 text-center text-[26px] font-semibold">
          {data
            ? "Nothing to cook. New orders appear here."
            : loadError
              ? "Couldn't load the orders. Trying again."
              : "Loading the kitchen…"}
        </p>
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(min(300px,100%),1fr))] items-start gap-3">
          {placedOrders.map((order) => {
            const elapsedMinutes = Math.max(0, Math.floor((nowServer - new Date(order.placed_at).getTime()) / 60000));
            const { label, spoken } = ticketName(order);
            const atTable = ordersAtTable(order, placedOrders);

            return (
              <article key={order.id} className="overflow-hidden rounded-lg bg-paper text-ink">
                <header className={`flex items-center justify-between gap-3 px-4 py-3 ${ticketAge(elapsedMinutes)}`}>
                  <h2
                    aria-label={spoken}
                    className={`narrow min-w-0 break-words leading-none ${label.length > 6 ? "text-4xl" : "text-[56px]"}`}
                  >
                    {label}
                  </h2>
                  <p className="shrink-0 text-right font-semibold leading-tight">
                    <span className="block text-[26px]">{elapsedMinutes} min</span>
                    <span className="block text-base">{clock(new Date(order.placed_at).getTime(), data?.timezone)}</span>
                  </p>
                </header>
                {atTable > 1 && (
                  <p className="border-b border-line px-4 py-2 text-[19px] font-bold leading-snug">
                    {spoken}: {activeLabel(atTable)}
                  </p>
                )}
                {order.allergens_to_avoid.length > 0 && (
                  <p className="bg-ink px-4 py-3 text-[19px] font-bold leading-snug text-cream">
                    Guest allergies: {allergenWords(order.allergens_to_avoid)}
                  </p>
                )}
                <ul className="px-4 py-1">
                  {order.items.map((item) => {
                    const unchecked = uncheckedAllergens(item, order.allergens_to_avoid);
                    return (
                    <li key={item.id} className="border-t border-line py-3 text-[25px] font-semibold leading-tight first:border-t-0">
                      <div className="grid grid-cols-[44px_minmax(0,1fr)]">
                        <span className="narrow">{item.quantity}</span>
                        <div className="break-words">
                          <p>
                            {keepUnits(item.kitchen_name)}
                            {item.option_label && <> <span className="inline-block">— {keepUnits(item.option_label)}</span></>}
                          </p>
                          <KitchenChoices choices={item.choices} />
                          {item.notes && <p className="mt-1 text-xl text-danger-fg">Note: {item.notes}</p>}
                        </div>
                      </div>
                      {item.conflict_with_order_allergens && (
                        <p className="mt-2 rounded-[5px] bg-now px-3 py-2 text-[19px] font-bold leading-snug text-cream">
                          Allergy warning: contains {allergenWords(item.matched_allergens)}
                        </p>
                      )}
                      {unchecked.length > 0 && (
                        <p className="mt-2 rounded-[5px] bg-soon px-3 py-2 text-[19px] font-bold leading-snug text-soon-ink">
                          Allergens not checked: may contain {allergenWords(unchecked)}
                        </p>
                      )}
                    </li>
                    );
                  })}
                </ul>
                <div className="p-3 pt-1">
                  <button
                    type="button"
                    aria-label={`Ready, ${label}`}
                    onClick={() => act(order.id, "bump")}
                    className="btn-primary min-h-16 w-full text-[22px]"
                  >
                    Ready
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
