"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Button, Card, PageHeader, formatPrice } from "ui";
import { useVenue } from "../../../lib/venue";
import { useFloorActions } from "../../../hooks/use-floor-actions";
import { useSse } from "../../../hooks/use-sse";
import { apiError } from "../../../lib/bill";
import { FloorNotices } from "../../../components/FloorNotices";
import { PayForwardTile } from "../../../components/PayForwardTile";
import {
  elapsed,
  formatElapsed,
  isStale,
  levelClass,
  levelText,
  orderSummary,
  sortTiles,
  stateIcon,
  stateLabel,
  type FloorResponse,
  waitingText,
  type FloorTile,
} from "../../../lib/floor";

interface Loaded {
  floor: FloorResponse;
  loadedAt: number;
}

export default function FloorPage() {
  const { venue } = useVenue();
  const slug = venue?.slug;
  const [now, setNow] = useState(() => Date.now());

  const fetchFloor = useCallback(async (): Promise<Loaded> => {
    const res = await fetch(`/api/restaurants/${slug}/floor`);
    if (!res.ok) throw new Error(await apiError(res));
    return { floor: (await res.json()) as FloorResponse, loadedAt: Date.now() };
  }, [slug]);

  // useSse reloads on every kitchen-stream message (calls, clears, orders, bills) and drops stale responses.
  const { data, error, refetch } = useSse<Loaded>({
    url: slug ? `/api/restaurants/${slug}/kitchen/stream` : null,
    enabled: Boolean(slug),
    fetchState: fetchFloor,
  });

  useEffect(() => {
    if (!slug) return;
    const reload = setInterval(() => void refetch(), 30_000);
    return () => clearInterval(reload);
  }, [slug, refetch]);

  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, []);

  const actions = useFloorActions(slug, refetch);
  const currency = venue?.currency ?? "PKR";
  const tiles = data ? sortTiles(data.floor.tiles) : [];
  const ageMs = data ? now - data.loadedAt : 0;

  const timer = (t: FloorTile) =>
    data && t.since ? formatElapsed(elapsed(t.since, data.floor.server_time, now, data.loadedAt)) : null;

  return (
    <div className="space-y-6">
      <PageHeader title="Floor" subtitle="Every table at a glance. Red first, then amber." />

      {data && isStale(ageMs) && (
        <p role="status" className="rounded-xl border border-warn-fg bg-warn-bg p-3 text-xs font-semibold text-warn-fg">
          Reconnecting — last updated over 45 s ago
          <span aria-hidden="true"> ({Math.round(ageMs / 1000)} s)</span>
        </p>
      )}
      {error && !data && (
        <p role="alert" className="rounded-xl border border-danger-fg bg-danger-bg p-3 text-xs text-danger-fg">
          {error.message}
        </p>
      )}
      <FloorNotices actions={actions} tiles={tiles} />

      <PayForwardTile
        slug={slug}
        balance={data ? data.floor.pay_forward_balance : null}
        onChanged={() => void refetch()}
      />

      {data && tiles.length === 0 ? (
        <Card className="p-12 text-center text-sm text-ink-muted">No tables yet. Add them under Tables &amp; QR.</Card>
      ) : (
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {tiles.map((t) => {
            const level = levelText(t.level);
            const time = timer(t);
            return (
              <li key={t.table_id}>
                <Card className={`flex h-full flex-col gap-2 p-4 ${levelClass(t.level)}`}>
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-serif text-2xl font-bold">{t.label}</span>
                    {level && <span className="text-xs font-semibold uppercase tracking-wider">{level}</span>}
                  </div>
                  {t.waiting_for_open ? (
                    <p>
                      <span className="chip chip-unverified motion-safe:animate-pulse">{waitingText(time)}</span>
                    </p>
                  ) : (
                    <p className="flex items-center gap-2 text-sm font-semibold">
                      <span aria-hidden="true">{stateIcon(t.state)}</span>
                      {stateLabel(t.state)}
                      {time && <span className="ml-auto font-mono tabular-nums">{time}</span>}
                    </p>
                  )}
                  {t.state === "approval_needed" && t.pending_order_items !== null && t.pending_order_total !== null && (
                    <p className="text-sm">
                      {orderSummary(t.pending_order_items, formatPrice(Number(t.pending_order_total), currency))}
                    </p>
                  )}
                  {t.reason_label && <p className="text-sm">{t.reason_label}</p>}
                  {t.running_total !== null && (
                    <p className="text-sm">{formatPrice(Number(t.running_total), currency)}</p>
                  )}
                  <div className="mt-auto flex flex-wrap gap-2 pt-1">
                    {!t.sitting_open && (t.state === "free" || t.waiting_for_open) && (
                      <Button
                        aria-label={`Open table, ${t.label}`}
                        className="w-full text-base"
                        disabled={actions.busy !== null}
                        onClick={() => actions.openTable(t)}
                      >
                        Open table
                      </Button>
                    )}
                    {t.state === "approval_needed" && (
                      <>
                        <Button
                          aria-label={`Approve, ${t.label}`}
                          disabled={actions.busy !== null}
                          onClick={() => actions.answerOrder(t, "approve")}
                        >
                          Approve
                        </Button>
                        <Button
                          variant="outline"
                          aria-label={`Not now, ${t.label}`}
                          disabled={actions.busy !== null}
                          onClick={() => actions.answerOrder(t, "decline")}
                        >
                          Not now
                        </Button>
                      </>
                    )}
                    {t.state === "called" && t.call_id && (
                      <Button
                        aria-label={`Done, ${t.label}`}
                        disabled={actions.busy !== null}
                        onClick={() => actions.resolve(t)}
                      >
                        Done
                      </Button>
                    )}
                    {t.state === "needs_clearing" && (
                      <Button
                        aria-label={`Mark cleared, ${t.label}`}
                        disabled={actions.busy !== null}
                        onClick={() => actions.clear(t)}
                      >
                        Mark cleared
                      </Button>
                    )}
                    {t.bill_id && (
                      <Link href={`/bills?bill=${t.bill_id}`} aria-label={`Open bill, ${t.label}`} className="btn-ghost">
                        Open bill
                      </Link>
                    )}
                    {t.sitting_open && (
                      <Button
                        variant="outline"
                        aria-label={`Close table, ${t.label}`}
                        aria-describedby={t.bill_id ? `close-hint-${t.table_id}` : undefined}
                        disabled={actions.busy !== null || t.bill_id !== null}
                        onClick={() => actions.closeTable(t)}
                      >
                        Close table
                      </Button>
                    )}
                    {t.sitting_open && t.bill_id && (
                      <p id={`close-hint-${t.table_id}`} className="w-full text-xs">
                        Settle the bill first
                      </p>
                    )}
                  </div>
                </Card>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
