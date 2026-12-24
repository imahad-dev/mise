"use client";

import React from "react";
import { useWidth } from "../hooks/use-width";
import {
  CLASS_COLORS, CLASS_WORDS, dishName, exVat, money, placeNames, quadrantLayout, type DailyBrief, type MenuClass,
} from "../lib/analytics";

const H = 380;
const PAD = 36;
/** As the chart has them: top left, top right, bottom left, bottom right. */
const GROUPS: MenuClass[] = ["puzzle", "star", "dog", "plowhorse"];

const Dot = ({ group }: { group: MenuClass }) => (
  <span aria-hidden="true" className={`mr-2 inline-block size-3 rounded-full bg-current ${CLASS_COLORS[group]}`} />
);

/** Every dish by how much it sells and what you keep on it; the same dishes in words below. */
export function MenuChart({ brief }: { brief: DailyBrief }) {
  const { frame, width: W } = useWidth(1100);
  const items = brief.menu_engineering;
  const { points, medianX, medianY } = quadrantLayout(items, brief.thresholds, W, H, PAD);
  const stacked = W < 350; // two names no longer fit side by side
  const vat = brief.prices_include_tax;
  const cash = (n: number) => money(n, brief.currency);

  return (
    <div className="space-y-6">
      <div ref={frame}>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Every dish by how many sold and what you keep on each. The tables below list the same dishes." className="h-auto w-full">
          <rect x={PAD} y={PAD} width={W - 2 * PAD} height={H - 2 * PAD} className="fill-paper-2" />
          <line x1={medianX} x2={medianX} y1={PAD} y2={H - PAD} className="stroke-field" strokeDasharray="4 4" />
          <line x1={PAD} x2={W - PAD} y1={medianY} y2={medianY} className="stroke-field" strokeDasharray="4 4" />
          {GROUPS.map((group, i) => {
            const x = i % 2 ? W - PAD : PAD;
            const words = CLASS_WORDS[group].split(/(?<=,) /);
            return (
              <text key={group} x={x} y={i < 2 ? PAD - (stacked ? 24 : 10) : H - PAD + 18} textAnchor={i % 2 ? "end" : "start"} className="fill-ink text-[13px] font-semibold">
                {stacked ? words.map((w, line) => <tspan key={w} x={x} dy={line * 15}>{w}</tspan>) : CLASS_WORDS[group]}
              </text>
            );
          })}
          {points.map((p) => (
            <circle key={`${p.item.item_id}:${p.item.option_id ?? ""}`} cx={p.x} cy={p.y} r={5} fill="currentColor" className={CLASS_COLORS[p.item.menu_class]} />
          ))}
          {placeNames(points, PAD, W - PAD).map((n) => (
            <text key={n.text} x={n.x} y={n.y} textAnchor={n.anchor} className="fill-ink stroke-paper-2 stroke-4 text-[12px] [paint-order:stroke]">
              {n.text}
            </text>
          ))}
          <text x={W / 2} y={H - 2} textAnchor="middle" className="fill-ink-muted text-[13px]">
            More sold →
          </text>
          <text x={14} y={H / 2} textAnchor="middle" transform={`rotate(-90 14 ${H / 2})`} className="fill-ink-muted text-[13px]">
            {exVat("You keep more", vat)} →
          </text>
        </svg>
      </div>
      <div className="grid gap-x-12 gap-y-6 xl:grid-cols-2">
        {GROUPS.map((group) => {
          const rows = items.filter((i) => i.menu_class === group);
          if (!rows.length) return null;
          return (
            <table key={group} aria-label={CLASS_WORDS[group]} className="h-fit w-full">
              <thead>
                <tr className="align-bottom text-[13px] text-ink-muted">
                  <th scope="col" className="py-2 pr-2 text-left text-[15px] font-semibold text-ink">
                    <Dot group={group} />
                    {CLASS_WORDS[group]}
                  </th>
                  <th scope="col" className="py-2 pl-2 text-right font-medium">Sold</th>
                  <th scope="col" className="py-2 pl-3 text-right font-medium">{exVat("Sales", vat)}</th>
                  <th scope="col" className="py-2 pl-3 text-right font-medium">{exVat("You keep on each", vat)}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((i) => (
                  <tr key={`${i.item_id}:${i.option_id ?? ""}`} className="border-t border-line">
                    <th scope="row" className="py-2 pr-2 text-left font-normal">{dishName(i.name, i.option_id)}</th>
                    <td className="narrow py-2 pl-2 text-right">{i.units}</td>
                    <td className="narrow whitespace-nowrap py-2 pl-3 text-right">{cash(i.revenue)}</td>
                    <td className="narrow whitespace-nowrap py-2 pl-3 text-right">{cash(i.unit_margin)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          );
        })}
      </div>
    </div>
  );
}
