import React from "react";

/** One quiet group: the chosen tab is the white one. */
export function Tabs<T extends string>({ label, tabs, value, onChange }: { label: string; tabs: Record<T, string>; value: T; onChange: (v: T) => void }) {
  return (
    <div role="tablist" aria-label={label} className="flex gap-1 rounded-md bg-paper-2 p-1">
      {(Object.keys(tabs) as T[]).map((t) => (
        <button
          key={t}
          type="button"
          role="tab"
          aria-selected={value === t}
          onClick={() => onChange(t)}
          className={`min-h-11 cursor-pointer rounded px-4 ${value === t ? "bg-paper font-semibold text-terracotta" : "font-medium text-ink-muted hover:text-ink"}`}
        >
          {tabs[t]}
        </button>
      ))}
    </div>
  );
}
