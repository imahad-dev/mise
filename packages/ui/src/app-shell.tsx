"use client";

import React, { useEffect, useRef, useState } from "react";
import { Sheet } from "./sheet";

export interface NavItem {
  href: string;
  label: React.ReactNode;
}

export interface AppShellProps {
  brand: React.ReactNode;
  /** Venue name or picker. Shown in the side menu, and in More on small screens. */
  switcher?: React.ReactNode;
  /** Links in groups, separated by space. */
  groups: NavItem[][];
  /** How many of the first links become phone tabs; the rest go under More. */
  tabCount: number;
  currentPath: string;
  /** Link component, e.g. next/link. Defaults to a plain anchor. */
  linkAs?: React.ElementType;
  banner?: React.ReactNode;
  footer?: React.ReactNode;
  children: React.ReactNode;
}

/** Owner layout: plum side menu from 1024px; below it a top bar and fixed tabs with a More sheet. */
export function AppShell({
  brand,
  switcher,
  groups,
  tabCount,
  currentPath,
  linkAs: Link = "a",
  banner,
  footer,
  children,
}: AppShellProps) {
  const [more, setMore] = useState(false);
  const side = useRef<HTMLElement>(null);
  useEffect(() => {
    // The side menu takes over at 1024px (Tailwind's lg), so More must not stay open above it.
    const wide = window.matchMedia("(min-width: 1024px)");
    const close = () => setMore(false);
    wide.addEventListener("change", close);
    return () => wide.removeEventListener("change", close);
  }, []);
  const items = groups.flat();
  const rest = items.slice(tabCount);
  const isCurrent = (href: string) => href === currentPath || (href !== "/" && currentPath.startsWith(`${href}/`));
  const current = (href: string) => (isCurrent(href) ? "page" : undefined);
  // The focus ring goes inside: tabs touch the screen edges, which would cut an outer one off.
  const tab = (on: boolean) =>
    `flex min-h-[60px] items-center justify-center gap-1.5 border-t-[3px] text-sm focus-visible:-outline-offset-4 focus-visible:outline-terracotta ${
      on ? "border-terracotta font-bold text-terracotta" : "border-transparent font-medium"
    }`;

  return (
    <div className="flex min-h-dvh flex-col bg-paper text-ink print:min-h-0">
      <header className="bg-terracotta px-4 py-2 text-cream lg:hidden print:hidden">{brand}</header>
      <div className="flex flex-1">
        <aside
          ref={side}
          className="sticky top-0 hidden h-dvh w-[200px] shrink-0 flex-col scroll-pb-16 overflow-y-auto bg-terracotta px-3 py-4 text-rail lg:flex print:hidden"
        >
          <div className="px-2.5 text-cream">{brand}</div>
          <div className="mb-5 mt-2">{switcher}</div>
          <nav aria-label="Main" className="flex-1 space-y-5">
            {groups.map((group) => (
              <div key={group[0].href}>
                {group.map((item) => (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={current(item.href)}
                    className={`flex min-h-11 items-center justify-between rounded-[5px] px-2.5 ${
                      isCurrent(item.href) ? "bg-cream font-semibold text-terracotta" : "font-medium hover:bg-rail-2"
                    }`}
                  >
                    {item.label}
                  </Link>
                ))}
              </div>
            ))}
          </nav>
          {/* Stays in view when a short window makes the menu scroll. */}
          <div className="sticky bottom-0 bg-terracotta px-2.5">{footer}</div>
        </aside>
        <div className="min-w-0 flex-1">
          {/* Beside the side menu, not above it: a full-height menu under a banner would hide Sign out. */}
          <div className="print:hidden">{banner}</div>
          <main className="px-4 pb-24 pt-5 sm:px-8 lg:pb-8 print:pb-0">{children}</main>
        </div>
      </div>
      <nav
        aria-label="Main"
        style={{ gridTemplateColumns: `repeat(${tabCount + 1}, minmax(0, 1fr))` }}
        className="fixed inset-x-0 bottom-0 z-40 grid border-t border-line bg-paper pb-[env(safe-area-inset-bottom)] lg:hidden print:hidden"
      >
        {items.slice(0, tabCount).map((item) => (
          <Link key={item.href} href={item.href} aria-current={current(item.href)} className={tab(isCurrent(item.href))}>
            {item.label}
          </Link>
        ))}
        <button
          type="button"
          aria-haspopup="dialog"
          onClick={() => setMore(true)}
          className={tab(rest.some((i) => isCurrent(i.href)))}
        >
          More
        </button>
      </nav>
      <Sheet
        open={more}
        onClose={() => {
          setMore(false);
          // Focus normally returns to More; once the window is wide, More is hidden, so use the side menu.
          if (document.activeElement === document.body) side.current?.querySelector("a")?.focus();
        }}
        title="More"
      >
        {switcher}
        {rest.length > 0 && (
          <ul>
            {rest.map((item) => (
              <li key={item.href}>
                <Link
                  href={item.href}
                  aria-current={current(item.href)}
                  onClick={() => setMore(false)}
                  className={`flex min-h-12 items-center border-b border-line ${isCurrent(item.href) ? "font-bold" : "font-medium"}`}
                >
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
        )}
        {footer}
      </Sheet>
    </div>
  );
}
