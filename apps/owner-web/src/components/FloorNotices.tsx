import React from "react";
import { Button } from "ui";
import type { FloorActions } from "../hooks/use-floor-actions";
import type { FloorTile } from "../lib/floor";

// The one refusal that clearing anyway (force) may override; an open bill must be settled first.
const NEW_GUESTS = "New guests are already seated";

/** Errors, a refused clear, and one-time table codes. Codes sit here so they never squeeze a tile. */
export function FloorNotices({ actions, tiles }: { actions: FloorActions; tiles: FloorTile[] }) {
  const { actionError, refusedClear, codes, busy } = actions;
  return (
    <div className="sticky top-2 z-30 space-y-2 empty:hidden">
      {actionError && (
        <p role="alert" className="rounded-[5px] bg-danger-bg p-3 text-danger-fg">
          {actionError}
        </p>
      )}
      {refusedClear && (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-[5px] bg-warn-bg p-3 text-warn-fg">
          <span className="font-semibold">
            {refusedClear.table.label}: {refusedClear.message}
          </span>
          {refusedClear.message === NEW_GUESTS && (
            <Button disabled={busy !== null} onClick={() => actions.clear(refusedClear.table, true)}>
              Clear anyway
            </Button>
          )}
          <Button variant="outline" onClick={actions.dismissRefusal}>
            Dismiss
          </Button>
        </div>
      )}
      {tiles
        .filter((t) => codes[t.table_id])
        .map((t) => (
          <div key={t.table_id} role="status" className="flex flex-wrap items-center gap-4 rounded-[5px] bg-paper-2 p-4">
            <span>Table code for {t.label}</span>
            <strong className="narrow text-4xl">{codes[t.table_id]}</strong>
            <span className="text-ink-muted">Tell the guests at this table.</span>
            <Button variant="outline" aria-label={`Done with code, ${t.label}`} onClick={() => actions.dismissCode(t.table_id)}>
              Done
            </Button>
          </div>
        ))}
    </div>
  );
}
