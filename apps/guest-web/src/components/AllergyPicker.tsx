"use client";

import React, { useId, useState } from "react";
import { Button, Sheet } from "ui";
import { getDictionary, type TranslationDict } from "../i18n";
import { isRtl } from "../i18n/languages";

const EU14_ALLERGENS = [
  "gluten",
  "milk",
  "eggs",
  "fish",
  "crustaceans",
  "molluscs",
  "tree_nuts",
  "peanuts",
  "soy",
  "celery",
  "mustard",
  "sesame",
  "sulphites",
  "lupin",
] as const;

const DIETS = ["vegetarian", "vegan", "gluten_free"] as const;

export interface GuestNeeds {
  allergens: string[];
  diets: string[];
}

const toggled = (list: string[], value: string) =>
  list.includes(value) ? list.filter((v) => v !== value) : [...list, value];

/** The 14 allergens and the diets as large on/off buttons. */
export function AllergyPicker({ dict, needs, onChange }: { dict: TranslationDict; needs: GuestNeeds; onChange: (n: GuestNeeds) => void }) {
  const id = useId();
  const button = (key: string, label: string, on: boolean, onClick: () => void, tone: string) => (
    <button
      key={key}
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`flex min-h-11 items-center justify-between gap-1 rounded-xl border px-3 py-2 text-start text-sm font-medium ${
        on ? tone : "border-line bg-paper-2 text-ink"
      }`}
    >
      <span className="min-w-0 break-words">{label}</span>
      <span aria-hidden="true">{on ? "✓" : "+"}</span>
    </button>
  );
  return (
    <div className="space-y-4">
      <div role="group" aria-labelledby={`${id}-a`} className="space-y-2">
        <p id={`${id}-a`} className="text-sm font-semibold text-ink">{dict.ui.selectAllergens}</p>
        <div className="grid grid-cols-2 gap-2">
          {EU14_ALLERGENS.map((a) =>
            button(a, dict.allergens[a], needs.allergens.includes(a),
              () => onChange({ ...needs, allergens: toggled(needs.allergens, a) }),
              "border-danger-fg/40 bg-danger-bg text-danger-fg"),
          )}
        </div>
        <p className="text-sm text-ink">{dict.allergy.notListed}</p>
      </div>
      <div role="group" aria-labelledby={`${id}-d`} className="space-y-2">
        <p id={`${id}-d`} className="text-sm font-semibold text-ink">{dict.ui.selectDietary}</p>
        <div className="grid grid-cols-2 gap-2">
          {DIETS.map((d) =>
            button(d, dict.dietary[d], needs.diets.includes(d),
              () => onChange({ ...needs, diets: toggled(needs.diets, d) }),
              "border-safe-fg/40 bg-safe-bg text-safe-fg"),
          )}
        </div>
      </div>
    </div>
  );
}

/** "Avoiding: Peanuts · Change" on the menu, and the sheet that changes it for the rest of the visit. */
export function AllergyLine({ lang, needs, onSaved }: { lang: string; needs: GuestNeeds; onSaved: () => Promise<unknown> }) {
  const dict = getDictionary(lang);
  const [draft, setDraft] = useState<GuestNeeds | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const names = needs.allergens.map((a) => (dict.allergens as Record<string, string>)[a] ?? a);
  const diets = needs.diets.map((d) => (dict.dietary as Record<string, string>)[d] ?? d);
  const text = [names.length ? dict.allergy.avoiding.replace("{list}", () => names.join(isRtl(lang) ? "، " : ", ")) : dict.allergy.none, ...diets].join(" · ");

  const save = async () => {
    if (!draft) return;
    setBusy(true);
    setFailed(false);
    try {
      const res = await fetch("/api/guest/session", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ allergens_to_avoid: draft.allergens, dietary_preferences: draft.diets }),
      });
      if (!res.ok) throw new Error(String(res.status));
      await onSaved();
      setDraft(null);
    } catch {
      setFailed(true); // the choices stay on screen to try again
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <p className={`flex flex-wrap items-center gap-x-2 text-sm ${names.length ? "font-semibold text-danger-fg" : "text-ink-muted"}`}>
        <span>{text}</span>
        <button
          type="button"
          className="min-h-11 px-1 font-semibold text-ink underline underline-offset-2"
          onClick={() => {
            setFailed(false);
            setDraft(needs);
          }}
        >
          {dict.allergy.change}
        </button>
      </p>
      <Sheet
        open={draft !== null}
        onClose={() => setDraft(null)}
        title={dict.allergy.question}
        footer={
          <>
            {failed && <p role="alert" className="text-base text-danger-fg">{dict.allergy.failed}</p>}
            <Button className="min-h-12 w-full text-base" disabled={busy} onClick={() => void save()}>
              {dict.allergy.save}
            </Button>
          </>
        }
      >
        {draft && <AllergyPicker dict={dict} needs={draft} onChange={setDraft} />}
      </Sheet>
    </>
  );
}
