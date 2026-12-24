import React from "react";
import Link from "next/link";
import { formatPrice } from "ui";
import { orderSummary, type FloorTile } from "../lib/floor";
import { tileAction, tileColour, tileWords, type TileAction } from "../lib/today";

const ACTIONS: Record<TileAction, { text: string; name: string }> = {
  open: { text: "Open", name: "Open table" },
  approve: { text: "Approve", name: "Approve" },
  done: { text: "Mark done", name: "Mark done" },
  settle: { text: "Settle bill", name: "Settle bill" },
  clear: { text: "Mark cleared", name: "Mark cleared" },
};

export function TileButton({ tile, busy, onAction }: { tile: FloorTile; busy: boolean; onAction: (a: TileAction, t: FloorTile) => void }) {
  const action = tileAction(tile);
  if (!action) return null;
  const { text, name } = ACTIONS[action];
  return (
    <button
      type="button"
      aria-label={`${name}, ${tile.label}`}
      disabled={busy}
      onClick={() => onAction(action, tile)}
      className={action === "open" && tile.level === "none" ? "btn-quiet" : "btn-tile"}
    >
      {text}
    </button>
  );
}

export interface TableTileProps {
  tile: FloorTile;
  currency: string;
  /** "6 min" in this state, or null when the server gives no start. */
  wait: string | null;
  busy: boolean;
  onAction: (action: TileAction, tile: FloorTile) => void;
  /** Today links the name to Floor; Floor shows it plain. */
  nameHref?: string;
  /** Floor's extra buttons. */
  children?: React.ReactNode;
}

/** T10 is set large; a venue that names its tables ("Garden 12") gets a size that fits. */
export const nameSize = (label: string, large: string, small: string) => (label.length > 4 ? small : large);

/** One table on the wall. */
export function TableTile({ tile: t, currency, wait, busy, onAction, nameHref, children }: TableTileProps) {
  const money =
    t.state === "approval_needed" && t.pending_order_items !== null && t.pending_order_total !== null
      ? orderSummary(t.pending_order_items, formatPrice(Number(t.pending_order_total), currency))
      : t.running_total !== null
        ? formatPrice(Number(t.running_total), currency)
        : null;
  const name = `narrow min-w-0 wrap-anywhere leading-none ${nameSize(t.label, "text-[42px]", "text-2xl")}`;
  return (
    <div data-table={t.label} className={`flex h-full min-h-[178px] flex-col p-3 transition-colors duration-200 ${tileColour(t)}`}>
      <div className="flex items-start justify-between gap-2">
        {nameHref ? (
          <Link href={nameHref} className={`${name} min-h-11 min-w-11`}>
            {t.label}
          </Link>
        ) : (
          <span className={name}>{t.label}</span>
        )}
        {wait && <span className="whitespace-nowrap">{wait}</span>}
      </div>
      {/* The colour's meaning, for screen readers. */}
      {t.level !== "none" && <span className="sr-only">{t.level === "red" ? "Needs someone now" : "Needs someone soon"}</span>}
      <p className="mt-1.5 font-medium">{tileWords(t)}</p>
      <div className="mt-auto flex flex-wrap items-end justify-between gap-2 pt-3 [&>.btn-tile]:ml-auto">
        {money && <span className="narrow text-[19px]">{money}</span>}
        <TileButton tile={t} busy={busy} onAction={onAction} />
      </div>
      {children}
    </div>
  );
}
