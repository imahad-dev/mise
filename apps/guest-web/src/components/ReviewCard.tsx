"use client";

import React, { useEffect, useRef, useState } from "react";
import { Button } from "ui";
import { getDictionary } from "../i18n";
import type { GuestReview } from "../lib/pay";

/** The API's 409 detail for a second review (services/api/src/services/reviews.py). */
const ALREADY_SENT = "You have already sent a review";

const Thumb = ({ down = false }: { down?: boolean }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true" className={`h-5 w-5 fill-current ${down ? "rotate-180" : ""}`}>
    <path d="M1 21h4V9H1v12zm22-11c0-1.1-.9-2-2-2h-6.31l.95-4.57.03-.32c0-.41-.17-.79-.44-1.06L14.17 1 7.59 7.59C7.22 7.95 7 8.45 7 9v10c0 1.1.9 2 2 2h9c.83 0 1.54-.5 1.84-1.22l3.02-7.05c.09-.23.14-.47.14-.73v-2z" />
  </svg>
);

/** Private stars, dish thumbs and a comment. The Google link never depends on the rating. */
export function ReviewCard({ lang, orderId, review }: { lang: string; orderId: string; review: GuestReview }) {
  const dict = getDictionary(lang).review;
  const [stars, setStars] = useState(0);
  const [liked, setLiked] = useState<Record<string, boolean | undefined>>({});
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [done, setDone] = useState(false);
  const sent = done || review.sent;
  const thanks = useRef<HTMLParagraphElement>(null);

  // Sending removes the form, and focus with it. Not on a page that loads already sent, nor if the guest has moved on.
  useEffect(() => {
    if (done && document.activeElement === document.body) thanks.current?.focus();
  }, [done]);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFailed(false);
    try {
      const res = await fetch(`/api/guest/bill/review?order_id=${encodeURIComponent(orderId)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          stars,
          dishes: review.dishes.flatMap(({ menu_item_id }) => {
            const vote = liked[menu_item_id];
            return vote === undefined ? [] : [{ menu_item_id, liked: vote }];
          }),
          comment,
        }),
      });
      const detail = res.status === 409 ? ((await res.json().catch(() => null)) as { detail?: unknown } | null)?.detail : null;
      if (res.ok || detail === ALREADY_SENT) setDone(true);
      else setFailed(true);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  const thumb = (id: string, dish: string, vote: boolean) => (
    <button
      type="button"
      aria-label={(vote ? dict.liked : dict.disliked).replace("{dish}", () => dish)}
      aria-pressed={liked[id] === vote}
      onClick={() => setLiked({ ...liked, [id]: liked[id] === vote ? undefined : vote })}
      className={`flex h-11 w-11 items-center justify-center rounded-full border ${
        liked[id] === vote ? "border-terracotta bg-terracotta text-cream" : "border-line text-ink-muted"
      }`}
    >
      <Thumb down={!vote} />
    </button>
  );

  return (
    <section className="p-5 rounded-2xl bg-card border border-line text-ink space-y-4">
      {!sent && (
        <form onSubmit={send} className="space-y-4">
          <fieldset>
            <legend className="text-lg font-semibold">{dict.title}</legend>
            <div className="mt-2 flex">
              {[1, 2, 3, 4, 5].map((n) => (
                <label
                  key={n}
                  className="relative flex h-12 w-12 cursor-pointer items-center justify-center rounded-lg has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-terracotta"
                >
                  <input
                    type="radio"
                    name="stars"
                    value={n}
                    checked={stars === n}
                    onChange={() => setStars(n)}
                    aria-label={dict.star.replace("{n}", String(n))}
                    className="sr-only"
                  />
                  <span aria-hidden="true" className={`text-4xl leading-none ${n <= stars ? "text-terracotta" : "text-ink-muted"}`}>
                    {n <= stars ? "★" : "☆"}
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          {stars > 0 && (
            <>
              <div>
                <p className="text-sm font-semibold">{dict.dishes}</p>
                <ul className="divide-y divide-line">
                  {review.dishes.map((d) => (
                    <li key={d.menu_item_id} className="flex items-center justify-between gap-3 py-2 text-sm">
                      <span>{d.name}</span>
                      <span className="flex shrink-0 gap-2">
                        {thumb(d.menu_item_id, d.name, true)}
                        {thumb(d.menu_item_id, d.name, false)}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
              <label className="block space-y-1 text-sm">
                <span className="font-semibold">{dict.comment}</span>
                <textarea
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  maxLength={500}
                  rows={3}
                  dir={comment ? "auto" : undefined} // empty "auto" is left-to-right even on an RTL page
                  className="w-full rounded-lg border border-line bg-paper px-3 py-2 text-base"
                />
              </label>
              <p className="text-xs text-ink-muted">{dict.private}</p>
              {failed && (
                <p role="alert" className="text-sm text-danger-fg">
                  {dict.failed}
                </p>
              )}
              <Button type="submit" className="w-full" disabled={busy}>
                {busy ? dict.sending : dict.send}
              </Button>
            </>
          )}
        </form>
      )}
      {/* Always mounted, so a screen reader hears it change. */}
      <p ref={thanks} tabIndex={-1} role="status" className={sent ? "text-lg font-semibold outline-none" : "sr-only"}>
        {sent ? dict.thanks : ""}
      </p>
      {review.google_url && (
        <a
          href={review.google_url}
          target="_blank"
          rel="noopener noreferrer"
          className="btn-ghost inline-flex min-h-11 w-full items-center justify-center"
        >
          {dict.google}
        </a>
      )}
    </section>
  );
}
