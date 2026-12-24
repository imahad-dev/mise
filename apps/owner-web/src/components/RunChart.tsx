"use client";

import React from "react";
import { formatPrice } from "ui";
import { useWidth } from "../hooks/use-width";
import { paidWords, type TodaySales } from "../lib/today";

type Point = [hour: number, total: number];

/** Running totals as [hour, money] points, from the first hour with money on either side. */
export function runPoints({ hourly, usual, minute }: { hourly: string[]; usual: string[] | null; minute: number }) {
  const first = (h: string[]) => h.findIndex((v) => Number(v) > 0);
  const starts = [first(hourly), usual ? first(usual) : -1].filter((h) => h >= 0);
  if (!starts.length) return { from: 0, to: 24, max: 0, today: [] as Point[], usual: [] as Point[] };
  const from = Math.min(...starts);
  // The usual line stops once its day has no more to add.
  const usualEnd = usual ? usual.findIndex((v) => Number(v) === Number(usual[23])) + 1 : 0;
  const to = Math.max(hourly.length, usualEnd);
  const line = (h: string[], end: number): Point[] => [
    [from, 0],
    ...h.slice(from, end).map((v, i): Point => [from + i + 1, Number(v)]),
  ];
  const now = hourly.length - 1 + minute / 60;
  // Before the first usual hour there is nothing of today to draw yet.
  const today = now < from ? [] : [...line(hourly, hourly.length - 1), [now, Number(hourly.at(-1))] as Point];
  const past = usual ? line(usual, to) : [];
  return { from, to, max: Math.max(0, ...today.map((p) => p[1]), ...past.map((p) => p[1])), today, usual: past };
}

/** Zero and two or three round amounts, the last at or above `max`. */
export function moneyTicks(max: number): number[] {
  const size = 10 ** Math.floor(Math.log10(max / 3));
  const step = [1, 2, 5, 10].map((m) => m * size).find((s) => s * 3 >= max)!;
  return Array.from({ length: Math.ceil(max / step) + 1 }, (_, i) => i * step);
}

const LEFT = 44; // room for the amounts
const RIGHT = 8;
const TOP = 28; // room for a name above the highest point
const hourText = (h: number) => `${h % 12 || 12} ${h % 24 < 12 ? "am" : "pm"}`;
const short = new Intl.NumberFormat("en", { notation: "compact" });
/** A white edge keeps a name readable where a line runs behind it. */
const NAME = "stroke-paper stroke-4 [paint-order:stroke]";

/** Today's money against a usual day: two lines, named where they end. */
export function RunChart({ sales, currency }: { sales: TodaySales; currency: string }) {
  const { frame, width } = useWidth(1100);
  const minute = Number(new Intl.DateTimeFormat("en-GB", { minute: "2-digit", timeZone: sales.timezone }).format(new Date(sales.server_time)));
  const { from, to, max, today, usual } = runPoints({ hourly: sales.hourly, usual: sales.usual?.hourly ?? null, minute });
  // Nothing to draw yet, as the sales line above says; the frame stays, so it is measured by then.
  if (!max) return <div ref={frame} />;

  const narrow = width < 600;
  const height = narrow ? 216 : 276;
  const right = width - RIGHT;
  const ticks = moneyTicks(max);
  const x = (h: number) => LEFT + ((h - from) / (to - from)) * (right - LEFT);
  const y = (v: number) => TOP + (1 - v / ticks.at(-1)!) * (height - TOP);
  const path = (points: Point[]) => points.map(([h, v], i) => `${i ? "L" : "M"}${x(h).toFixed(1)} ${y(v).toFixed(1)}`).join(" ");
  const step = Math.max(1, Math.ceil((to - from) / (narrow ? 4 : 8)));
  const hours = Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => from + i * step);
  const money = (n: number) => formatPrice(n, currency);

  const end = today.at(-1);
  const ahead = !sales.usual || Number(sales.paid_total) >= Number(sales.usual.by_now);
  const late = Boolean(end && x(end[0]) > right - 150);
  // A name set below its point must not reach the hours under the axis.
  const clear = (v: number, drop: number) => y(v) + drop + 4 <= height;
  // Each name sits on the side its line does not use: a total never falls.
  const todayName = end && (
    ahead && x(end[0]) > LEFT + 60
      ? { x: x(end[0]) - 12, y: y(end[1]) - 10, textAnchor: "end" as const }
      : ahead
        ? { x: x(end[0]) + 12, y: y(end[1]) - 10, textAnchor: "start" as const }
        : x(end[0]) + 60 > right
          ? { x: right, y: y(end[1]) + (clear(end[1], 24) ? 24 : -10), textAnchor: "end" as const }
          : { x: x(end[0]) + 12, y: y(end[1]) + (clear(end[1], 5) ? 5 : -10), textAnchor: "start" as const }
  );
  const usualEnd = usual.at(-1);
  // Above its line, unless today's name or line is already there.
  const usualBelow = Boolean(end && usualEnd && late && ahead && y(end[1]) - y(usualEnd[1]) < 20);

  return (
    <div ref={frame}>
      <svg
        viewBox={`0 0 ${width} ${height + 28}`}
        role="img"
        aria-label={`${money(Number(sales.paid_total))} paid so far today, ${paidWords(sales)}.${
          sales.usual ? ` A usual ${sales.weekday} has ${money(Number(sales.usual.by_now))} by now and ${money(Number(sales.usual.full_day))} by closing.` : ""
        }`}
        className="h-auto w-full"
      >
        {ticks.map((v) => (
          <React.Fragment key={v}>
            <line x1={LEFT} x2={right} y1={y(v)} y2={y(v)} className="stroke-line" />
            <text x={LEFT - 10} y={y(v) + 4} textAnchor="end" className="fill-ink-muted text-[13px]">
              {short.format(v)}
            </text>
          </React.Fragment>
        ))}
        {hours.map((h) => (
          <text key={h} x={x(h)} y={height + 22} textAnchor={h === to ? "end" : "middle"} className="fill-ink-muted text-[13px]">
            {hourText(h)}
          </text>
        ))}
        {end && <path d={`${path(today)} L${x(end[0]).toFixed(1)} ${y(0)} L${x(from)} ${y(0)} Z`} className="fill-paper-2" />}
        {usualEnd && <path d={path(usual)} fill="none" className="stroke-field" strokeWidth={2} strokeDasharray="2 6" strokeLinecap="round" />}
        {end && (
          <>
            <path d={path(today)} fill="none" className="stroke-terracotta" strokeWidth={4} strokeLinejoin="round" strokeLinecap="round" />
            <circle cx={x(end[0])} cy={y(end[1])} r={7} className="fill-terracotta" />
          </>
        )}
        {usualEnd && (
          <text x={right} y={y(usualEnd[1]) + (usualBelow ? 24 : -10)} textAnchor="end" className={`fill-ink-muted text-[13px] font-medium ${NAME}`}>
            Usual {sales.weekday}
          </text>
        )}
        {todayName && (
          <text {...todayName} className={`fill-terracotta text-[15px] font-semibold ${NAME}`}>
            Today
          </text>
        )}
      </svg>
    </div>
  );
}
