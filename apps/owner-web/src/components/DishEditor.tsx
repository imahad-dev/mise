"use client";

import React, { useEffect, useState } from "react";
import { allergenWords } from "../lib/kitchen";
import type { OwnerMenuItem } from "../lib/menu";
import { ALLERGENS, serverMessage } from "./ChoiceEditor";

interface DishEditorProps {
  slug: string;
  /** The dish to correct; none to add a new one. */
  dish?: OwnerMenuItem;
  languages: string[];
  /** The venue's section names, offered while typing: the guest menu groups by the exact words. */
  sections: string[];
  onSaved: (updated: OwnerMenuItem) => void;
  /** True while something typed or ticked is not saved yet. */
  onUnsaved: (unsaved: boolean) => void;
}

const LANGUAGES: Record<string, string> = { en: "English", ur: "Urdu", ar: "Arabic" };
const DIETS = [
  ["is_vegetarian", "Vegetarian"],
  ["is_vegan", "Vegan"],
  ["is_gluten_free", "Gluten-free"],
] as const;

const amount = (n: string | number) => (n === "" ? "" : String(Number(n)));
const amounts = (o: { price: string | number; unit_cost: string | number }) => ({
  price: amount(o.price),
  unit_cost: amount(o.unit_cost),
});

type Details = Pick<OwnerMenuItem, "translations" | "category" | "price" | "unit_cost" | "sizes" | "allergens" | "is_vegetarian" | "is_vegan" | "is_gluten_free">;
const NEW_DISH: Details = {
  translations: [], category: "", price: "", unit_cost: "", sizes: [], allergens: [],
  is_vegetarian: false, is_vegan: false, is_gluten_free: false,
};

const start = (d: Details, languages: string[]) => ({
  // Every language of the venue, and any other the dish already has.
  translations: [...new Set([...languages, ...d.translations.map((t) => t.language)])].map((language) => {
    const t = d.translations.find((x) => x.language === language);
    return { language, name: t?.name ?? "", description: t?.description ?? "" };
  }),
  category: d.category,
  // A dish with sizes is priced by them; the server keeps the dish's own price at the cheapest.
  amounts: d.sizes.length
    ? d.sizes.map((s) => ({ id: s.id, label: s.label, ...amounts(s) }))
    : [{ id: "", label: "", ...amounts(d) }],
  allergens: ALLERGENS.filter((a) => d.allergens.includes(a)),
  is_vegetarian: d.is_vegetarian,
  is_vegan: d.is_vegan,
  is_gluten_free: d.is_gluten_free,
});
type Form = ReturnType<typeof start>;

/** Only what changed, so a save never puts back something another screen has edited. */
function changes(from: Form, to: Form): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  for (const key of Object.keys(to) as (keyof Form)[]) {
    if (JSON.stringify(from[key]) === JSON.stringify(to[key])) continue;
    if (key === "translations") {
      body.translations = to.translations.filter((t, i) => JSON.stringify(t) !== JSON.stringify(from.translations[i]));
    } else if (key !== "amounts") body[key] = to[key];
    else if (to.amounts[0].id) body.sizes = to.amounts.map(({ id, price, unit_cost }) => ({ id, price, unit_cost }));
    else Object.assign(body, { price: to.amounts[0].price, unit_cost: to.amounts[0].unit_cost });
  }
  return body;
}

const label13 = "block text-[13px] text-ink-muted";
const input = "field mt-1 block w-full";
const check = "flex min-h-11 cursor-pointer items-center gap-1.5";
const box = "size-5 shrink-0 accent-terracotta";

