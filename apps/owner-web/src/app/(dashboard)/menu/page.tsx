"use client";

import Link from "next/link";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { Button, PageHeader, Sheet, formatPrice } from "ui";
import { ChoiceEditor } from "../../../components/ChoiceEditor";
import { DishEditor } from "../../../components/DishEditor";
import { ServesEditor } from "../../../components/ServesEditor";
import { SpiceEditor } from "../../../components/SpiceEditor";
import { allergenWords } from "../../../lib/kitchen";
import { NO_FILTER, dishNames, dishPrice, matches, missingCheck, type MenuFilter, type OwnerMenuItem } from "../../../lib/menu";
import { useSlugRef, useVenue } from "../../../lib/venue";

export default function MenuManagementPage() {
  const { venue } = useVenue();
  const slug = venue?.slug;
  const slugRef = useSlugRef(slug);
  const [items, setItems] = useState<OwnerMenuItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string[]>([]);
  const [filter, setFilter] = useState(NO_FILTER);
  const [editing, setEditing] = useState<string | null>(null);
  const [unsaved, setUnsaved] = useState(false);
  const writes = useRef(0);

  const loadMenuItems = useCallback(async () => {
    if (!slug) return;
    try {
      let data: OwnerMenuItem[];
      let before: number;
      do {
        before = writes.current;
        const res = await fetch(`/api/restaurants/${slug}/menu-items`);
        if (!res.ok) {
          throw new Error(`Couldn't load the menu (${res.status}). Reload to try again.`);
        }
        data = await res.json();
        // A dish saved meanwhile may be newer than this list: read it again.
      } while (writes.current !== before && slugRef.current === slug);
      if (slugRef.current === slug) setItems(data);
    } catch (err: unknown) {
      if (slugRef.current === slug) setError(err instanceof Error ? err.message : String(err));
    } finally {
      if (slugRef.current === slug) setLoading(false);
    }
  }, [slug, slugRef]);

  useEffect(() => {
    setItems([]);
    setError(null);
    setFilter(NO_FILTER);
    setEditing(null);
    setLoading(true);
    void loadMenuItems();
  }, [loadMenuItems]);

  const showSaved = (updated: OwnerMenuItem) => {
    if (slugRef.current !== slug) return;
    writes.current += 1;
    setItems((prev) => prev.map((i) => (i.id === updated.id ? updated : i)));
  };

  const change = async (item: OwnerMenuItem, path: string, init: RequestInit) => {
    if (busy.includes(item.id)) return;
    setBusy((ids) => [...ids, item.id]);
    setError(null);
    try {
      const res = await fetch(`/api/restaurants/${slug}/menu-items/${item.id}${path}`, init);
      if (!res.ok) {
        throw new Error(`${dishNames(item).main} was not changed (${res.status}). Try again.`);
      }
      showSaved(await res.json());
    } catch (err: unknown) {
      if (slugRef.current === slug) setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy((ids) => ids.filter((id) => id !== item.id));
    }
  };

  const handleToggleAvailable = (item: OwnerMenuItem) =>
    change(item, "", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ available: !item.available }),
    });

  // One request confirms allergens and diet together, so one button says both.
  // It confirms what is saved, so never while the form shows something else.
  const handleVerify = (item: OwnerMenuItem) => {
    if (unsaved) {
      setError("Save the dish first, then mark it checked.");
      return;
    }
    return change(item, "/verify", { method: "POST" });
  };

  if (loading || !venue) return <p className="text-ink-muted">Loading the menu…</p>;

  const money = (n: number) => formatPrice(n, venue.currency);
  const sections = [...new Set(items.map((i) => i.category))].sort();
  const shown = items.filter((i) => matches(i, filter));
  const unchecked = items.filter((i) => missingCheck(i)).length;
  const held = items.filter((i) => i.held).length;
  const dish = items.find((i) => i.id === editing) ?? null;

  const alert = error && (
    <p role="alert" className="sticky top-2 z-10 rounded-[5px] bg-danger-bg p-3 text-danger-fg">
      {error}
    </p>
  );

  const cells = (i: OwnerMenuItem) => {
    const { main, local } = dishNames(i);
    const p = dishPrice(i);
    const missing = missingCheck(i);
    return {
      name: (
        <span className="flex flex-wrap items-baseline gap-x-3">
          <span dir="auto" className="font-semibold">{main}</span>
          {local && <span lang={local.language} dir="auto" className="text-ink-muted">{local.name}</span>}
        </span>
      ),
      price: `${p.from ? "from " : ""}${money(p.price)}`,
      cost: money(p.cost),
      less: money(p.keep),
      allergens: (
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          {i.allergens.length ? `Contains ${allergenWords(i.allergens)}` : "None listed"}
          {missing && <span className="chip chip-unverified whitespace-nowrap">{missing}</span>}
        </span>
      ),
      onMenu: i.held ? (
        <span className="flex min-h-11 items-center font-medium text-ink">Not until checked</span>
      ) : (
        <button
          type="button"
          role="switch"
          aria-checked={i.available}
          aria-label={`${main} on the menu`}
          aria-disabled={busy.includes(i.id)}
          onClick={() => void handleToggleAvailable(i)}
          className="flex min-h-11 cursor-pointer items-center gap-2 whitespace-nowrap font-medium text-ink"
        >
          <span aria-hidden="true" className={`flex h-6 w-10 rounded-full p-0.5 ${i.available ? "justify-end bg-terracotta" : "bg-field"}`}>
            <span className="size-5 rounded-full bg-cream" />
          </span>
          {i.available ? "Yes" : "Sold out"}
        </button>
      ),
      edit: (
        <button
          type="button"
          aria-label={`Edit, ${main}`}
          onClick={() => {
            setError(null); // it may be about another dish
            setEditing(i.id);
          }}
          className="btn-quiet"
        >
          Edit
        </button>
      ),
    };
  };
  const open = dish && cells(dish);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Menu"
        subtitle={
          items.length > 0 &&
          `${items.length} ${items.length === 1 ? "dish" : "dishes"}${unchecked ? `, ${unchecked} not checked for allergens or diet` : ""}`
        }
        actions={<Link href="/menu/ingest" className="btn-primary">Add from a photo</Link>}
      />
      {!dish && alert}
      {held > 0 && (
        <p className="rounded-[5px] bg-warn-bg p-3 font-semibold text-warn-fg">
          {held === 1 ? "1 dish from a photo is hidden from guests until you check it. " : `${held} dishes from a photo are hidden from guests until you check them. `}
          <button type="button" onClick={() => setFilter({ ...NO_FILTER, status: "held" })} className="btn-quiet">
            {held === 1 ? "Show it" : "Show them"}
          </button>
        </p>
      )}
      {items.length === 0 && !error && <p>No dishes yet. Add them from a photo of your menu.</p>}
      {items.length > 0 && (
        <div className="flex flex-wrap gap-2">
          <input
            type="search"
            aria-label="Search dishes"
            placeholder="Search dishes"
            value={filter.text}
            onChange={(e) => setFilter({ ...filter, text: e.target.value })}
            className="field placeholder:text-ink-muted sm:max-w-xs"
          />
          <select
            aria-label="Section"
            value={filter.section}
            onChange={(e) => setFilter({ ...filter, section: e.target.value })}
            className="field min-w-0 flex-1 sm:w-auto sm:flex-none"
          >
            <option value="">All sections</option>
            {sections.map((s) => <option key={s}>{s}</option>)}
          </select>
          <select
            aria-label="Status"
            value={filter.status}
            onChange={(e) => setFilter({ ...filter, status: e.target.value as MenuFilter["status"] })}
            className="field min-w-0 flex-1 sm:w-auto sm:flex-none"
          >
            <option value="">Any status</option>
            <option value="on_menu">On the menu</option>
            <option value="sold_out">Sold out</option>
            <option value="held">Hidden</option>
            <option value="unchecked">Not checked</option>
          </select>
        </div>
      )}
      {items.length > 0 && shown.length === 0 && (
        <p>
          No dishes match.{" "}
          <button type="button" onClick={() => setFilter(NO_FILTER)} className="btn-quiet">
            Clear the filters
          </button>
        </p>
      )}
      {shown.length > 0 && (
        <>
          <table className="hidden w-full text-left lg:table">
            <thead className="text-sm text-ink-muted">
              <tr>
                <th scope="col" className="py-2 pe-4 font-medium">Dish</th>
                <th scope="col" className="pe-4 font-medium">Section</th>
                <th scope="col" className="pe-4 text-right font-medium">Price</th>
                <th scope="col" className="pe-4 text-right font-medium">Cost</th>
                <th scope="col" className="pe-6 text-right font-medium">Price less cost</th>
                <th scope="col" className="pe-4 font-medium">Allergens</th>
                <th scope="col" className="pe-4 font-medium">On the menu</th>
                <th scope="col"><span className="sr-only">Edit</span></th>
              </tr>
            </thead>
            <tbody>
              {shown.map((i) => {
                const c = cells(i);
                return (
                  <tr key={i.id} className="border-t border-line">
                    <th scope="row" className="min-w-36 py-1.5 pe-4 text-base font-normal wrap-anywhere">{c.name}</th>
                    <td className="pe-4 text-ink-muted">{i.category}</td>
                    <td className="narrow whitespace-nowrap pe-4 text-right">{c.price}</td>
                    <td className="narrow whitespace-nowrap pe-4 text-right">{c.cost}</td>
                    <td className="narrow whitespace-nowrap pe-6 text-right">{c.less}</td>
                    <td className="py-1.5 pe-4">{c.allergens}</td>
                    <td className="pe-4">{c.onMenu}</td>
                    <td>{c.edit}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <ul className="lg:hidden">
            {shown.map((i) => {
              const c = cells(i);
              return (
                <li key={i.id} className="border-t border-line pt-2.5">
                  <div className="flex items-baseline justify-between gap-3 text-base">
                    <span className="min-w-0 wrap-anywhere">{c.name}</span>
                    <span className="narrow whitespace-nowrap">{c.price}</span>
                  </div>
                  <div className="flex items-center gap-x-4 text-sm text-ink-muted">
                    <span className="min-w-0 flex-1 py-1.5">{c.allergens}</span>
                    {c.onMenu}
                    {c.edit}
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}

      <Sheet open={dish !== null} onClose={() => setEditing(null)} title={dish ? dishNames(dish).main : ""}>
        {/* The editors keep what is typed for as long as the sheet is open: only another dish starts them again. */}
        {dish && open && slug && (
          <div key={dish.id} className="space-y-5">
            {alert}
            <p>
              Price <span className="narrow">{open.price}</span>, cost <span className="narrow">{open.cost}</span>, price less cost{" "}
              <span className="narrow">{open.less}</span>
            </p>
            <DishEditor
              slug={slug}
              dish={dish}
              sections={sections}
              onSaved={(updated) => {
                setError(null);
                showSaved(updated);
              }}
              onUnsaved={setUnsaved}
            />
            <section>
              <h3 className="text-[17px]">Serves</h3>
              <ServesEditor
                slug={slug}
                itemId={dish.id}
                servesMin={dish.serves_min}
                servesMax={dish.serves_max}
                sizes={dish.sizes}
                onSaved={showSaved}
              />
            </section>
            <SpiceEditor slug={slug} itemId={dish.id} level={dish.spice_level} onSaved={showSaved} />
            {!dish.is_pay_forward && (
              <ChoiceEditor slug={slug} itemId={dish.id} groups={dish.choice_groups} money={money} onChanged={loadMenuItems} />
            )}
            <section className="space-y-3 border-t border-line pt-3">
              <h3 className="text-[17px]">Allergens and diet</h3>
              <p>{dish.allergens.length ? `Contains ${allergenWords(dish.allergens)}` : "None listed"}</p>
              <p className="flex flex-wrap gap-2">
                <span className={`chip ${dish.allergen_verified ? "chip-safe" : "chip-unverified"}`}>
                  {dish.allergen_verified ? "Allergens checked" : "Allergens not checked"}
                </span>
                <span className={`chip ${dish.dietary_verified ? "chip-safe" : "chip-unverified"}`}>
                  {dish.dietary_verified ? "Diet checked" : "Diet not checked"}
                </span>
              </p>
              {dish.held && <p>Guests see this dish once you mark it checked. Correct its name, price and allergens first.</p>}
              <Button
                variant={missingCheck(dish) ? "primary" : "outline"}
                aria-disabled={busy.includes(dish.id)}
                onClick={() => void handleVerify(dish)}
              >
                {missingCheck(dish) ? "Mark allergens and diet checked" : "Mark checked again"}
              </Button>
            </section>
          </div>
        )}
      </Sheet>
    </div>
  );
}
