import { useEffect, useState } from "react";
import { apiError } from "../lib/bill";
import type { FloorTile } from "../lib/floor";
import { useSlugRef } from "../lib/venue";

/** What staff can do to a table, for Floor and Today. `refetch` reloads the floor after every request. */
export function useFloorActions(slug: string | undefined, refetch: () => Promise<void>) {
  const slugRef = useSlugRef(slug);
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  // A refused "Mark cleared": the server's reason, and whether clearing anyway is allowed.
  const [refusedClear, setRefusedClear] = useState<{ table: FloorTile; message: string } | null>(null);
  // Table codes from "Open", by table id. The server returns a code only once, so it lives here until "Done".
  const [codes, setCodes] = useState<Record<string, string>>({});

  useEffect(() => {
    setActionError(null);
    setRefusedClear(null);
    setCodes({});
  }, [slug]);

  /** POST (or DELETE) and wait for the reload; null when the venue changed meanwhile or the network failed. */
  const post = async (key: string, path: string, body?: object, method = "POST"): Promise<Response | null> => {
    const forSlug = slug;
    setBusy(key);
    setActionError(null);
    setRefusedClear(null);
    try {
      const res = await fetch(`/api/restaurants/${forSlug}${path}`, {
        method,
        ...(body ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}),
      });
      if (slugRef.current !== forSlug) return null;
      await refetch(); // keep the buttons disabled until the page shows the result
      return res;
    } catch {
      if (slugRef.current === forSlug) setActionError("Network error. Try again.");
      return null;
    } finally {
      setBusy(null);
    }
  };

  const resolve = async (t: FloorTile) => {
    const res = await post(t.table_id, `/service-calls/${t.call_id}/resolve`);
    // 409: someone else already resolved it, which is what this tap wanted.
    if (res && !res.ok && res.status !== 409) setActionError(await apiError(res));
  };

  const clear = async (t: FloorTile, force = false) => {
    const res = await post(t.table_id, `/tables/${t.table_id}/clear`, force ? { force: true } : undefined);
    if (!res || res.ok) return;
    if (res.status === 409) setRefusedClear({ table: t, message: await apiError(res) });
    else setActionError(await apiError(res));
  };

  const openTable = async (t: FloorTile) => {
    const res = await post(t.table_id, `/tables/${t.table_id}/sitting`);
    if (!res) return;
    if (!res.ok) return setActionError(`${t.label}: ${await apiError(res)}`);
    const { code } = (await res.json()) as { code: string | null };
    if (code) setCodes((c) => ({ ...c, [t.table_id]: code }));
  };

  const closeTable = async (t: FloorTile) => {
    const res = await post(t.table_id, `/tables/${t.table_id}/sitting`, undefined, "DELETE");
    if (res && !res.ok) setActionError(`${t.label}: ${await apiError(res)}`);
  };

  // 409 means the order changed or someone else handled it: the server's words, and post() already reloads.
  const answerOrder = async (t: FloorTile, answer: "approve" | "decline") => {
    const res = await post(t.table_id, `/tables/${t.table_id}/${answer}`, { order_ids: t.pending_order_ids });
    if (res && !res.ok) setActionError(`${t.label}: ${await apiError(res)}`);
  };

  const dismissCode = (tableId: string) =>
    setCodes((c) => {
      const next = { ...c };
      delete next[tableId];
      return next;
    });

  return {
    busy, actionError, refusedClear, codes,
    resolve, clear, openTable, closeTable, answerOrder, dismissCode,
    dismissRefusal: () => setRefusedClear(null),
  };
}

export type FloorActions = ReturnType<typeof useFloorActions>;
