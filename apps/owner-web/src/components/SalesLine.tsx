import React from "react";
import { formatPrice } from "ui";
import { compareText, type TodaySales } from "../lib/today";

/** Today's paid total and how it compares with a usual day: the same words on Today and on Sales. */
export function SalesLine({ sales, currency, children }: { sales: TodaySales; currency: string; children?: React.ReactNode }) {
  const money = (n: number) => formatPrice(n, currency);
  const [, unit, figure] = /^(\D*)(.*)$/.exec(money(Number(sales.paid_total)))!;
  const compare = compareText(Number(sales.paid_total), sales.usual, sales.weekday, money);
  return (
    <>
      <div className="flex flex-wrap items-baseline gap-x-3.5 gap-y-1">
        <span className="narrow text-[40px] leading-none">
          <span className="text-[22px]">{unit}</span>
          {figure}
        </span>
        <span className={`text-[17px] font-semibold ${compare.ahead ? "text-good" : ""}`}>{compare.text}</span>
        {children}
      </div>
      {sales.bills.length === 0 && <p className="text-ink-muted">No bills paid yet today</p>}
    </>
  );
}
