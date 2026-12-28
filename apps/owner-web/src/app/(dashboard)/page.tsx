"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { formatPrice } from "ui";
import { BillSheet } from "../../components/BillSheet";
import { BrickBar } from "../../components/BrickBar";
import { FloorNotices } from "../../components/FloorNotices";
import { SalesLine } from "../../components/SalesLine";
import { TableTile, TileButton, nameSize } from "../../components/TableTile";
import { useFloorActions } from "../../hooks/use-floor-actions";
import { useSse } from "../../hooks/use-sse";
import { isBillEvent } from "../../lib/bill";
import { elapsed, isStale, type FloorResponse, type FloorTile } from "../../lib/floor";
import { allergenWords, uncheckedAllergens } from "../../lib/kitchen";
import {
  clock, dayText, minutesText, needYou, paidWords, tileAction, tileColour, tileWords, wallOrder, type TileAction, type TodaySales,
} from "../../lib/today";
import { useVenue } from "../../lib/venue";

interface KitchenOrder {
  id: string;
  status: string;
  placed_at: string;
  table_label?: string | null;
  pickup_label?: string | null;
  pay_forward?: boolean;
  allergens_to_avoid: string[];
  items: { id: string; quantity: number; kitchen_name: string; option_label?: string | null; allergen_verified: boolean; matched_allergens: string[] }[];
}
interface Review {
  stars: number;
  comment: string | null;
  created_at: string;
  table_label: string | null;
}
/** What the tables never wait for. null: couldn't be loaded this time. "late": no answer yet. */
interface Side {
  slug: string | undefined;
  /** Grows with every answer, so the newer of two sides is known. */
  n: number;
  /** undefined: not for staff. */
  sales: TodaySales | null | "late" | undefined;
  kitchen: KitchenOrder[] | null | "late";
}
interface Loaded {
  /** null: couldn't be loaded. Only on the first load; later the page keeps the last room it had. */
  floor: FloorResponse | null;
  side: Side;
  loadedAt: number;
}

const KITCHEN_ROWS = 5;
const REVIEW_ROWS = 3;
const REVIEWS_RELOAD_MS = 30_000;
/** How long loaded tables wait for sales and kitchen, so that a table and its brick change together. */
const GRACE_MS = 1_000;
const REQUEST_LIMIT_MS = 15_000;

/** Runs one at a time; asked again meanwhile, it runs once more. Slow requests must not use up the browser's connections. */
function oneAtATime(run: () => Promise<void>): () => Promise<void> {
  let running: Promise<void> | null = null;
  let next: Promise<void> | null = null;
  const start = () => (running = run().finally(() => (running = null)));
  return () => {
    if (!running) return start();
    return (next ??= running.then(() => {
      next = null;
      return start();
    }));
  };
}

let answers = 0;

/** One venue's loads. `onLate` gets sales or kitchen that answered after their tables were shown. */
function todayLoader(slug: string | undefined, owner: boolean, roomShown: () => boolean, onLate: (side: Side) => void) {
  const part = async <T,>(path: string): Promise<T | null> => {
    try {
      const res = await fetch(`/api/restaurants/${slug}${path}`, { signal: AbortSignal.timeout(REQUEST_LIMIT_MS) });
      return res.ok ? ((await res.json()) as T) : null;
    } catch {
      return null;
    }
  };
  let side: Side = { slug, n: ++answers, sales: owner ? "late" : undefined, kitchen: "late" };
  const take = (got: Partial<Side>) => {
    side = { ...side, ...got, n: ++answers };
  };
  const askSales = oneAtATime(async () => take({ sales: await part<TodaySales>("/today") }));
  const askKitchen = oneAtATime(async () => take({ kitchen: (await part<{ orders: KitchenOrder[] }>("/kitchen/orders"))?.orders ?? null }));

  return async (): Promise<Loaded> => {
    let returned = false;
    const others = [...(owner ? [askSales()] : []), askKitchen()].map(async (asked) => {
      await asked;
      if (returned) onLate(side);
    });
    const floor = await part<FloorResponse>("/floor");
    const loadedAt = Date.now();
    await Promise.race([Promise.all(others), new Promise((done) => setTimeout(done, GRACE_MS))]);
    // A miss keeps the last room, with its bricks, until the stale bar speaks up.
    if (!floor && roomShown()) throw new Error("The floor did not load");
    returned = true;
    return { floor, side, loadedAt };
  };
}

