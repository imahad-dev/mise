"use client";

import React, { useEffect, useRef, useState } from "react";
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
  own: amounts(d),
  sizes: d.sizes.map((s) => ({ id: s.id, isNew: false, label: s.label, ...amounts(s) })),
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
    } else if (key === "sizes") {
      const before = new Map(from.sizes.map((s) => [s.id, JSON.stringify(s)]));
      const sizes = to.sizes.filter((s) => before.get(s.id) !== JSON.stringify(s));
      const removed = from.sizes.filter((s) => !to.sizes.some((x) => x.id === s.id));
      if (sizes.length) body.sizes = sizes.map(({ id, isNew, ...rest }) => (isNew ? rest : { id, ...rest }));
      if (removed.length) body.remove_sizes = removed.map((s) => s.id);
    } else if (key === "own") {
      if (!to.sizes.length) Object.assign(body, to.own);
    } else body[key] = to[key];
  }
  return body;
}

const label13 = "block text-[13px] text-ink-muted";
const input = "field mt-1 block w-full";
const check = "flex min-h-11 cursor-pointer items-center gap-1.5";
const PRICES = [["price", "Price"], ["unit_cost", "Cost"]] as const;
const money = { type: "number", required: true, min: 0, max: 99999999.99, step: "0.01", inputMode: "decimal" } as const;
const box = "size-5 shrink-0 accent-terracotta";

/** Everything a guest reads about a dish: its name, section, price, allergens and diet. */
export function DishEditor({ slug, dish, languages, sections, onSaved, onUnsaved }: DishEditorProps) {
  const [saved, setSaved] = useState(() => start(dish ?? NEW_DISH, languages));
  const [form, setForm] = useState(saved);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const added = useRef(0);
  const body = changes(saved, form);
  const unsaved = Object.keys(body).length > 0;
  useEffect(() => onUnsaved(unsaved), [unsaved, onUnsaved]);

  const set = (part: Partial<Form>) => setForm((f) => ({ ...f, ...part }));
  const setText = (i: number, part: Partial<Form["translations"][number]>) =>
    set({ translations: form.translations.map((t, j) => (j === i ? { ...t, ...part } : t)) });
  const setSize = (id: string, part: Partial<Form["sizes"][number]>) =>
    set({ sizes: form.sizes.map((s) => (s.id === id ? { ...s, ...part } : s)) });
  const addSize = () => {
    // The dish's own price becomes its first size's.
    const start = form.sizes.length ? { price: "", unit_cost: "" } : form.own;
    set({ sizes: [...form.sizes, { id: `new-${added.current++}`, isNew: true, label: "", ...start }] });
  };
  const removeSize = (gone: Form["sizes"][number]) => {
    const sizes = form.sizes.filter((s) => s.id !== gone.id);
    // Without sizes the dish is priced on its own again, from the last one.
    set({ sizes, ...(!sizes.length && { own: { price: gone.price, unit_cost: gone.unit_cost } }) });
  };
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
      // From the answer: a new size has its id now.
      const next = start(answer, languages);
      setSaved(next);
      setForm(next);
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
        {form.sizes.length === 0 && (
          <div className="grid grid-cols-2 gap-3">
            {PRICES.map(([k, name]) => (
              <label key={k} className={label13}>
                {name}
                <input {...money} value={form.own[k]} onChange={(e) => set({ own: { ...form.own, [k]: e.target.value } })} className={input} />
              </label>
            ))}
          </div>
        )}
        {form.sizes.map((s, i) => {
          const name = s.label.trim() || `Size ${i + 1}`;
          return (
            <fieldset key={s.id} className="space-y-2 border-t border-line pt-3">
              <legend className="sr-only">{name}</legend>
              <div className="flex items-end gap-3">
                <label className={`${label13} grow`}>
                  {`Size ${i + 1}`}
                  <input required maxLength={40} value={s.label} onChange={(e) => setSize(s.id, { label: e.target.value })} className={input} />
                </label>
                <button type="button" aria-label={`Remove size ${name}`} onClick={() => removeSize(s)} className="btn-quiet">Remove</button>
              </div>
              <div className="grid grid-cols-2 gap-3">
                {PRICES.map(([k, what]) => (
                  <label key={k} className={label13}>
                    {`${name} ${what}`}
                    <input {...money} value={s[k]} onChange={(e) => setSize(s.id, { [k]: e.target.value })} className={input} />
                  </label>
                ))}
              </div>
            </fieldset>
          );
        })}
        <button type="button" onClick={addSize} className="btn-quiet">Add a size</button>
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
