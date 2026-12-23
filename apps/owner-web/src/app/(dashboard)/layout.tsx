"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { AppShell, Card, type AppShellProps } from "ui";
import { Logo } from "../../components/Logo";
import { navFor } from "../../lib/nav";
import { VenueProvider, useVenue, useSlugRef } from "../../lib/venue";
import type { FloorResponse } from "../../lib/floor";

/** Red + amber floor tiles for the current venue, polled every 30 s; null until known. */
function useFloorCount(): number | null {
  const { venue } = useVenue();
  const slug = venue?.slug;
  const slugRef = useSlugRef(slug);
  const [count, setCount] = useState<number | null>(null);

  useEffect(() => {
    setCount(null);
    if (!slug) return;
    let seq = 0;
    const load = async () => {
      const mine = ++seq;
      try {
        const res = await fetch(`/api/restaurants/${slug}/floor`);
        if (!res.ok) return;
        const body = (await res.json()) as FloorResponse;
        if (mine === seq && slugRef.current === slug) setCount(body.counts.red + body.counts.amber);
      } catch {
        // keep the last count; the next poll retries
      }
    };
    void load();
    const timer = setInterval(load, 30_000);
    return () => {
      seq++; // drop responses still in flight for this venue
      clearInterval(timer);
    };
  }, [slug, slugRef]);

  return count;
}

/** AppShell with the Floor count; polls once for both the side menu and the phone tabs. */
function DashboardShell(props: Omit<AppShellProps, "groups" | "tabCount">) {
  const count = useFloorCount();
  const { venue } = useVenue();
  // Until the venue is known the staff menu shows, so an owner link never flashes for staff.
  const groups = navFor(venue?.role ?? "staff").map((group) =>
    group.map((item) =>
      item.href === "/floor" && count
        ? {
            ...item,
            label: (
              <>
                {item.label}
                <span className="narrow min-w-[22px] rounded bg-now px-1 text-center text-[13px] text-cream">
                  <span aria-hidden="true">{count}</span>
                  <span className="sr-only">{count === 1 ? "1 table needs someone" : `${count} tables need someone`}</span>
                </span>
              </>
            ),
          }
        : item,
    ),
  );
  return <AppShell groups={groups} tabCount={4} {...props} />;
}

/** The mark with Mise beside it; the phone top bar has no switcher, so it names the venue instead. */
function Brand() {
  const { venue } = useVenue();
  return (
    <Link href="/" className="flex min-h-11 items-center gap-3 font-bold">
      <Logo className="h-6 shrink-0" />
      <span className="hidden text-[22px] lg:inline">Mise</span>
      <span className="truncate text-[17px] lg:hidden">{venue?.name ?? "Mise"}</span>
    </Link>
  );
}

function VenueSwitcher() {
  const { venues, venue, select } = useVenue();
  if (!venue) return null;
  const label = (v: { name: string; city: string | null }) => (v.city ? `${v.name} · ${v.city}` : v.name);
  if (venues.length > 1) {
    return (
      <select
        aria-label="Venue"
        value={venue.slug}
        onChange={(e) => select(e.target.value)}
        className="min-h-11 w-full truncate rounded-[5px] border-0 bg-rail-2 px-1.5 text-cream"
      >
        {venues.map((v) => (
          <option key={v.slug} value={v.slug}>
            {label(v)}
          </option>
        ))}
      </select>
    );
  }
  return <span className="block rounded-[5px] bg-rail-2 px-2.5 py-2.5 text-cream">{label(venue)}</span>;
}

function VenueGate({ children, onSignOut }: { children: React.ReactNode; onSignOut: () => void }) {
  const { error, retry } = useVenue();
  if (error === "unauthorized") return null; // the provider is redirecting to /login
  if (error === "failed") {
    return (
      <Card className="mx-auto mt-12 max-w-md space-y-4 p-6 text-center">
        <p role="alert" className="text-sm text-ink">
          Couldn&apos;t load your restaurants. Try again.
        </p>
        <button onClick={retry} className="btn-primary w-full">
          Retry
        </button>
      </Card>
    );
  }
  if (error !== "no_venues") return <>{children}</>;
  return (
    <Card className="mx-auto mt-12 max-w-md space-y-4 p-6 text-center">
      <p className="text-sm text-ink">This account is not linked to a restaurant yet.</p>
      <button onClick={onSignOut} className="btn-ghost w-full">
        Sign out
      </button>
    </Card>
  );
}

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [demoMode, setDemoMode] = useState(false);

  useEffect(() => {
    fetch("/api/auth/config")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setDemoMode(Boolean(d?.demo_mode)))
      .catch(() => setDemoMode(false));
  }, []);

  const handleLogout = async () => {
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } finally {
      router.push("/login");
    }
  };

  return (
    <VenueProvider>
      <DashboardShell
        currentPath={pathname}
        linkAs={Link}
        banner={
          demoMode && (
            <div className="border-b border-warn-fg/30 bg-warn-bg px-4 py-1.5 text-center text-xs font-semibold text-warn-fg">
              Demo environment: synthetic data
            </div>
          )
        }
        brand={<Brand />}
        switcher={<VenueSwitcher />}
        footer={
          <button onClick={handleLogout} className="min-h-11 w-full text-left font-medium">
            Sign out
          </button>
        }
      >
        <VenueGate onSignOut={handleLogout}>{children}</VenueGate>
      </DashboardShell>
    </VenueProvider>
  );
}
