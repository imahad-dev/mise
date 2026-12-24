"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Badge, Button, Card, PageHeader, Sheet, formatPrice } from "ui";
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
  type BillSummary,
  type CounterColumn,
} from "../../../lib/bill";

const COLUMNS: { key: CounterColumn; title: string }[] = [
  { key: "awaiting", title: "Awaiting payment" },
  { key: "preparing", title: "Preparing" },
  { key: "ready", title: "Ready" },
];
// pay_forward_balance: loaded with the counter queue only.
type BillList = { bills: BillSummary[]; restaurant_timezone: string; pay_forward_balance?: number };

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

  const fetchBills = useCallback(async (): Promise<BillList> => {
    const get = async (query: string): Promise<BillList> => {
      const res = await fetch(`/api/restaurants/${slug}/bills?status=${query}&kind=${kind}`);
      if (!res.ok) throw new Error(await apiError(res));
      return res.json();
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

  const { data, error: listError, refetch } = useSse<BillList>({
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

  // "Just collected" rows count their undo window down, then leave the queue.
  const hasCollected = (data?.bills ?? []).some((b) => b.collected_at);
  useEffect(() => {
    if (!hasCollected) return;
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, [hasCollected]);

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

  return (
    <div className="space-y-6">
      <PageHeader title="Bills" subtitle="Table bills and counter orders. Confirm a payment once the money has arrived." />

      <div className="flex flex-wrap gap-4">
        <div role="tablist" aria-label="Bill kind" className="flex gap-2">
          {(["table", "counter"] as const).map((k) => (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={kind === k}
              onClick={() => setKind(k)}
              className={kind === k ? "btn-primary" : "btn-ghost"}
            >
              {k === "table" ? "Tables" : "Counter"}
            </button>
          ))}
        </div>
        <div role="tablist" aria-label="Bill status" className="flex gap-2">
          {(["open", "cancelled"] as const).map((v) => (
            <button
              key={v}
              type="button"
              role="tab"
              aria-selected={view === v}
              onClick={() => setView(v)}
              className={view === v ? "btn-primary" : "btn-ghost"}
            >
              {v === "open" ? "Open" : "Cancelled"}
            </button>
          ))}
        </div>
      </div>

      {listError && !data && (
        <p role="alert" className="rounded-xl border border-danger-fg bg-danger-bg p-3 text-xs text-danger-fg">
          {listError.message}
        </p>
      )}
      {queueError && (
        <p role="alert" className="text-sm text-danger-fg">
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
        <div className="grid gap-4 md:grid-cols-3">
          {COLUMNS.map((col) => {
            const rows = bills.filter((b) => counterColumn(b) === col.key);
            return (
              <section key={col.key} aria-label={col.title} className="space-y-2">
                <h2 className="text-sm font-semibold text-ink">
                  {col.title} <span className="text-ink-muted">({rows.length})</span>
                </h2>
                {rows.length === 0 && <p className="text-xs text-ink-muted">None</p>}
                <ul className="space-y-2">
                  {rows.map((b) => (
                    <li key={b.id} className="mise-card space-y-2">
                      <p className={`font-serif font-bold text-ink ${col.key === "ready" ? "text-5xl" : "text-3xl"}`}>{pickupText(b)}</p>
                      <p className="text-xs text-ink-muted">
                        {billNo(b.bill_no)} · {localDateTime(b.opened_at, timeZone)} · {formatPrice(Number(b.subtotal), currency)}
                      </p>
                      {col.key === "awaiting" && b.claim && <Badge className="bg-terracotta text-cream">{claimChip(b.claim)}</Badge>}
                      <div className="flex flex-wrap gap-2">
                        {col.key === "awaiting" && (
                          <>
                            <Button aria-label={`Confirm received for ${pickupText(b)}`} onClick={() => setBillId(b.id)}>
                              Confirm received
                            </Button>
                            <Button variant="outline" aria-label={`Cancel ${pickupText(b)}`} onClick={() => openCancel(b)}>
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
                    <h3 className="pt-2 text-sm font-semibold text-ink-muted">Just collected</h3>
                    <ul className="space-y-2">
                      {justCollected.map((b) => (
                        <li key={b.id} className="mise-card flex items-center justify-between gap-3">
                          <span className="font-serif text-2xl font-bold text-ink-muted">{pickupText(b)}</span>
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
        <Card className="p-12 text-center text-sm text-ink-muted">
          {view === "open" ? "No open bills right now." : "No cancelled bills."}
        </Card>
      ) : (
        <ul className="space-y-2">
          {bills.map((b) => (
            <li key={b.id} className="flex items-stretch gap-2">
              <button
                type="button"
                onClick={() => setBillId(b.id)}
                className="mise-card flex flex-1 flex-wrap items-center justify-between gap-3 text-left hover:border-terracotta"
              >
                <span>
                  <span className="block font-semibold text-ink">
                    {b.pickup_label ? `Pickup ${pickupText(b)}` : b.table_label ? `Table ${b.table_label}` : "No table"}
                  </span>
                  <span className="block text-xs text-ink-muted">
                    {billNo(b.bill_no)} · opened {localDateTime(b.opened_at, timeZone)} · {b.order_count}{" "}
                    {b.order_count === 1 ? "order" : "orders"}
                  </span>
                  {b.status === "cancelled" && (
                    <span className="block text-xs text-ink-muted">Cancelled: {b.cancel_reason ?? "—"}</span>
                  )}
                  {b.status === "cancelled" && b.claim && (
                    <span className="block text-xs font-semibold text-danger-fg">{claimWarning(b.claim, currency)}</span>
                  )}
                </span>
                <span className="flex flex-wrap items-center gap-3">
                  {b.status === "open" && b.claim ? (
                    <Badge className="bg-terracotta text-cream">{claimChip(b.claim)}</Badge>
                  ) : (
                    b.bill_requested_at && <Badge className="bg-terracotta text-cream">Bill requested</Badge>
                  )}
                  <span className="font-semibold text-ink">{formatPrice(Number(b.subtotal), currency)}</span>
                </span>
              </button>
              {isExpiredUnpaid(b) && (
                <Button variant="outline" aria-label={`Take late payment for ${pickupText(b)}`} onClick={() => setBillId(b.id)}>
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
          <p className="rounded-xl border border-danger-fg bg-danger-bg p-3 text-sm font-semibold text-danger-fg">
            {claimWarning(cancelTarget.claim, currency)}
          </p>
        )}
        <label className="block space-y-1 text-sm text-ink">
          <span>Reason{cancelTarget?.claim ? "" : " (optional)"}</span>
          <input
            type="text"
            value={cancelReason}
            maxLength={200}
            onChange={(e) => setCancelReason(e.target.value)}
            className="w-full rounded-lg border border-line bg-paper px-3 py-2 focus:border-terracotta focus:outline-none focus:ring-1 focus:ring-terracotta"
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
