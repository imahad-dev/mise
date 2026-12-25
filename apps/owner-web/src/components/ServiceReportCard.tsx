"use client";

import React, { useEffect, useState } from "react";
import { Badge, StatTile } from "ui";
import { apiError } from "../lib/bill";
import {
  ALERT_LABELS,
  STAGE_LABELS,
  formatDuration,
  hourSpan,
  type ServiceReport,
  type Stage,
} from "../lib/service-report";

/** Where a summary's words came from; shared with the 28-day summary on Sales. */
export function SummarySourceChip({ source }: { source: "llm" | "template" }) {
  return (
    <Badge>{source === "llm" ? "Written by AI, every number checked" : "Standard wording, no AI"}</Badge>
  );
}

/** How service went on one day. Mount with key={slug} so a venue switch starts fresh. Owners only: a staff 403 hides the card. */
export function ServiceReportCard({ slug }: { slug: string | undefined }) {
  // "" asks the server for the venue's today; the answer's day then fills the picker.
  const [day, setDay] = useState("");
  const [today, setToday] = useState("");
  const [report, setReport] = useState<ServiceReport | null>(null);
  const [hidden, setHidden] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    // The first answer fills `day`; that report is already loaded, so don't fetch it again.
    if (!slug || (report && report.day === day)) return;
    let live = true; // drop answers for a venue or day no longer shown
    setError(null);
    fetch(`/api/restaurants/${slug}/service-report${day ? `?day=${day}` : ""}`)
      .then(async (res) => {
        if (!live) return;
        if (res.status === 403) return setHidden(true);
        if (!res.ok) throw new Error(await apiError(res));
        const data = (await res.json()) as ServiceReport;
        setReport(data);
        if (!day) {
          setDay(data.day);
          setToday(data.day);
        }
      })
      .catch((err: unknown) => {
        if (live) setError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      live = false;
    };
  }, [slug, day, report]);

  if (hidden) return null;
  const r = report && report.day === day ? report : null;

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="mb-1 text-[17px]">Service report</h2>
          <p className="text-ink-muted">Tables closed on this day, and how long each step took.</p>
        </div>
        <label className="space-y-1 text-[13px] text-ink-muted">
          <span className="block">Day</span>
          <input
            type="date"
            className="field"
            value={day}
            max={today || undefined}
            onChange={(e) => e.target.value && setDay(e.target.value)}
          />
        </label>
      </div>

      {error && (
        <p role="alert" className="rounded-[5px] bg-danger-bg p-3 text-danger-fg">
          {error}
        </p>
      )}

      {!r ? (
        !error && <p className="text-ink-muted">Loading…</p>
      ) : r.tables_served === 0 ? (
        <p className="text-ink-muted">No tables served on this day.</p>
      ) : (
        <>
          <div className="space-y-2">
            <SummarySourceChip source={r.summary_source} />
            <p className="max-w-[75ch]">{r.summary}</p>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <StatTile label="Tables served" value={String(r.tables_served)} />
            <StatTile label="Average time per table" value={formatDuration(r.average_table_seconds)} />
            <StatTile
              label="Busiest hour"
              value={r.busiest_hour === null ? "–" : hourSpan(r.busiest_hour)}
            />
          </div>

          <div className="grid gap-x-12 gap-y-4 lg:grid-cols-2">
            <div>
              <h3 className="text-[15px]">Average wait</h3>
              <dl className="mt-1">
                {(Object.keys(STAGE_LABELS) as Stage[]).map((s) => (
                  <div key={s} className="flex justify-between gap-4 border-t border-line py-2">
                    <dt>{STAGE_LABELS[s]}</dt>
                    <dd className="narrow whitespace-nowrap">{formatDuration(r.average_wait_seconds[s])}</dd>
                  </div>
                ))}
              </dl>
            </div>
            <div>
              <h3 className="text-[15px]">Red alerts</h3>
              <dl className="mt-1">
                {(Object.keys(ALERT_LABELS) as (keyof ServiceReport["alerts"])[]).map((k) => (
                  <div key={k} className="flex justify-between gap-4 border-t border-line py-2">
                    <dt>{ALERT_LABELS[k]}</dt>
                    <dd className="narrow">{r.alerts[k]}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </div>

          {r.slowest_hour && (
            <p>
              Slowest hour: {hourSpan(r.slowest_hour.hour)}, {formatDuration(r.slowest_hour.average_table_seconds)} per
              table
              {r.slowest_hour.slowest_stage && `; slowest step: ${STAGE_LABELS[r.slowest_hour.slowest_stage]}`}
            </p>
          )}
        </>
      )}

      {r && (r.simulated_sittings > 0 || r.closed_without_bill > 0) && (
        <div className="text-[13px] text-ink-muted">
          {r.simulated_sittings > 0 && <p>Simulated tables: {r.simulated_sittings}</p>}
          {r.closed_without_bill > 0 && <p>Closed without a bill: {r.closed_without_bill}</p>}
        </div>
      )}
    </section>
  );
}
