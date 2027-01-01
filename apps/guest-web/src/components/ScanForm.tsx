"use client";

import React, { useId, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "ui";
import { getDictionary, withVenue } from "../i18n";
import { LANGUAGE_NAMES, isGuestLanguage, isRtl, type GuestLanguage } from "../i18n/languages";
import { naskh } from "../lib/naskh";
import { AllergyPicker, type GuestNeeds } from "./AllergyPicker";
import { useVenue } from "./BrandShell";

export function ScanForm({ token }: { token: string }) {
  const router = useRouter();
  const { slug, name, branded, languages = ["en"], defaultLanguage = "en" } = useVenue();
  const langLabelId = useId();
  const offered = languages.filter(isGuestLanguage);

  const [language, setLanguage] = useState<GuestLanguage>(isGuestLanguage(defaultLanguage) ? defaultLanguage : "en");
  const [needs, setNeeds] = useState<GuestNeeds>({ allergens: [], diets: [] });
  const [hasNeeds, setHasNeeds] = useState(false); // answered "Yes"
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const dict = getDictionary(language);
  const picked = needs.allergens.length + needs.diets.length;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);

    try {
      const res = await fetch("/api/guest/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          qr_token: token,
          language,
          dietary_preferences: needs.diets,
          allergens_to_avoid: needs.allergens,
        }),
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => null);
        throw new Error(
          errData?.detail || `Failed to create guest session (${res.status})`
        );
      }

      // Success: cookie set by API, navigate to localized menu
      router.push(`/${language}/menu`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div lang={language} dir={isRtl(language) ? "rtl" : "ltr"} className={`${isRtl(language) ? `${naskh.variable} ` : ""}min-h-screen bg-paper text-ink flex flex-col justify-center px-4 py-8 sm:px-6 lg:px-8`}>
      <div className="max-w-md w-full mx-auto space-y-6">
        {/* Header */}
        <div className="text-center space-y-2">
          {branded && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={`/venues/${slug}/mark.svg`} alt="" width={64} height={64} className="mx-auto rounded-2xl" />
          )}
          <h1 className="text-3xl text-ink">
            {withVenue(dict.ui.welcomeTitle, name)}
          </h1>
        </div>

        {error && (
          <div className="rounded-xl p-3 bg-danger-bg border border-danger-fg/40 text-sm text-danger-fg">
            {error}
          </div>
        )}

        {/* Form */}
        <form onSubmit={handleSubmit} className="space-y-6">
          {/* Language selector: only the venue's own languages */}
          {offered.length > 1 && (
            <div className="bg-card p-4 rounded-2xl border border-line space-y-2.5">
              <p id={langLabelId} className="block text-sm font-semibold uppercase tracking-wider text-ink-muted">{dict.ui.selectLanguage}</p>
              <div role="group" aria-labelledby={langLabelId} className="grid grid-cols-2 gap-2">
                {offered.map((code) => (
                  <button
                    key={code}
                    type="button"
                    lang={code}
                    aria-pressed={language === code}
                    onClick={() => setLanguage(code)}
                    className={`min-h-11 py-2 px-3 rounded-xl text-sm font-medium transition-all ${
                      language === code ? "bg-terracotta text-cream shadow-md shadow-ink/10" : "bg-paper-2 text-ink-muted hover:bg-line"
                    }`}
                  >
                    {LANGUAGE_NAMES[code]}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Most guests answer No and reach the menu in one tap. Once something is picked the only
              way on is with it, so a named allergy is never dropped by a wrong tap. */}
          <div className="space-y-4 rounded-2xl border border-line bg-card p-4">
            <h2 className="text-xl text-ink">{dict.allergy.question}</h2>
            {hasNeeds && <AllergyPicker dict={dict} needs={needs} onChange={setNeeds} />}
            {hasNeeds && picked > 0 ? (
              <Button type="submit" disabled={loading} className="min-h-12 w-full text-base">
                {loading ? "..." : dict.ui.continueToMenu}
              </Button>
            ) : (
              <Button type="submit" disabled={loading} variant={hasNeeds ? "outline" : "primary"} className="min-h-12 w-full text-base">
                {loading ? "..." : dict.allergy.no}
              </Button>
            )}
            {!hasNeeds && (
              <Button variant="outline" className="min-h-12 w-full text-base" onClick={() => setHasNeeds(true)}>
                {dict.allergy.yes}
              </Button>
            )}
            {/* One line here; the full allergen notice stays in the order sheet before confirming. */}
            <p className="text-sm text-ink-muted">{dict.ui.noticeShort}</p>
          </div>
        </form>
      </div>
    </div>
  );
}
