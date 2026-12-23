import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AppShell, type NavItem } from "./app-shell";

const groups: NavItem[][] = [
  [
    { href: "/", label: "Today" },
    { href: "/floor", label: "Floor" },
  ],
  [
    { href: "/sales", label: "Sales" },
    { href: "/menu", label: "Menu" },
  ],
];

describe("AppShell", () => {
  const out = renderToStaticMarkup(
    <AppShell
      brand={<span>Mise</span>}
      switcher={<span>Venue</span>}
      groups={groups}
      tabCount={2}
      currentPath="/menu/ingest"
      footer={<button>Sign out</button>}
    >
      <p>page</p>
    </AppShell>,
  );

  it("renders every link and the page", () => {
    for (const text of ["Today", "Floor", "Sales", "Menu", "More", "page"]) expect(out).toContain(text);
  });

  it("marks a page current for its own sub-pages, and never marks Today for them", () => {
    // side menu + More sheet each mark /menu once
    expect(out.match(/aria-current="page"/g)).toHaveLength(2);
    expect(out).toMatch(/href="\/menu"[^>]*aria-current="page"/);
    expect(out).not.toMatch(/href="\/"[^>]*aria-current="page"/);
  });

  it("offers the venue and sign out in the side menu and in More", () => {
    expect(out.match(/Venue/g)).toHaveLength(2);
    expect(out.match(/Sign out/g)).toHaveLength(2);
  });
});
