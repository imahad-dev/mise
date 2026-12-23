"use client";

import React, { useEffect, useState } from "react";
import { Card, PageHeader, StatTile } from "ui";
import { localDateTime } from "../../../lib/bill";
import { useVenue } from "../../../lib/venue";

/** Mirrors OwnerReviewsResponse in services/api/src/schemas/reviews.py. */
interface Reviews {
  timezone: string;
  summary: { count: number; average: string | null };
  disliked: { name: string; down: number; up: number }[];
  reviews: {
    stars: number;
    comment: string | null;
    created_at: string;
    table_label: string | null;
    dishes: { name: string; liked: boolean }[];
  }[];
}

const names = (dishes: { name: string; liked: boolean }[], liked: boolean) =>
  dishes.filter((d) => d.liked === liked).map((d) => d.name).join(", ");

export default function ReviewsPage() {
  const slug = useVenue().venue?.slug;
  const [data, setData] = useState<Reviews | null>(null);
  const [problem, setProblem] = useState<"owners" | "failed" | null>(null);

  useEffect(() => {
    if (!slug) return;
    let cancelled = false;
    setData(null);
    setProblem(null);
    fetch(`/api/restaurants/${slug}/reviews`)
      .then(async (r) => {
        const body = r.ok ? ((await r.json()) as Reviews) : null;
        if (cancelled) return;
        if (body) setData(body);
        else setProblem(r.status === 403 ? "owners" : "failed");
      })
      .catch(() => {
        if (!cancelled) setProblem("failed");
      });
    return () => {
      cancelled = true;
    };
  }, [slug]);

  return (
    <div className="space-y-6">
      <PageHeader title="Reviews" subtitle="Private feedback guests leave after they pay." />
      {problem === "owners" && <Card>Only owners can see reviews.</Card>}
      {problem === "failed" && (
        <p role="alert" className="text-sm text-danger-fg">
          Couldn&apos;t load reviews. Reload to try again.
        </p>
      )}
      {!data && !problem && <p className="text-sm text-ink-muted">Loading reviews…</p>}
      {data && data.reviews.length === 0 && <Card>No reviews yet. Guests can leave one after they pay.</Card>}
      {data && data.reviews.length > 0 && (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <StatTile label="Average rating" value={data.summary.average ?? "—"} sub="Out of 5, last 30 days" />
            <StatTile label="Reviews" value={data.summary.count} sub="Last 30 days" />
          </div>
          {data.disliked.length > 0 && (
            <Card className="space-y-2">
              <h2 className="text-lg font-semibold text-ink">Dishes guests didn&apos;t like</h2>
              <p className="text-xs text-ink-muted">Last 30 days</p>
              <ul className="divide-y divide-line text-sm">
                {data.disliked.map((d, i) => (
                  <li key={i} className="flex justify-between gap-3 py-2">
                    <span>{d.name}</span>
                    <span className="text-ink-muted">{`${d.down} didn't like it, ${d.up} liked it`}</span>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          <section className="space-y-3">
            <h2 className="text-lg font-semibold text-ink">Latest reviews</h2>
            <ul className="space-y-3">
              {data.reviews.map((r, i) => (
                <li key={i}>
                  <Card className="space-y-2 text-sm">
                    <div className="flex flex-wrap justify-between gap-2">
                      <span className="font-semibold">{`${r.stars} of 5 stars`}</span>
                      <span className="text-ink-muted">
                        {[r.table_label, localDateTime(r.created_at, data.timezone)].filter(Boolean).join(" · ")}
                      </span>
                    </div>
                    {r.comment && (
                      <p dir="auto" className="text-start whitespace-pre-wrap break-words">
                        {r.comment}
                      </p>
                    )}
                    {names(r.dishes, true) && <p className="text-ink-muted">{`Liked: ${names(r.dishes, true)}`}</p>}
                    {names(r.dishes, false) && <p className="text-ink-muted">{`Didn't like: ${names(r.dishes, false)}`}</p>}
                  </Card>
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
    </div>
  );
}
