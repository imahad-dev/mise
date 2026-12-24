"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Button, Sheet, choiceLine, formatPrice } from "ui";
import { useSlugRef } from "../lib/venue";
import {
  PAYMENT_METHODS,
  VOID_REASONS,
  amountDueText,
  apiError,
  billNo,
  claimSummary,
  claimWarning,
  isExpiredUnpaid,
  localDateTime,
  nextFormState,
  paymentLabel,
  pickupText,
  previewFor,
  ratePercent,
  serviceChangeKey,
  settlePayload,
  totalRows,
  voidReason,
  warningKey,
  type BillDetail,
  type BillOrder,
  type PaymentMethod,
} from "../lib/bill";

const NEEDS_REFERENCE = new Set(["wallet", "raast", "bank_transfer"]);
const BILL_CHANGED = "The bill changed — check the new total";

export interface BillSheetProps {
  slug: string | undefined;
  /** The bill to show, or null when closed. */
  billId: string | null;
  /** Raise it when a bill event arrives: the open sheet reloads its bill. */
  version: number;
  onClose: () => void;
  /** Something about this bill changed (void, or a refused settle): reload the list behind it. */
  onChanged: () => void;
  onSettled: (bill: BillDetail) => void;
}

/** View, settle and void one bill. Settling always sends the method and total that were on screen. */
export function BillSheet({ slug, billId, version, onClose, onChanged, onSettled }: BillSheetProps) {
  const slugRef = useSlugRef(slug);
  // With the id it was asked for: a link may write it in capitals or without dashes.
  const [loaded, setLoaded] = useState<{ requested: string | null; bill: BillDetail } | null>(null);
  const [method, setMethod] = useState<PaymentMethod>("cash");
  const [reference, setReference] = useState("");
  const [acknowledged, setAcknowledged] = useState(false);
  // The optional service charge (UK table bills): from the guest's claim, on when there is none.
  const [serviceOn, setServiceOn] = useState(true);
  // The serviceChangeKey staff confirmed: a change of bill, claim or choice needs a new tick.
  const [serviceAckKey, setServiceAckKey] = useState<string | null>(null);
  const [refusedReference, setRefusedReference] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Void sheet
  const [voidTarget, setVoidTarget] = useState<BillOrder | null>(null);
  const [voidChoice, setVoidChoice] = useState<(typeof VOID_REASONS)[number]>("Wrong table");
  const [voidOther, setVoidOther] = useState("");
  const [voidClaim, setVoidClaim] = useState<string | null>(null);
  const [voidError, setVoidError] = useState<string | null>(null);
  const [voidBusy, setVoidBusy] = useState(false);
  // The bill the sheet shows; late responses for any other bill are dropped.
  const selectedId = useRef<string | null>(null);
  // The bill the sheet last showed, and whether staff edited method or reference since opening it.
  const shown = useRef<BillDetail | null>(null);
  const touched = useRef(false);
  // Every request takes a number, so a slow answer never replaces the answer to a later request.
  const lastRequest = useRef(0);
  const shownRequest = useRef(0);
  // Set while rendering, like the slug ref: a late reply for the bill just left is dropped at once.
  selectedId.current = billId;
  // Never one bill's figures under another: hidden from the first render, before the reset below.
  const detail = !loaded || (billId && loaded.requested !== billId) ? null : loaded.bill;
  const printHref = (id: string) => `/bills/${id}/print?venue=${encodeURIComponent(slug ?? "")}`;

  /** True once staff left this bill or venue. Ask again after every await, before showing anything. */
  const staleCheck = (id: string) => {
    const forSlug = slug;
    return () => slugRef.current !== forSlug || selectedId.current !== id;
  };

  /** Show a (re)loaded bill; changed is true when the server said the bill changed (settle 409). */
  const show = (body: BillDetail, request: number, changed = false) => {
    if (request < shownRequest.current) {
      if (changed) setNotice(BILL_CHANGED);
      return;
    }
    shownRequest.current = request;
    const prev = shown.current?.id === body.id ? shown.current : null;
    shown.current = body;
    setLoaded({ requested: selectedId.current, bill: body });
    if (warningKey(prev) !== warningKey(body)) {
      // New warnings need a new check: an earlier tick never carries over.
      setAcknowledged(false);
      setRefusedReference(false);
    }
    if (!prev) {
      // Method pre-selected from the guest's claim; staff can change it.
      touched.current = false;
      const claimed = PAYMENT_METHODS.find((m) => m.value === body.claim?.method)?.value;
      setMethod(claimed ?? "cash");
      setReference(body.claim?.reference ?? "");
      setServiceOn(body.claim ? Boolean(body.claim.service_included) : true);
      return;
    }
    const next = nextFormState(prev.claim, body.claim, touched.current);
    if (next.apply) {
      setMethod(next.apply.method);
      setReference(next.apply.reference);
      setServiceOn(next.apply.serviceIncluded);
    }
    // A changed service amount is a changed bill too.
    const totals = (d: BillDetail) => `${d.methods.map((m) => `${m.method}:${m.total}`).join()}|${d.service_charge_amount}`;
    const notices = [
      ...(next.notice ? [next.notice] : []),
      ...(changed || totals(prev) !== totals(body) ? [BILL_CHANGED] : []),
    ];
    if (notices.length) setNotice(notices.join(" · "));
  };

  const loadDetail = async (id: string) => {
    const forSlug = slug;
    const stale = staleCheck(id);
    const request = ++lastRequest.current;
    const current = () => !stale() && request === lastRequest.current;
    try {
      const res = await fetch(`/api/restaurants/${forSlug}/bills/${id}`);
      if (stale()) return;
      if (!res.ok) {
        const message = await apiError(res);
        if (current()) setError(message);
        return;
      }
      const body = (await res.json()) as BillDetail;
      if (!stale()) show(body, request);
    } catch {
      if (current()) setError("Couldn't load the bill. Try again.");
    }
  };

  // Another bill, or the same one opened again: a fresh form.
  useEffect(() => {
    shown.current = null;
    touched.current = false;
    setLoaded(null);
    setError(null);
    setNotice(null);
    setMethod("cash");
    setReference("");
    setServiceOn(true);
    setServiceAckKey(null);
    setAcknowledged(false);
    setRefusedReference(false);
    setVoidTarget(null);
    if (billId) void loadDetail(billId);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a new bill starts a fresh form
  }, [billId, slug]);

  // Only a bill already on screen reloads, so mounting or opening never loads twice.
  useEffect(() => {
    if (billId && detail) void loadDetail(billId);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reload the open bill on bill events only
  }, [version]);

  const settle = async () => {
    if (!detail || !billId) return;
    const body = settlePayload(detail, method, reference, acknowledged, serviceOn, serviceChange !== null && serviceAcked);
    if (!body) {
      setError("No tax rate configured");
      return;
    }
    const forSlug = slug;
    const stale = staleCheck(billId);
    const request = ++lastRequest.current;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/restaurants/${forSlug}/bills/${detail.id}/settle`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (stale()) return;
      if (res.ok) {
        onSettled(detail);
        return;
      }
      if (res.status === 409) {
        const conflict = (await res.json().catch(() => null)) as { detail?: unknown; bill?: BillDetail } | null;
        onChanged();
        if (stale()) return;
        if (conflict?.detail === "Bill changed" && conflict.bill) {
          // The server's fresh bill replaces what staff saw; they confirm again against the new total.
          show(conflict.bill, request, true);
          return;
        }
        const message = typeof conflict?.detail === "string" ? conflict.detail : "The bill changed. Check it again.";
        setError(message);
        if (message.startsWith("Reference already used")) setRefusedReference(true);
        else void loadDetail(billId); // "already settled" / "not open": the reload shows it
        return;
      }
      const message = await apiError(res);
      if (!stale()) setError(message);
    } catch {
      if (!stale()) setError("Network error. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const openVoid = (order: BillOrder) => {
    setVoidTarget(order);
    setVoidChoice("Wrong table");
    setVoidOther("");
    setVoidClaim(null);
    setVoidError(null);
  };

  const sendVoid = async (acknowledgeClaim: boolean) => {
    if (!voidTarget || !detail || !billId) return;
    const reason = voidReason(voidChoice, voidOther);
    if (!reason) {
      setVoidError("Type a reason (up to 200 characters).");
      return;
    }
    const forSlug = slug;
    const stale = staleCheck(billId);
    const request = ++lastRequest.current;
    setVoidBusy(true);
    setVoidError(null);
    try {
      const res = await fetch(`/api/restaurants/${forSlug}/orders/${voidTarget.order_id}/void`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason, acknowledge_claim: acknowledgeClaim }),
      });
      if (stale()) return;
      if (res.ok) {
        const body = (await res.json()) as BillDetail;
        if (stale()) return;
        show(body, request);
        setVoidTarget(null);
        onChanged();
        return;
      }
      if (res.status === 409) {
        const body = (await res.json().catch(() => null)) as { detail?: unknown; claim?: unknown } | null;
        if (stale()) return;
        const message = typeof body?.detail === "string" ? body.detail : "The bill changed. Check it again.";
        if (body?.claim) {
          setVoidClaim(message); // void would cancel a bill the guest says they paid: ask first
          return;
        }
        setVoidError(message);
        void loadDetail(billId);
        return;
      }
      const message = await apiError(res);
      if (!stale()) setVoidError(message);
    } catch {
      if (!stale()) setVoidError("Network error. Try again.");
    } finally {
      setVoidBusy(false);
    }
  };

  // Open bills, and counter bills the expiry cancelled (settling one revives it).
  const payable = Boolean(detail && (detail.status === "open" || isExpiredUnpaid(detail)));
  const selected = detail ? previewFor(detail, method) : null;
  const hasService = Number(detail?.service_charge_amount ?? 0) > 0;
  // What staff confirm: the method's total plus the optional service when on.
  const withService = (total: string, on: boolean) => Number(total) + (hasService && on ? Number(detail?.service_charge_amount) : 0);
  const toPay = selected ? withService(selected.total, serviceOn) : 0;
  // VAT-included bills list subtotal, VAT inside, service and total: the settled snapshot, or the selected method while open.
  const includedRows =
    detail?.status === "settled"
      ? detail.tax_pricing === "included"
        ? totalRows(detail)
        : null
      : detail && payable && selected?.tax_included
        ? totalRows({
            currency: detail.currency,
            subtotal: detail.subtotal,
            tax_rate: selected.tax_rate,
            tax_amount: selected.tax_amount,
            total: toPay.toFixed(2),
            payment_method: method,
            tax_pricing: "included",
            service_charge_amount: serviceOn ? detail.service_charge_amount : "0",
          })
        : null;
  // Same basis as the claim and amount_due_after_claim: the guest's method and service choice, not staff's.
  const claimNow = detail?.claim ? previewFor(detail, detail.claim.method) : null;
  const claimService = Boolean(detail?.claim?.service_included);
  const due = detail ? amountDueText(detail.amount_due_after_claim, detail.currency) : null;
  const ref = method === "cash" ? "" : reference.trim();
  const reusedWarnings = detail
    ? [
        ...(detail.reused_reference_bill_no !== null
          ? [`Reference ${detail.claim?.reference ?? ""} was already used on ${billNo(detail.reused_reference_bill_no)}.`]
          : []),
        ...(detail.reused_reference_open_bill_no !== null
          ? [`The same reference is claimed on open ${billNo(detail.reused_reference_open_bill_no)}.`]
          : []),
      ]
    : [];
  const needsAck = reusedWarnings.length > 0 || refusedReference;
  const serviceChange = payable ? serviceChangeKey(detail, serviceOn) : null;
  const serviceAcked = serviceChange === serviceAckKey;
  const sheetTitle = detail
    ? `${detail.pickup_label ? `Pickup ${pickupText(detail)}` : detail.table_label ? `Table ${detail.table_label}` : "Bill"} · ${billNo(detail.bill_no)}`
    : "Bill";

  return (
    <>
      <Sheet
        open={billId !== null}
        onClose={onClose}
        title={sheetTitle}
        footer={
          payable && (
            <Button
              className="w-full"
              onClick={settle}
              disabled={busy || !selected || (needsAck && !acknowledged) || (serviceChange !== null && !serviceAcked)}
            >
              {busy ? "Saving…" : "Confirm received"}
            </Button>
          )
        }
      >
        {notice && (
          <p role="alert" className="rounded-[5px] bg-danger-bg p-3 text-sm font-semibold text-danger-fg">
            {notice}
          </p>
        )}
        {error && (
          <p role="alert" className="text-sm text-danger-fg">
            {error}
          </p>
        )}
        {!detail ? (
          !error && <p className="text-sm text-ink-muted">Loading…</p>
        ) : (
          <>
            {payable && (
              <div className="space-y-1 rounded-xl border border-line bg-paper-2 p-4 text-center">
                <p className="text-lg font-semibold text-ink">{sheetTitle}</p>
                <p className="narrow text-[40px] text-ink">
                  {selected ? formatPrice(toPay, detail.currency) : "No tax rate configured"}
                </p>
                <p className="text-lg text-ink">
                  {paymentLabel(method)}
                  {ref && <span> · ref {ref}</span>}
                </p>
              </div>
            )}

            {payable && detail.claim && (
              <p className="text-sm font-semibold text-ink">Guest claims: {claimSummary(detail.claim)}</p>
            )}

            {payable && NEEDS_REFERENCE.has(method) && selected && (
              <p className="text-sm font-semibold text-ink">
                Check your JazzCash / bank app for ref {ref || "…"} and {formatPrice(toPay, detail.currency)} before
                confirming.
              </p>
            )}

            {payable && detail.claim && due && (
              <p className="rounded-[5px] bg-danger-bg p-3 text-sm font-semibold text-danger-fg">
                Guest sent {formatPrice(Number(detail.claim.total), detail.currency)} · bill is now{" "}
                {claimNow ? formatPrice(withService(claimNow.total, claimService), detail.currency) : "—"}
                {hasService && (claimService ? " with service" : " without service")} · {due}
              </p>
            )}

            {payable && needsAck && (
              <div className="space-y-2 rounded-[5px] bg-danger-bg p-3 text-sm text-danger-fg">
                {reusedWarnings.map((w) => (
                  <p key={w} className="font-semibold">
                    {w}
                  </p>
                ))}
                <label className="flex min-h-11 items-center gap-3 font-semibold">
                  <input
                    type="checkbox"
                    checked={acknowledged}
                    onChange={(e) => setAcknowledged(e.target.checked)}
                    className="h-5 w-5 shrink-0 accent-terracotta"
                  />
                  I&apos;ve checked — confirm anyway
                </label>
              </div>
            )}

            <ul className="space-y-3">
              {detail.orders.map((o) => (
                <li key={o.order_id} className="space-y-1 rounded-xl border border-line p-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-ink">{o.device_label}</span>
                      {o.joined_late && (
                        <span className="chip chip-contains">
                          <span aria-hidden="true">⚠</span>Joined late
                        </span>
                      )}
                      <span className="text-xs text-ink-muted">{localDateTime(o.placed_at, detail.restaurant_timezone)}</span>
                    </span>
                    {detail.status === "open" && !o.voided && (o.status === "placed" || o.status === "bumped") && (
                      <Button variant="outline" aria-label={`Void ${o.device_label} order`} onClick={() => openVoid(o)}>
                        Void
                      </Button>
                    )}
                  </div>
                  {o.voided && <p className="text-xs font-semibold text-danger-fg">Voided: {o.void_reason ?? "—"}</p>}
                  <ul className={o.voided ? "text-ink-muted line-through" : "text-ink"}>
                    {o.lines.map((l, i) => (
                      <li key={i} className="flex justify-between gap-3">
                        <span>
                          {l.quantity} × {l.name}
                          {l.option_label && <span className="text-ink-muted"> — {l.option_label}</span>}
                          {(l.choices ?? []).length > 0 && (
                            <span className="block text-xs text-ink-muted">
                              {l.choices!.map((c) => choiceLine(c, (n) => formatPrice(n, detail.currency))).join(", ")}
                            </span>
                          )}
                        </span>
                        <span className="text-ink-muted">{formatPrice(Number(l.line_total), detail.currency)}</span>
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
            {includedRows ? (
              <div className="space-y-1 text-sm text-ink">
                {includedRows.map((r, i) => (
                  <p key={r.label} className={`flex justify-between ${i === 0 || i === includedRows.length - 1 ? "font-semibold" : ""}`}>
                    <span>{r.label}</span>
                    <span>{r.amount}</span>
                  </p>
                ))}
              </div>
            ) : (
              <p className="flex justify-between text-sm font-semibold text-ink">
                <span>Subtotal</span>
                <span>{formatPrice(Number(detail.subtotal), detail.currency)}</span>
              </p>
            )}

            {payable && hasService && (
              <button
                type="button"
                role="switch"
                aria-checked={serviceOn}
                onClick={() => {
                  touched.current = true;
                  setServiceOn(!serviceOn);
                }}
                className="flex w-full items-center justify-between gap-3 rounded-xl border border-line p-3 text-left text-sm text-ink"
              >
                <span>
                  <span className="block font-semibold">
                    Optional service ({ratePercent(detail.service_charge_rate)}%):{" "}
                    {formatPrice(Number(detail.service_charge_amount), detail.currency)}
                  </span>
                  <span className="block text-xs text-ink-muted">
                    {serviceOn ? "Included in the total" : "Not included"} · all of it goes to staff
                  </span>
                </span>
                <span
                  aria-hidden="true"
                  className={`flex h-6 w-11 shrink-0 items-center rounded-full p-0.5 transition-colors ${serviceOn ? "justify-end bg-terracotta" : "justify-start bg-field"}`}
                >
                  <span className="h-5 w-5 rounded-full bg-paper" />
                </span>
              </button>
            )}

            {serviceChange !== null && (
              <label className="flex min-h-11 items-center gap-3 rounded-[5px] bg-danger-bg p-3 text-sm font-semibold text-danger-fg">
                <input
                  type="checkbox"
                  checked={serviceAcked}
                  onChange={(e) => setServiceAckKey(e.target.checked ? serviceChange : null)}
                  className="h-5 w-5 shrink-0 accent-terracotta"
                />
                The guest chose {detail.claim?.service_included ? "to add" : "not to add"} the optional service — confirm
                the change
              </label>
            )}

            {detail.status === "cancelled" && (
              <div className="space-y-1 text-sm">
                <p className="text-ink-muted">
                  Cancelled: {detail.cancel_reason ?? "—"}
                  {detail.cancelled_by_name && ` · by ${detail.cancelled_by_name}`}
                  {detail.cancelled_at && ` · ${localDateTime(detail.cancelled_at, detail.restaurant_timezone)}`}
                </p>
                {detail.claim && <p className="font-semibold text-danger-fg">{claimWarning(detail.claim, detail.currency)}</p>}
              </div>
            )}
            {detail.status === "settled" ? (
              <p className="text-sm text-ink-muted">
                This bill is already settled{detail.settled_by_name && ` by ${detail.settled_by_name}`}.{" "}
                <Link href={printHref(detail.id)} className="font-semibold text-terracotta underline">
                  Open sample bill
                </Link>
              </p>
            ) : payable ? (
              <>
                <fieldset>
                  <legend className="text-sm font-semibold text-ink">Payment method</legend>
                  {/* Only the methods this venue takes (UK and Dubai: cash and card). */}
                  {PAYMENT_METHODS.filter((m) => detail.methods.some((p) => p.method === m.value)).map((m) => {
                    const p = previewFor(detail, m.value);
                    return (
                      <label key={m.value} className="flex min-h-11 items-center justify-between gap-2 text-sm text-ink">
                        <span className="flex items-center gap-3">
                          <input
                            type="radio"
                            name="payment_method"
                            value={m.value}
                            checked={method === m.value}
                            onChange={() => {
                              touched.current = true;
                              setMethod(m.value);
                              setNotice(null);
                            }}
                            className="h-5 w-5 shrink-0 accent-terracotta"
                          />
                          {m.label}
                          {p && (
                            <span className="text-xs text-ink-muted">
                              {p.tax_included ? `VAT ${ratePercent(p.tax_rate)}% incl.` : `tax ${ratePercent(p.tax_rate)}%`}
                            </span>
                          )}
                        </span>
                        <span className="font-semibold">{p ? formatPrice(withService(p.total, serviceOn), detail.currency) : "—"}</span>
                      </label>
                    );
                  })}
                </fieldset>

                {method !== "cash" && (
                  <label className="block space-y-1 text-sm text-ink">
                    <span>Reference{NEEDS_REFERENCE.has(method) ? "" : " (optional)"}</span>
                    <input
                      type="text"
                      value={reference}
                      maxLength={64}
                      onChange={(e) => {
                        touched.current = true;
                        setReference(e.target.value);
                        setRefusedReference(false);
                        setAcknowledged(false);
                      }}
                      className="field"
                    />
                  </label>
                )}
              </>
            ) : null}
          </>
        )}
      </Sheet>

      <Sheet open={voidTarget !== null} onClose={() => setVoidTarget(null)} title={voidTarget ? `Void ${voidTarget.device_label} order` : "Void order"}>
        <label className="block space-y-1 text-sm text-ink">
          <span>Reason</span>
          <select
            value={voidChoice}
            onChange={(e) => {
              setVoidChoice(e.target.value as (typeof VOID_REASONS)[number]);
              setVoidClaim(null);
            }}
            className="field"
          >
            {VOID_REASONS.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </label>
        {voidChoice === "Other" && (
          <label className="block space-y-1 text-sm text-ink">
            <span>Describe the reason</span>
            <input
              type="text"
              value={voidOther}
              maxLength={200}
              onChange={(e) => setVoidOther(e.target.value)}
              className="field"
            />
          </label>
        )}
        {voidError && (
          <p role="alert" className="text-sm text-danger-fg">
            {voidError}
          </p>
        )}
        {voidClaim ? (
          <div className="space-y-2">
            <p role="alert" className="rounded-[5px] bg-danger-bg p-3 text-sm font-semibold text-danger-fg">
              {voidClaim}
            </p>
            <Button variant="danger" className="w-full" disabled={voidBusy} onClick={() => void sendVoid(true)}>
              Void and cancel bill
            </Button>
          </div>
        ) : (
          <Button variant="danger" className="w-full" disabled={voidBusy} onClick={() => void sendVoid(false)}>
            {voidBusy ? "Voiding…" : "Void order"}
          </Button>
        )}
      </Sheet>
    </>
  );
}
