"use client";

import Link from "next/link";
import React, { useEffect, useState } from "react";
import { PageHeader, formatPrice } from "ui";
import { apiError } from "../../../../lib/bill";
import { allergenWords } from "../../../../lib/kitchen";
import { dishNames, missingCheck, type OwnerMenuItem } from "../../../../lib/menu";
import { useSlugRef, useVenue } from "../../../../lib/venue";

/** The answer was lost, not always the work: a second try could add every dish twice. */
const MAYBE_ADDED = "Dishes may already have been added: check Menu before you try again.";

export default function MenuIngestPage() {
  const { venue } = useVenue();
  const slug = venue?.slug;
  const slugRef = useSlugRef(slug);
  const [imageUrl, setImageUrl] = useState("https://example.com/menu.jpg");
  const [language, setLanguage] = useState("en");
  const [loading, setLoading] = useState(false);
  const [createdCount, setCreatedCount] = useState<number | null>(null);
  const [items, setItems] = useState<OwnerMenuItem[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setLoading(false);
    setItems([]);
    setCreatedCount(null);
    setError(null);
  }, [slug]);

  const handleIngest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!slug) return;
    setLoading(true);
    setError(null);
    setCreatedCount(null);
    setItems([]);

    try {
      const res = await fetch(`/api/restaurants/${slug}/menu-items/ingest`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ image_url: imageUrl, language }),
      });

      if (!res.ok) {
        throw new Error(
          (await apiError(res)).startsWith("Demo limit")
            ? "That was 3 photos in an hour, the most the demo allows. Try again later."
            : res.status === 422
              ? "Choose a language this restaurant's menu uses, and a photo address that starts with https://."
              : [500, 502, 504].includes(res.status)
              ? `Couldn't finish reading the photo (${res.status}). ${MAYBE_ADDED}`
              : `Couldn't read the photo (${res.status}). Try again later.`,
        );
      }

      const data = await res.json();
      if (slugRef.current !== slug) return;
      setCreatedCount(data.created_count);
      setItems(data.items || []);
    } catch (err: unknown) {
      // fetch rejects with a TypeError when there is no answer at all.
      if (slugRef.current === slug) setError(err instanceof Error && !(err instanceof TypeError) ? err.message : `Connection lost. ${MAYBE_ADDED}`);
    } finally {
      if (slugRef.current === slug) setLoading(false);
    }
  };

  return (
    <div className="space-y-8">
      <PageHeader title="Add from a photo" subtitle="The AI reads a photo of your printed menu and adds its dishes, prices and allergens." />

      <form onSubmit={handleIngest} className="max-w-4xl space-y-4">
        <div className="grid items-end gap-4 md:grid-cols-3">
          <label className="space-y-1 text-[13px] text-ink-muted md:col-span-2">
            <span className="block">Web address of the photo (JPEG, PNG or WebP)</span>
            <input
              type="url"
              className="field"
              value={imageUrl}
              onChange={(e) => setImageUrl(e.target.value)}
              required
              placeholder="https://example.com/menu.jpg"
            />
          </label>
          <label className="space-y-1 text-[13px] text-ink-muted">
            <span className="block">Main language of the menu</span>
            <select className="field" value={language} onChange={(e) => setLanguage(e.target.value)}>
              <option value="en">English</option>
              <option value="ur">Urdu (اردو)</option>
              <option value="ar">Arabic (العربية)</option>
            </select>
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <button type="submit" disabled={loading || !imageUrl.trim()} className="btn-primary">
            {loading ? "Reading the photo…" : "Read the menu"}
          </button>
          <span className="text-[13px] text-ink-muted">3 photos an hour in the demo</span>
        </div>
      </form>

      {error && (
        <p role="alert" className="rounded-[5px] bg-danger-bg p-3 text-danger-fg">
          {error}
        </p>
      )}

      {createdCount === 0 && <p role="status">No dishes found in this photo. Nothing was added.</p>}

      {createdCount !== null && createdCount > 0 && (
        <section className="max-w-4xl">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-[17px]">Check these now</h2>
            <Link href="/menu" className="btn-primary">
              Check in Menu
            </Link>
          </div>
          <p role="status" className="mb-3 rounded-[5px] bg-warn-bg p-3 font-semibold text-warn-fg">
            {createdCount === 1
              ? "1 dish added. Guests won't see it until you check its name, price, allergens and diet in Menu."
              : `${createdCount} dishes added. Guests won't see them until you check each one's name, price, allergens and diet in Menu.`}
          </p>
          <ul>
            {items.map((item) => {
              const missing = missingCheck(item);
              const about = item.translations[0]?.description;
              return (
                <li key={item.id} className="space-y-1 border-t border-line py-3">
                  <div className="flex justify-between gap-4">
                    <h3 dir="auto" className="min-w-0 break-words text-[15px]">
                      {dishNames(item).main}
                    </h3>
                    <span className="narrow whitespace-nowrap">{formatPrice(Number(item.price), venue?.currency)}</span>
                  </div>
                  <p className="text-[13px] text-ink-muted">{item.category}</p>
                  {about && (
                    <p dir="auto" className="w-fit max-w-[75ch] text-start break-words text-ink-muted">
                      {about}
                    </p>
                  )}
                  <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span>{item.allergens.length ? `Contains ${allergenWords(item.allergens)}` : "No allergens listed"}</span>
                    {missing && <span className="chip chip-unverified whitespace-nowrap">{missing}</span>}
                  </p>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}