/** Everything a guest reads about a dish: its name, section, price, allergens and diet. */
export function DishEditor({ slug, dish, languages, sections, onSaved, onUnsaved }: DishEditorProps) {
  const [saved, setSaved] = useState(() => start(dish ?? NEW_DISH, languages));
  const [form, setForm] = useState(saved);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const body = changes(saved, form);
  const unsaved = Object.keys(body).length > 0;
  useEffect(() => onUnsaved(unsaved), [unsaved, onUnsaved]);

  const set = (part: Partial<Form>) => setForm((f) => ({ ...f, ...part }));
  const setText = (i: number, part: Partial<Form["translations"][number]>) =>
    set({ translations: form.translations.map((t, j) => (j === i ? { ...t, ...part } : t)) });
  const setAmount = (i: number, part: { price?: string; unit_cost?: string }) =>
    set({ amounts: form.amounts.map((a, j) => (j === i ? { ...a, ...part } : a)) });
  // In the list's own order, so ticking and unticking one is no change.
  const toggle = (a: string) =>
    set({ allergens: ALLERGENS.filter((x) => (x === a) !== form.allergens.includes(x)) });

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || !unsaved) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/restaurants/${slug}/menu-items${dish ? `/${dish.id}` : ""}`, {
        method: dish ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const answer = await res.json().catch(() => null);
      if (!res.ok || !answer) {
        setError(serverMessage(answer?.detail));
        return;
      }
      setSaved(form);
      onSaved(answer);
    } catch {
      setError("The dish wasn't saved. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  const many = form.translations.length > 1;
  return (
    <form onSubmit={save} className="space-y-4">
      {/* Locked while saving, so nothing is typed that the save would miss. */}
      <fieldset disabled={busy} className="space-y-4">
        {form.translations.map((t, i) => {
          // A second language is optional until something is typed in it; a saved name is never blanked.
          const required = i === 0 || Boolean(saved.translations[i].name || t.description);
          const suffix = many ? ` in ${LANGUAGES[t.language] ?? t.language}` : "";
          return (
            <div key={t.language} className="space-y-2">
              <label className={label13}>
                {`Name${suffix}`}
                <input required={required} maxLength={120} lang={t.language} dir="auto" value={t.name} onChange={(e) => setText(i, { name: e.target.value })} className={input} />
              </label>
              <label className={label13}>
                {`Description${suffix}`}
                <textarea rows={2} maxLength={500} lang={t.language} dir="auto" value={t.description} onChange={(e) => setText(i, { description: e.target.value })} className={input} />
              </label>
            </div>
          );
        })}
        <label className={label13}>
          Section
          <input required maxLength={60} list="menu-sections" value={form.category} onChange={(e) => set({ category: e.target.value })} className={input} />
          <datalist id="menu-sections">{sections.map((s) => <option key={s} value={s} />)}</datalist>
        </label>
        {form.amounts.map((a, i) => (
          <div key={a.id} className="grid grid-cols-2 gap-3">
            {(["price", "unit_cost"] as const).map((k) => (
              <label key={k} className={label13}>
                {`${a.label} ${k === "price" ? "Price" : "Cost"}`.trim()}
                <input type="number" required min={0} max={99999999.99} step="0.01" inputMode="decimal" value={a[k]} onChange={(e) => setAmount(i, { [k]: e.target.value })} className={input} />
              </label>
            ))}
          </div>
        ))}
        <fieldset>
          <legend className={label13}>Contains</legend>
          <div className="grid grid-cols-2 gap-x-3 sm:grid-cols-3">
            {ALLERGENS.map((a) => (
              <label key={a} className={check}>
                <input type="checkbox" className={box} checked={form.allergens.includes(a)} onChange={() => toggle(a)} /> {allergenWords([a])}
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend className={label13}>Suitable for</legend>
          <div className="flex flex-wrap gap-x-4">
            {DIETS.map(([k, name]) => (
              <label key={k} className={check}>
                <input type="checkbox" className={box} checked={form[k]} onChange={(e) => set({ [k]: e.target.checked })} /> {name}
              </label>
            ))}
          </div>
        </fieldset>
      </fieldset>
      {error && <p role="alert" className="text-danger-fg">{error}</p>}
      <button type="submit" aria-disabled={busy || !unsaved} className="btn-ghost">{dish ? "Save dish" : "Add dish"}</button>
    </form>
  );
}
