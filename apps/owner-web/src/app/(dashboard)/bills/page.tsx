"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Badge, Button, PageHeader, Sheet, formatPrice } from "ui";
import { useVenue } from "../../../lib/venue";
import { useSse } from "../../../hooks/use-sse";
import { BillSheet } from "../../../components/BillSheet";
import { PayForwardTile } from "../../../components/PayForwardTile";
import {
  apiError,
  billNo,
  claimChip,
  claimWarning,
  counterColumn,
  isBillEvent,
  isExpiredUnpaid,
  localDateTime,
  pickupText,
  collectedUndoLeft,
  requestLevel,
  type BillSummary,
  type CounterColumn,
} from "../../../lib/bill";
import { minutesText } from "../../../lib/today";

const COLUMNS: { key: CounterColumn; title: string }[] = [
  { key: "awaiting", title: "Awaiting payment" },
  { key: "preparing", title: "Preparing" },
  { key: "ready", title: "Ready" },
];
// pay_forward_balance: loaded with the counter queue only.
type BillList = { bills: BillSummary[]; restaurant_timezone: string; pay_forward_balance?: number };
/** `clockGap`: the server's clock minus this device's, so a request ages here exactly as on the Floor. */
type Loaded = BillList & { loadedAt: number; clockGap: number };

const LEVEL = { none: "bg-busy text-terracotta", amber: "bg-soon text-soon-ink", red: "bg-now text-cream" };

/** What the guest asked for and, while the bill is open, how long ago. */
function RequestChip({ bill, now }: { bill: BillSummary; now: number }) {
  const claim = bill.status === "open" ? bill.claim : null;
  if (!claim && !bill.bill_requested_at) return null;
  const since = bill.status === "open" ? bill.bill_requested_at : null;
  return (
    <Badge className={`text-[13px] ${LEVEL[requestLevel(since, now)]}`}>
      <span>{claim ? claimChip(claim) : "Bill requested"}</span>{" "}
      {since && <span className="whitespace-nowrap">{minutesText(Math.max(0, now - Date.parse(since)))}</span>}
    </Badge>
  );
}

/** One quiet group: the chosen tab is the white one. */
function Tabs<T extends string>({ label, tabs, value, onChange }: { label: string; tabs: Record<T, string>; value: T; onChange: (v: T) => void }) {
  return (
    <div role="tablist" aria-label={label} className="flex gap-1 rounded-md bg-paper-2 p-1">
      {(Object.keys(tabs) as T[]).map((t) => (
        <button
          key={t}
          type="button"
          role="tab"
          aria-selected={value === t}
          onClick={() => onChange(t)}
          className={`min-h-11 cursor-pointer rounded px-4 ${value === t ? "bg-paper font-semibold text-terracotta" : "font-medium text-ink-muted hover:text-ink"}`}
        >
          {tabs[t]}
        </button>
      ))}
    </div>
  );
}