export default function TodayPage() {
  const { venue } = useVenue();
  const slug = venue?.slug;
  const owner = venue?.role === "owner";
  const currency = venue?.currency ?? "PKR";
  const money = (n: number) => formatPrice(n, currency);
  const [now, setNow] = useState(() => Date.now());
  const [billId, setBillId] = useState<string | null>(null);
  const [billVersion, setBillVersion] = useState(0);

  const roomShown = useRef(false);
  const [late, setLate] = useState<Side | null>(null);
  const load = useMemo(() => todayLoader(slug, owner, () => roomShown.current, setLate), [slug, owner]);

  const { data, refetch } = useSse<Loaded>({
    url: slug ? `/api/restaurants/${slug}/kitchen/stream` : null,
    enabled: Boolean(slug),
    fetchState: load,
    onMessage: (e) => {
      if (isBillEvent(e.data)) setBillVersion((v) => v + 1);
    },
  });
  roomShown.current = Boolean(data?.floor);
  const actions = useFloorActions(slug, refetch);

  useEffect(() => {
    if (!slug) return;
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, [slug]);

  const onAction = (action: TileAction, t: FloorTile) => {
    if (action === "open") void actions.openTable(t);
    else if (action === "approve") void actions.answerOrder(t, "approve");
    else if (action === "done") void actions.resolve(t);
    else if (action === "clear") void actions.clear(t);
    else setBillId(t.bill_id);
  };

  if (!data) return <Loading sales={venue?.role !== "staff"} />;

  const { floor } = data;
  const side = late && late.slug === slug && late.n > data.side.n ? late : data.side;
  const sales = side.sales === "late" ? undefined : side.sales;
  const kitchen = side.kitchen;
  const tiles = wallOrder(floor?.tiles ?? []);
  const need = needYou(tiles);
  const others = tiles.filter((t) => t.level === "none");
  const busyTables = tiles.filter((t) => t.state !== "free" && t.state !== "needs_clearing").length;
  const onTables = tiles.reduce((sum, t) => sum + Number(t.running_total ?? 0), 0);
  const serverTime = floor?.server_time ?? sales?.server_time ?? new Date(data.loadedAt).toISOString();
  const clientNow = Math.max(now, data.loadedAt); // the one-second tick can be behind a fresh load
  const timezone = sales?.timezone ?? floor?.timezone;
  const serverNow = Date.parse(serverTime) + (clientNow - data.loadedAt);
  const wait = (t: FloorTile) => (t.since ? minutesText(elapsed(t.since, serverTime, clientNow, data.loadedAt)) : null);
  const cooking = kitchen === "late" ? [] : (kitchen?.filter((o) => o.status === "placed") ?? []);
  const localDay = new Intl.DateTimeFormat("en-CA", { timeZone: timezone }).format(serverNow);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-baseline gap-x-3.5">
        <h1 className="text-[26px] leading-tight">{dayText(sales?.day ?? localDay)}</h1>
        <p className="text-ink-muted">
          {clock(serverNow, timezone)}
          {tiles.length > 0 && `, ${busyTables} of ${tiles.length} tables busy`}
        </p>
      </div>

      {isStale(now - data.loadedAt) && (
        <p role="status" className="rounded-[5px] bg-warn-bg p-3 font-semibold text-warn-fg">
          Not updating. Last updated {clock(Date.parse(serverTime), timezone)}
        </p>
      )}
      <FloorNotices actions={actions} tiles={tiles} />

      {side.sales === "late" && <SalesShape />}
      {sales === null && <p role="status">Couldn&apos;t load sales. Trying again.</p>}
      {sales && (
        <section aria-label="Sales today" className="space-y-1">
          <SalesLine sales={sales} currency={currency}>
            {floor && (
              <span className="text-ink-muted sm:ml-auto">
                <span className="narrow text-ink">{money(onTables)}</span> still on the tables
              </span>
            )}
          </SalesLine>
          <BrickBar key={`${slug}:${sales.day}`} sales={sales} tiles={floor && tiles} currency={currency} />
          <p className="pt-1 text-[13px] text-ink-muted">
            Money paid today, {paidWords(sales)}.
            {sales.includes_simulated && " Simulated data: some of these bills are demo bills, not real sales."}
          </p>
        </section>
      )}

      <div className="grid grid-cols-1 gap-8 xl:grid-cols-[minmax(0,1fr)_304px]">
        {!floor ? (
          <p role="status">Couldn&apos;t load the tables. Trying again.</p>
        ) : tiles.length === 0 ? (
          <p>
            {owner ? <Link href="/tables" className="btn-quiet">Add your tables</Link> : "No tables yet."}
          </p>
        ) : (
          <section aria-label="Tables">
            <ul className="hidden grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-[3px] overflow-hidden rounded-lg md:grid">
              {tiles.map((t) => (
                <li key={t.table_id}>
                  <TableTile tile={t} currency={currency} wait={wait(t)} busy={actions.busy !== null} onAction={onAction} nameHref="/floor" />
                </li>
              ))}
            </ul>
            <div className="space-y-5 md:hidden">
              {need.length > 0 && (
                <div>
                  <h2 className="mb-2 text-[19px]">{need.length === 1 ? "1 table needs you" : `${need.length} tables need you`}</h2>
                  <ul className="space-y-[3px] overflow-hidden rounded-lg">
                    {need.map((t) => (
                      <li key={t.table_id} data-table={t.label} className={`grid min-h-[76px] grid-cols-[64px_1fr_auto] items-center gap-3 p-3 ${tileColour(t)}`}>
                        <span className={`narrow wrap-anywhere leading-none ${nameSize(t.label, "text-4xl", "text-base")}`}>{t.label}</span>
                        <span className="leading-tight">
                          <b className="block">{tileWords(t)}</b>
                          {[
                            t.pending_order_total ?? t.running_total ? money(Number(t.pending_order_total ?? t.running_total)) : null,
                            wait(t),
                          ].filter(Boolean).join(", ")}
                        </span>
                        {tileAction(t) ? (
                          <TileButton tile={t} busy={actions.busy !== null} onAction={onAction} />
                        ) : (
                          <Link href={t.state === "ordered" ? "/kitchen" : "/floor"} className="btn-tile">
                            {t.state === "ordered" ? "Kitchen" : "Floor"}
                          </Link>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {others.length > 0 && (
                <div>
                  <h2 className="mb-2 text-[17px]">{need.length ? "The other tables" : "All tables"}</h2>
                  <ul className="grid grid-cols-4 gap-[3px] overflow-hidden rounded-lg">
                    {others.map((t) => (
                      <li key={t.table_id} data-table={t.label}>
                        <Link href="/floor" className={`block h-full min-h-[72px] p-2 text-[12.5px] leading-tight ${tileColour(t)}`}>
                          <span className={`narrow block wrap-anywhere ${nameSize(t.label, "text-[21px]", "text-[15px]")}`}>{t.label}</span>
                          {tileWords(t)}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </section>
        )}

        <aside className="grid grid-cols-1 content-start gap-6 md:grid-cols-2 md:gap-8 xl:grid-cols-1 xl:gap-6">
          <section>
            <h2 className="mb-1.5 text-[17px]">In the kitchen</h2>
            {kitchen === "late" ? (
              <p className="text-ink-muted">Loading…</p>
            ) : kitchen === null ? (
              <p className="text-ink-muted">Couldn&apos;t load the kitchen. Trying again.</p>
            ) : cooking.length === 0 ? (
              <p className="text-ink-muted">Nothing cooking right now.</p>
            ) : (
              <ul>
                {cooking.slice(0, KITCHEN_ROWS).map((o) => (
                  <li key={o.id} className="border-t border-line py-2.5">
                    <p className="flex justify-between font-semibold">
                      <span>{o.pay_forward ? "Shared chai" : (o.pickup_label ?? o.table_label ?? "Takeaway")}</span>
                      <span>{minutesText(Math.max(0, serverNow - Date.parse(o.placed_at)))}</span>
                    </p>
                    {o.allergens_to_avoid.length > 0 && (
                      <p className="font-semibold">Guest allergies: {allergenWords(o.allergens_to_avoid)}</p>
                    )}
                    <p className="text-ink-muted">
                      {o.items.map((i) => `${i.quantity} ${i.kitchen_name}${i.option_label ? ` (${i.option_label})` : ""}`).join(", ")}
                    </p>
                    {o.items.map((i) => {
                      const unchecked = uncheckedAllergens(i, o.allergens_to_avoid);
                      return (
                        <React.Fragment key={i.id}>
                          {i.matched_allergens.length > 0 && (
                            <p className="mt-1 rounded-[5px] bg-danger-bg px-2 py-1 font-semibold text-danger-fg">
                              {i.kitchen_name} contains {allergenWords(i.matched_allergens)}
                            </p>
                          )}
                          {unchecked.length > 0 && (
                            <p className="mt-1 rounded-[5px] bg-warn-bg px-2 py-1 font-semibold text-warn-fg">
                              {i.kitchen_name} not checked: may contain {allergenWords(unchecked)}
                            </p>
                          )}
                        </React.Fragment>
                      );
                    })}
                  </li>
                ))}
              </ul>
            )}
            {cooking.length > KITCHEN_ROWS && (
              <Link href="/kitchen" className="btn-quiet">
                {cooking.length - KITCHEN_ROWS} more
              </Link>
            )}
          </section>
          {owner && <NewestReviews key={slug} slug={slug!} />}
        </aside>
      </div>

      <BillSheet
        slug={slug}
        billId={billId}
        version={billVersion}
        onClose={() => setBillId(null)}
        onChanged={() => void refetch()}
        onSettled={() => {
          setBillId(null);
          void refetch(); // the new brick arrives with this load
        }}
      />
    </div>
  );
}

/** Plain shapes where everything will be, so nothing jumps. */
function Loading({ sales }: { sales: boolean }) {
  return (
    <div role="status" className="space-y-5">
      <span className="sr-only">Loading today</span>
      <div className="h-8 w-72 rounded-md bg-paper-2" />
      {sales && <SalesShape />}
      <div className="grid gap-8 xl:grid-cols-[minmax(0,1fr)_304px]">
        <div className="grid gap-[3px] overflow-hidden rounded-lg md:grid-cols-[repeat(auto-fill,minmax(200px,1fr))]">
          {Array.from({ length: 12 }, (_, i) => (
            <div key={i} className="h-[76px] bg-paper-2 md:h-[178px]" />
          ))}
        </div>
      </div>
    </div>
  );
}

function SalesShape() {
  return (
    <div className="space-y-1">
      <span className="sr-only">Loading sales</span>
      <div className="h-10 w-44 rounded-md bg-paper-2" />
      <div className="pt-7">
        <div className="h-11 rounded-md bg-paper-2 sm:h-[58px]" />
      </div>
      <div className="h-6" />
    </div>
  );
}

/** Loads by itself: a review never holds up the room. */
function NewestReviews({ slug }: { slug: string }) {
  const [reviews, setReviews] = useState<Review[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    const load = () =>
      fetch(`/api/restaurants/${slug}/reviews`)
        .then(async (res) => {
          if (!res.ok) throw new Error(String(res.status));
          const body = (await res.json()) as { reviews: Review[] };
          if (!live) return;
          setReviews(body.reviews.slice(0, REVIEW_ROWS));
          setFailed(false);
        })
        .catch(() => {
          if (live) setFailed(true);
        });
    void load();
    const timer = setInterval(load, REVIEWS_RELOAD_MS);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [slug, attempt]);

  return (
    <section>
      <h2 className="mb-1.5 text-[17px]">Newest reviews</h2>
      {failed && !reviews ? (
        <p>
          Couldn&apos;t load reviews.{" "}
          <button type="button" className="btn-quiet" onClick={() => setAttempt((n) => n + 1)}>
            Try again
          </button>
        </p>
      ) : reviews === null ? (
        <p className="text-ink-muted">Loading…</p>
      ) : reviews.length === 0 ? (
        <p className="text-ink-muted">No reviews yet. Guests can leave one after they pay.</p>
      ) : (
        <ul>
          {reviews.map((r) => (
            <li key={r.created_at} className="border-t border-line py-2.5">
              <p className="flex justify-between font-semibold">
                <span>{r.stars === 1 ? "1 star" : `${r.stars} stars`}</span>
                <span>{r.table_label}</span>
              </p>
              {r.comment && (
                <p dir="auto" className="line-clamp-2 wrap-anywhere text-ink-muted">
                  {r.comment}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
