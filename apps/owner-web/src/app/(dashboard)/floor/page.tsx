"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Card, PageHeader } from "ui";
import { useVenue } from "../../../lib/venue";
import { useFloorActions } from "../../../hooks/use-floor-actions";
import { useSse } from "../../../hooks/use-sse";
import { apiError } from "../../../lib/bill";
import { FloorNotices } from "../../../components/FloorNotices";
import { PayForwardTile } from "../../../components/PayForwardTile";
import { TableTile } from "../../../components/TableTile";
import { elapsed, isStale, type FloorResponse, type FloorTile } from "../../../lib/floor";
import { minutesText, wallOrder, type TileAction } from "../../../lib/today";

interface Loaded {
  floor: FloorResponse;
  loadedAt: number;
}

export default function FloorPage() {
  const router = useRouter();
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
  const tiles = data ? wallOrder(data.floor.tiles) : [];
  const busy = actions.busy !== null;

  const onAction = (action: TileAction, t: FloorTile) => {
    if (action === "open") void actions.openTable(t);
    else if (action === "approve") void actions.answerOrder(t, "approve");
    else if (action === "done") void actions.resolve(t);
    else if (action === "clear") void actions.clear(t);
    else router.push(`/bills?bill=${t.bill_id}`);
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Floor" subtitle="Every table. Red needs someone now, amber soon." />

      {data && isStale(now - data.loadedAt) && (
        <p role="status" className="rounded-[5px] bg-warn-bg p-3 font-semibold text-warn-fg">
          Not updating. Last updated {new Date(data.loadedAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
        </p>
      )}
      {error && !data && (
        <p role="alert" className="rounded-[5px] bg-danger-bg p-3 text-danger-fg">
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
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(210px,1fr))] gap-[3px] overflow-hidden rounded-lg">
          {tiles.map((t) => (
            <li key={t.table_id}>
              <TableTile
                tile={t}
                currency={currency}
                wait={data && t.since ? minutesText(elapsed(t.since, data.floor.server_time, now, data.loadedAt)) : null}
                busy={busy}
                onAction={onAction}
              >
                {(t.state === "approval_needed" || (t.bill_id ? t.state !== "paying" : t.sitting_open)) && (
                  <div className="mt-2 flex flex-wrap items-center gap-x-4">
                    {t.state === "approval_needed" && (
                      <button
                        type="button"
                        aria-label={`Not now, ${t.label}`}
                        disabled={busy}
                        onClick={() => actions.answerOrder(t, "decline")}
                        className="btn-quiet text-inherit"
                      >
                        Not now
                      </button>
                    )}
                    {t.bill_id && t.state !== "paying" && (
                      <Link href={`/bills?bill=${t.bill_id}`} aria-label={`Open bill, ${t.label}`} className="btn-quiet text-inherit">
                        Open bill
                      </Link>
                    )}
                    {t.sitting_open && !t.bill_id && (
                      <button
                        type="button"
                        aria-label={`Close table, ${t.label}`}
                        disabled={busy}
                        onClick={() => actions.closeTable(t)}
                        className="btn-quiet text-inherit"
                      >
                        Close table
                      </button>
                    )}
                  </div>
                )}
              </TableTile>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