export default function BillsPage() {
  const { venue } = useVenue();
  const slug = venue?.slug;
  const router = useRouter();
  const [billId, setBillId] = useState<string | null>(null);
  const [billVersion, setBillVersion] = useState(0);
  const [view, setView] = useState<"open" | "cancelled">("open");
  const [kind, setKind] = useState<"table" | "counter">("table");
  // Counter queue: cancel sheet, action errors, collect requests in flight and the undo countdown.
  const [cancelTarget, setCancelTarget] = useState<BillSummary | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [cancelBusy, setCancelBusy] = useState(false);
  const [queueError, setQueueError] = useState<string | null>(null);
  const [inFlight, setInFlight] = useState<string[]>([]);
  const [announce, setAnnounce] = useState("");
  const [now, setNow] = useState(() => Date.now());

  const fetchBills = useCallback(async (): Promise<Loaded> => {
    const get = async (query: string): Promise<Loaded> => {
      const res = await fetch(`/api/restaurants/${slug}/bills?status=${query}&kind=${kind}`);
      if (!res.ok) throw new Error(await apiError(res));
      const loadedAt = Date.now();
      const clockGap = Date.parse(res.headers.get("date") ?? "") - loadedAt || 0;
      return { ...((await res.json()) as BillList), loadedAt, clockGap };
    };
    if (kind === "table" || view === "cancelled") return get(view);
    // Counter queue: unpaid bills are open; paid ones (preparing, ready, just collected) come
    // from the uncapped queue list, oldest payment first.
    // The chai balance is extra: a /floor failure hides the tile, never the queue.
    const floor = async (): Promise<number | undefined> => {
      try {
        const res = await fetch(`/api/restaurants/${slug}/floor`);
        return res.ok ? (await res.json()).pay_forward_balance : undefined;
      } catch {
        return undefined;
      }
    };
    const [open, settled, payForward] = await Promise.all([get("open"), get("settled&queue=true"), floor()]);
    return { ...open, bills: [...open.bills, ...settled.bills], pay_forward_balance: payForward };
  }, [slug, view, kind]);

  const { data, error: listError, refetch } = useSse<Loaded>({
    url: slug ? `/api/restaurants/${slug}/kitchen/stream` : null,
    enabled: Boolean(slug),
    fetchState: fetchBills,
    // useSse already reloads the list on every stream message; bill events also refresh the open sheet.
    onMessage: (e) => {
      if (isBillEvent(e.data)) setBillVersion((v) => v + 1);
    },
  });

  // useSse keeps the latest fetchState in a ref; switching tabs reloads with the new filter.
  useEffect(() => {
    if (slug) void refetch();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reload only when the tab changes
  }, [view, kind]);

  // "Just collected" rows count their undo window down, then leave the queue; requests age.
  const ticking = (data?.bills ?? []).some((b) => b.collected_at || (b.status === "open" && b.bill_requested_at));
  useEffect(() => {
    if (!ticking) return;
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, [ticking]);

  // "Open bill" on the Floor links here as /bills?bill={id}: open that bill's sheet once the venue is known.
  // window.location instead of useSearchParams, which would need a Suspense boundary for the build.
  const linkedBill = useRef(false);
  useEffect(() => {
    if (!slug || linkedBill.current) return;
    linkedBill.current = true;
    const id = new URLSearchParams(window.location.search).get("bill");
    if (id) setBillId(id);
  }, [slug]);

  const openCancel = (b: BillSummary) => {
    setCancelTarget(b);
    setCancelReason("");
    setCancelError(null);
  };

  const sendCancel = async () => {
    if (!cancelTarget) return;
    const reason = cancelReason.trim();
    if (cancelTarget.claim && !reason) {
      setCancelError("The guest says they paid: give a reason to cancel.");
      return;
    }
    setCancelBusy(true);
    setCancelError(null);
    try {
      const res = await fetch(`/api/restaurants/${slug}/bills/${cancelTarget.id}/cancel`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: reason || null }),
      });
      if (res.ok) {
        setCancelTarget(null);
        void refetch();
        return;
      }
      setCancelError(await apiError(res));
      if (res.status === 409) void refetch();
    } catch {
      setCancelError("Network error. Try again.");
    } finally {
      setCancelBusy(false);
    }
  };

  const collect = async (orderId: string, label: string, undoIt = false) => {
    if (inFlight.includes(orderId)) return;
    setInFlight((ids) => [...ids, orderId]);
    setQueueError(null);
    try {
      const res = await fetch(`/api/restaurants/${slug}/orders/${orderId}/${undoIt ? "uncollect" : "collect"}`, { method: "POST" });
      if (res.ok) {
        setAnnounce(undoIt ? `${label} back in Ready` : `${label} collected`);
        setNow(Date.now());
      } else setQueueError(await apiError(res));
      await refetch();
    } catch {
      setQueueError("Network error. Try again.");
    } finally {
      setInFlight((ids) => ids.filter((id) => id !== orderId));
    }
  };

  const bills = data?.bills ?? [];
  const justCollected = kind === "counter" && view === "open" ? bills.filter((b) => collectedUndoLeft(b, now) > 0) : [];
  const currency = venue?.currency ?? "PKR";
  const timeZone = data?.restaurant_timezone ?? "UTC";
  // The one-second tick can be behind a fresh load.
  const serverNow = data ? Math.max(now, data.loadedAt) + data.clockGap : now;

  return (
    <div className="space-y-6">
      <PageHeader title="Bills" subtitle="Table bills and counter orders. Confirm a payment once the money has arrived." />

      <div className="flex flex-wrap gap-3">
        <Tabs label="Bill kind" tabs={{ table: "Tables", counter: "Counter" }} value={kind} onChange={setKind} />
        <Tabs label="Bill status" tabs={{ open: "Open", cancelled: "Cancelled" }} value={view} onChange={setView} />
      </div>

      {listError && !data && (
        <p role="alert" className="rounded-[5px] bg-danger-bg p-3 text-danger-fg">
          {listError.message}
        </p>
      )}
      {queueError && (
        <p role="alert" className="rounded-[5px] bg-danger-bg p-3 text-danger-fg">
          {queueError}
        </p>
      )}
      <p role="status" className="sr-only">
        {announce}
      </p>

      {kind === "counter" && view === "open" && (
        <PayForwardTile slug={slug} balance={data?.pay_forward_balance ?? null} onChanged={() => void refetch()} />
      )}

      {kind === "counter" && view === "open" ? (
        <div className="grid gap-x-6 gap-y-8 md:grid-cols-3">
          {COLUMNS.map((col) => {
            const rows = bills.filter((b) => counterColumn(b) === col.key);
            return (
              <section key={col.key} aria-label={col.title} className="min-w-0">
                <h2 className="mb-1.5 text-[17px]">
                  {col.title} <span className="font-normal text-ink-muted">({rows.length})</span>
                </h2>
                {rows.length === 0 && <p className="border-t border-line py-3 text-ink-muted">None</p>}
                <ul>
                  {rows.map((b) => (
                    <li key={b.id} className="space-y-2.5 border-t border-line py-4">
                      <p className={`narrow leading-none ${col.key === "ready" ? "text-5xl" : "text-3xl"}`}>{pickupText(b)}</p>
                      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                        <span className="text-ink-muted">
                          {billNo(b.bill_no)} · {localDateTime(b.opened_at, timeZone)}
                        </span>
                        <span className="narrow text-[19px]">{formatPrice(Number(b.subtotal), currency)}</span>
                      </div>
                      {col.key === "awaiting" && b.claim && <RequestChip bill={b} now={serverNow} />}
                      <div className="flex flex-wrap gap-2">
                        {col.key === "awaiting" && (
                          <>
                            <Button className="px-3 lg:px-5" aria-label={`Confirm received for ${pickupText(b)}`} onClick={() => setBillId(b.id)}>
                              Confirm received
                            </Button>
                            <Button variant="outline" className="px-3 lg:px-5" aria-label={`Cancel ${pickupText(b)}`} onClick={() => openCancel(b)}>
                              Cancel
                            </Button>
                          </>
                        )}
                        {col.key === "preparing" && (
                          <Button variant="outline" aria-label={`Details of ${pickupText(b)}`} onClick={() => setBillId(b.id)}>
                            Details
                          </Button>
                        )}
                        {col.key === "ready" && (
                          <Button
                            className="w-full"
                            disabled={!b.order_id || inFlight.includes(b.order_id)}
                            onClick={() => b.order_id && void collect(b.order_id, pickupText(b))}
                          >
                            Collected {pickupText(b)}
                          </Button>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
                {col.key === "ready" && justCollected.length > 0 && (
                  <>
                    <h3 className="mb-1.5 mt-4 text-ink-muted">Just collected</h3>
                    <ul>
                      {justCollected.map((b) => (
                        <li key={b.id} className="flex flex-wrap items-center justify-between gap-3 border-t border-line py-3">
                          <span className="narrow text-2xl text-ink-muted">{pickupText(b)}</span>
                          <Button
                            variant="outline"
                            aria-label={`Undo ${pickupText(b)} collected`}
                            disabled={!b.order_id || inFlight.includes(b.order_id)}
                            onClick={() => b.order_id && void collect(b.order_id, pickupText(b), true)}
                          >
                            Undo <span aria-hidden="true">({collectedUndoLeft(b, now)} s)</span>
                          </Button>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </section>
            );
          })}
        </div>
      ) : data && bills.length === 0 ? (
        <p className="border-t border-line py-4 text-ink-muted">
          {view === "open" ? "No open bills right now." : "No cancelled bills."}
        </p>
      ) : (
        <ul>
          {bills.map((b) => (
            <li key={b.id} className="flex flex-wrap items-center gap-x-3 border-t border-line">
              <button
                type="button"
                onClick={() => setBillId(b.id)}
                className="flex min-w-0 flex-1 basis-64 cursor-pointer flex-wrap items-baseline gap-x-4 gap-y-2 px-3 py-3.5 text-left hover:bg-paper-2 sm:items-center"
              >
                <span className="min-w-0 flex-1 basis-40">
                  <span className="narrow block text-2xl leading-tight wrap-anywhere">
                    {b.pickup_label ? `Pickup ${pickupText(b)}` : b.table_label ? `Table ${b.table_label}` : "No table"}
                  </span>
                  <span className="block text-ink-muted">
                    {billNo(b.bill_no)} · opened {localDateTime(b.opened_at, timeZone)} · {b.order_count}{" "}
                    {b.order_count === 1 ? "order" : "orders"}
                  </span>
                  {b.status === "cancelled" && (
                    <span className="block wrap-anywhere text-ink-muted">Cancelled: {b.cancel_reason ?? "—"}</span>
                  )}
                  {b.status === "cancelled" && b.claim && (
                    <span className="block font-semibold text-danger-fg">{claimWarning(b.claim, currency)}</span>
                  )}
                </span>
                {/* Under the label on a phone, beside the amount from 640px. */}
                <span className="order-last basis-full empty:hidden sm:order-none sm:basis-auto">
                  <RequestChip bill={b} now={serverNow} />
                </span>
                <span className="narrow text-right text-[19px]">{formatPrice(Number(b.subtotal), currency)}</span>
              </button>
              {isExpiredUnpaid(b) && (
                <Button variant="outline" className="mb-3.5 ml-3 sm:mb-0 sm:ml-0" aria-label={`Take late payment for ${pickupText(b)}`} onClick={() => setBillId(b.id)}>
                  Take late payment
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}

      <BillSheet
        slug={slug}
        billId={billId}
        version={billVersion}
        onClose={() => setBillId(null)}
        onChanged={() => void refetch()}
        onSettled={(bill) => {
          if (bill.pickup_label) {
            // Counter: stay on the queue; the order now goes to the kitchen.
            setBillId(null);
            void refetch();
          } else router.push(`/bills/${bill.id}/print?venue=${encodeURIComponent(slug ?? "")}`);
        }}
      />

      <Sheet
        open={cancelTarget !== null}
        onClose={() => setCancelTarget(null)}
        title={cancelTarget ? `Cancel pickup ${pickupText(cancelTarget)}` : "Cancel order"}
      >
        {cancelTarget?.claim && (
          <p className="rounded-[5px] bg-danger-bg p-3 text-sm font-semibold text-danger-fg">
            {claimWarning(cancelTarget.claim, currency)}
          </p>
        )}
        <label className="block space-y-2 text-sm text-ink">
          <span className="block">Reason{cancelTarget?.claim ? "" : " (optional)"}</span>
          <input
            type="text"
            value={cancelReason}
            maxLength={200}
            onChange={(e) => setCancelReason(e.target.value)}
            className="field"
          />
        </label>
        {cancelError && (
          <p role="alert" className="text-sm text-danger-fg">
            {cancelError}
          </p>
        )}
        <Button variant="danger" className="w-full" disabled={cancelBusy} onClick={() => void sendCancel()}>
          {cancelBusy ? "Cancelling…" : "Cancel order"}
        </Button>
      </Sheet>
    </div>
  );
}
