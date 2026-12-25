"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Logo } from "../../components/Logo";
import { landingPath, type Venue } from "../../lib/venue";

export default function LoginPage() {
  const router = useRouter();
  const [demoMode, setDemoMode] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [demoLoading, setDemoLoading] = useState<"owner" | "staff" | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    async function loadConfig() {
      try {
        const res = await fetch("/api/auth/config");
        if (res.ok) {
          const data = await res.json();
          setDemoMode(Boolean(data.demo_mode));
        }
      } catch {
        // Default to non-demo if config request fails
      }
    }
    loadConfig();
  }, []);

  const handleDemoLogin = async (selectedRole: "owner" | "staff") => {
    setDemoLoading(selectedRole);
    setError(null);
    try {
      const res = await fetch("/api/auth/demo-login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          selectedRole === "staff" ? { role: "staff" } : { role: "owner" },
        ),
      });
      if (!res.ok) {
        if (res.status === 429) {
          throw new Error("Rate limit exceeded: maximum 20 demo logins per minute.");
        }
        throw new Error(`Demo login failed (${res.status})`);
      }
      if (selectedRole === "staff") {
        router.push("/kitchen");
      } else {
        router.push("/");
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setDemoLoading(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);

    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });

      if (!res.ok) {
        if (res.status === 401) {
          throw new Error("Invalid credentials");
        }
        if (res.status === 429) {
          throw new Error("Too many failed attempts. Please wait 5 minutes.");
        }
        const data = await res.json().catch(() => null);
        throw new Error(data?.detail || `Login failed (${res.status})`);
      }

      let venues: Venue[] = [];
      try {
        const r = await fetch("/api/restaurants");
        if (r.ok) venues = ((await r.json()) as { restaurants: Venue[] }).restaurants;
      } catch {
        // Fall through to the dashboard, which handles a missing venue list.
      }
      router.push(landingPath(venues));
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="grid min-h-screen grid-rows-[180px_1fr] bg-paper text-ink lg:grid-cols-2 lg:grid-rows-1">
      <div className="grid place-items-center bg-terracotta text-cream">
        <Logo className="h-24 lg:h-72" />
      </div>
      <main className="mx-auto w-full max-w-[412px] self-center px-4 py-10">
        <h1 className="text-[32px] leading-tight">Sign in to Mise</h1>
        {demoMode && (
          <p role="status" className="mt-2 text-warn-fg">
            Demo environment: synthetic data
          </p>
        )}

        {error && (
          <p role="alert" className="mt-4 rounded-[5px] bg-danger-bg p-3 text-danger-fg">
            {error}
          </p>
        )}

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div className="space-y-1">
            <label htmlFor="email" className="block font-semibold">
              Email
            </label>
            <input
              id="email"
              type="email"
              autoComplete="username"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              disabled={demoLoading !== null}
              className="field"
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="password" className="block font-semibold">
              Password
            </label>
            <input
              id="password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              disabled={demoLoading !== null}
              className="field"
            />
          </div>
          <button
            type="submit"
            disabled={loading || demoLoading !== null || !email.trim() || !password}
            className="btn-primary w-full"
          >
            {loading ? "Signing in…" : "Sign in"}
          </button>
        </form>

        {demoMode && (
          <div className="mt-8 space-y-3 border-t border-line pt-6">
            <h2 className="text-[17px]">Try the demo</h2>
            <button
              type="button"
              onClick={() => handleDemoLogin("owner")}
              disabled={demoLoading !== null}
              className="btn-ghost w-full"
            >
              {demoLoading === "owner" ? "Signing in…" : "Enter as demo owner"}
            </button>
            <button
              type="button"
              onClick={() => handleDemoLogin("staff")}
              disabled={demoLoading !== null}
              className="btn-ghost w-full"
            >
              {demoLoading === "staff" ? "Opening…" : "Open kitchen display (demo staff)"}
            </button>
          </div>
        )}
      </main>
    </div>
  );
}
