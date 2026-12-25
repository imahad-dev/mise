"use client";

import React, { useEffect, useState } from "react";
import { VenueProvider } from "../../lib/venue";

export default function KitchenLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const [demoMode, setDemoMode] = useState(false);

  useEffect(() => {
    async function loadConfig() {
      try {
        const res = await fetch("/api/auth/config");
        if (res.ok) {
          const data = await res.json();
          setDemoMode(Boolean(data.demo_mode));
        }
      } catch {
        // Ignore network errors in config
      }
    }
    loadConfig();
  }, []);

  return (
    <div className="min-h-screen bg-espresso text-cream flex flex-col font-sans select-none antialiased">
      {demoMode && (
        <div className="sticky top-0 z-50 bg-warn-bg px-4 py-1.5 text-center text-[13px] font-semibold text-warn-fg">
          Demo environment: synthetic data
        </div>
      )}
      <main className="flex flex-1 flex-col">
        <VenueProvider>{children}</VenueProvider>
      </main>
    </div>
  );
}
