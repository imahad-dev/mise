"use client";

import React from "react";
import { formatPrice } from "ui";
import type { FloorTile } from "../lib/floor";
import { barScale, newlyPaid, tileColour, wallOrder, type PaidBill, type TodaySales } from "../lib/today";

const MOVE = { duration: 600, easing: "cubic-bezier(.2,.8,.2,1)" };

/** Tonight's sales, one brick per paid bill, then what is still on the tables (`tiles` null: unknown). */
export function BrickBar({ sales, tiles, currency }: { sales: TodaySales; tiles: FloorTile[] | null; currency: string }) {
  const money = (n: number) => formatPrice(n, currency);

  const onTables = wallOrder(tiles ?? []).filter((t) => Number(t.running_total) > 0);
  const paid = Number(sales.paid_total);
  const waiting = onTables.reduce((sum, t) => sum + Number(t.running_total), 0);
  const usualClose = Number(sales.usual?.full_day ?? 0);
  const usualNow = Number(sales.usual?.by_now ?? 0);
  const scale = barScale(paid, waiting, usualClose);
  const pct = (amount: number) => `${((amount / scale) * 100).toFixed(3)}%`;

  const description =
    `${money(paid)} paid on ${sales.bills.length} ${sales.bills.length === 1 ? "bill" : "bills"}.` +
    (tiles ? ` ${money(waiting)} still on the tables.` : "") +
    (sales.usual ? ` A usual ${sales.weekday} has ${money(usualNow)} by now and ${money(usualClose)} by closing.` : "");

  // Late in the evening the two markers meet: keep both posts, name only the close.
  const nameNow = (usualClose - usualNow) / scale >= 0.2;
  // In flow, so the names push each other along instead of overlapping, and never leave the bar.
  const name = "min-w-max text-right";
  // Hides its own post where a name had to move over it.
  const words = "relative inline-block bg-paper pr-2";

  return (
    <div role="img" aria-label={description}>
      <Flights bills={sales.bills} />
      {sales.usual && (
        <div aria-hidden="true" className="relative flex h-7 text-[13px] font-semibold leading-5">
          <span style={{ left: pct(usualNow) }} className="absolute inset-y-0 border-l-2 border-ink" />
          <span style={{ left: pct(usualClose) }} className="absolute inset-y-0 border-l-2 border-dashed border-ink-muted" />
          {nameNow && (
            <span style={{ flexBasis: pct(usualNow) }} className={name}>
              <span className={words}>
                Usual <span className="hidden lg:inline">{sales.weekday} </span>by now
              </span>
            </span>
          )}
          <span style={{ flexBasis: pct(nameNow ? usualClose - usualNow : usualClose) }} className={`${name} text-ink-muted`}>
            <span className={words}>
              Usual close<span className="hidden lg:inline">, {money(usualClose)}</span>
            </span>
          </span>
        </div>
      )}
      <div aria-hidden="true" className="flex h-11 overflow-hidden rounded-md bg-paper-2 sm:h-[58px]">
        {sales.bills.map((b) => (
          <Brick key={b.id} bill={b.id} label={b.label} width={pct(Number(b.amount))} colour="bg-terracotta text-cream" />
        ))}
        {onTables.map((t) => (
          <Brick key={t.table_id} label={t.label} width={pct(Number(t.running_total))} colour={tileColour(t)} />
        ))}
      </div>
    </div>
  );
}

/**
 * The white joint is at most a quarter of the brick, so the smallest bill still shows. A name that
 * does not fit beside the full-height `before` strip wraps to a second line, which is cut off.
 */
function Brick({ bill, label, width, colour }: { bill?: string; label: string | null; width: string; colour: string }) {
  return (
    <div
      data-testid="brick"
      data-bill={bill}
      style={{ width }}
      className={`relative flex shrink-0 flex-wrap content-start items-center justify-center overflow-hidden before:h-full after:absolute after:inset-y-0 after:right-0 after:w-[min(2px,25%)] after:bg-paper ${colour}`}
    >
      <span className="narrow hidden whitespace-nowrap px-0.5 text-base sm:block">{label}</span>
    </div>
  );
}

interface Flight {
  id: string;
  label: string;
  from: DOMRect;
}

/**
 * A bill paid while we watch: a copy of its table's tile travels to its brick. A class, because only
 * getSnapshotBeforeUpdate sees where the tile was: on a phone it moves in the same render.
 */
class Flights extends React.Component<{ bills: PaidBill[] }> {
  getSnapshotBeforeUpdate(before: { bills: PaidBill[] }): Flight[] {
    const fresh = newlyPaid(new Set(before.bills.map((b) => b.id)), this.props.bills);
    if (!fresh.length || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return [];
    const tiles = [...document.querySelectorAll<HTMLElement>("[data-table]")];
    return this.props.bills.flatMap(({ id, label }) => {
      if (!label || !fresh.includes(id)) return [];
      // Today also holds a hidden phone or desktop copy of each table, which has no width.
      const from = tiles.filter((el) => el.dataset.table === label).map((el) => el.getBoundingClientRect()).find((r) => r.width > 0);
      return from ? [{ id, label, from }] : [];
    });
  }

  componentDidUpdate(_props: unknown, _state: unknown, flights: Flight[]) {
    for (const { id, label, from } of flights) {
      const brick = document.querySelector<HTMLElement>(`[data-bill="${id}"]`);
      if (!brick) continue;
      const to = brick.getBoundingClientRect();
      const name = brick.firstElementChild!.getBoundingClientRect();
      const named = name.width > 0 && name.bottom <= to.bottom;
      const copy = document.createElement("div");
      copy.dataset.flight = "";
      copy.setAttribute("aria-hidden", "true");
      copy.textContent = label;
      copy.className =
        "narrow pointer-events-none fixed z-50 grid place-items-center overflow-hidden whitespace-nowrap rounded bg-terracotta text-cream";
      document.body.append(copy); // outside the wall and the bar, which would both cut it off
      const box = (r: DOMRect) => ({ left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
      const move = copy.animate(
        [
          { ...box(from), fontSize: "42px" },
          { ...box(to), fontSize: "16px", ...(named ? {} : { color: "transparent" }) },
        ],
        { ...MOVE, fill: "forwards" },
      );
      move.onfinish = move.oncancel = () => copy.remove();
      brick.animate([{ opacity: 0 }, { opacity: 0 }], MOVE); // the place it lands in stays empty until then
    }
  }

  render() {
    return null;
  }
}
