"use client";

import React, { useState } from "react";
import type { OwnerMenuItem } from "../lib/menu";

const LEVELS = ["None", "Mild", "Medium", "Hot"];

interface SpiceEditorProps {
  slug: string;
  itemId: string;
  level: number | null;
  onSaved: (updated: OwnerMenuItem) => void;
}

/** How hot a dish is; the waiter repeats it and never guesses when it is not set. */
export function SpiceEditor({ slug, itemId, level, onSaved }: SpiceEditorProps) {
  const [value, setValue] = useState(level == null ? "" : String(level));
  const [error, setError] = useState<string | null>(null);

  const save = async (next: string) => {
    setValue(next);
    setError(null);
    const res = await fetch(`/api/restaurants/${slug}/menu-items/${itemId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ spice_level: next === "" ? null : Number(next) }),
    }).catch(() => null);
    if (!res?.ok) {
      setError("Spice level not saved. Try again.");
      return;
    }
    onSaved(await res.json());
  };

  return (
    <div className="space-y-2 py-2">
      <label className="flex items-center gap-3 text-sm text-ink">
        <span>Spice level</span>
        <select
          value={value}
          onChange={(e) => void save(e.target.value)}
          className="rounded-lg border border-line bg-paper px-2 py-1 min-h-[44px]"
        >
          <option value="">Not set</option>
          {LEVELS.map((label, i) => (
            <option key={label} value={String(i)}>
              {label}
            </option>
          ))}
        </select>
      </label>
      {error && (
        <p role="alert" className="text-xs text-danger-fg">
          {error}
        </p>
      )}
    </div>
  );
}
