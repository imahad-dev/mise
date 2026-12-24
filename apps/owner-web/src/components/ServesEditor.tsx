"use client";

import React, { useState } from "react";
import type { OwnerMenuItem } from "../lib/menu";

export interface OwnerSize {
  id: string;
  label: string;
  price: string | number;
  unit_cost: string | number;
  serves_min: number | null;
  serves_max: number | null;
}

interface ServesEditorProps {
  slug: string;
  itemId: string;
  servesMin: number | null;
  servesMax: number | null;
  sizes: OwnerSize[];
  onSaved: (updated: OwnerMenuItem) => void;
}

interface Row {
  key: string;
  label: string;
  min: string;
  max: string;
}

const text = (n: number | null) => (n == null ? "" : String(n));
const num = (s: string) => (s.trim() === "" ? null : Number(s));

/** How many a dish feeds: one row for an unsized dish, one per size otherwise. */
export function ServesEditor({ slug, itemId, servesMin, servesMax, sizes, onSaved }: ServesEditorProps) {
  const [rows, setRows] = useState<Row[]>(() =>
    sizes.length
      ? sizes.map((s) => ({ key: s.id, label: s.label, min: text(s.serves_min), max: text(s.serves_max) }))
      : [{ key: "dish", label: "Dish", min: text(servesMin), max: text(servesMax) }],
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const edit = (i: number, field: "min" | "max", value: string) =>
    setRows((prev) => prev.map((r, j) => (j === i ? { ...r, [field]: value } : r)));

  const save = async () => {
    const body = sizes.length
      ? { sizes: rows.map((r) => ({ id: r.key, serves_min: num(r.min), serves_max: num(r.max) })) }
      : { serves_min: num(rows[0].min), serves_max: num(rows[0].max) };
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/restaurants/${slug}/menu-items/${itemId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        throw new Error(
          res.status === 422
            ? "Serves: the first number must be 1 or more; the second must be empty or at least the first."
            : `Could not save serves (${res.status})`,
        );
      }
      onSaved(await res.json());
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const input = "w-16 rounded-lg border border-line bg-paper px-2 py-1 text-xs min-h-[44px]";
  return (
    <div className="space-y-2 pt-2">
      {rows.map((r, i) => (
        <div key={r.key} className="flex items-center gap-2 text-xs">
          <span className="w-24 truncate font-semibold text-ink">{r.label}</span>
          <input
            type="number"
            min={1}
            inputMode="numeric"
            aria-label={`${r.label} serves from`}
            value={r.min}
            onChange={(e) => edit(i, "min", e.target.value)}
            className={input}
          />
          <span className="text-ink-muted">to</span>
          <input
            type="number"
            min={1}
            inputMode="numeric"
            aria-label={`${r.label} serves up to`}
            value={r.max}
            onChange={(e) => edit(i, "max", e.target.value)}
            className={input}
          />
        </div>
      ))}
      {error && (
        <p role="alert" className="text-xs text-danger-fg">
          {error}
        </p>
      )}
      <button type="button" onClick={save} disabled={busy} className="btn-ghost !min-h-[44px] !py-1.5 !px-3 text-xs">
        Save serves
      </button>
    </div>
  );
}
