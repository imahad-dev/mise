// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, within, fireEvent, render, screen, waitFor } from "@testing-library/react";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
let venue = { slug: "angeethi-house", name: "Angeethi House", branded: false, languages: ["en", "ur"], defaultLanguage: "en" };
vi.mock("./BrandShell", () => ({ useVenue: () => venue }));
vi.mock("../lib/naskh", () => ({ naskh: { variable: "naskh-var" } }));

import { ScanForm } from "./ScanForm";

beforeEach(() => {
  push.mockReset();
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 201 })));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("ScanForm languages", () => {
  it("offers only the venue's languages, each in its own name", () => {
    render(<ScanForm token="t" />);
    expect(screen.getByRole("button", { name: "English" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "اردو" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Italiano|العربية/ })).toBeNull();
  });

  it("shows no picker when the venue has one language", () => {
    venue = { ...venue, languages: ["en"] };
    render(<ScanForm token="t" />);
    expect(screen.queryByRole("button", { name: "English" })).toBeNull();
    expect(screen.queryByText("Language")).toBeNull();
    venue = { ...venue, languages: ["en", "ur"] };
  });

  it("choosing Urdu turns the form right-to-left and sends ur, then opens /ur/menu", async () => {
    const { container } = render(<ScanForm token="t" />);
    fireEvent.click(screen.getByRole("button", { name: "اردو" }));
    expect(container.querySelector('[dir="rtl"][lang="ur"]')).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "نہیں، مینو دکھائیں" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/ur/menu"));
    const body = JSON.parse((fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0][1].body);
    expect(body.language).toBe("ur");
  });

  it("starts on the venue's default language", () => {
    venue = { ...venue, defaultLanguage: "ur" };
    const { container } = render(<ScanForm token="t" />);
    expect(container.querySelector('[dir="rtl"]')).not.toBeNull();
    venue = { ...venue, defaultLanguage: "en" };
  });

  it("No opens the menu in one tap, with no allergies", async () => {
    render(<ScanForm token="t" />);
    expect(screen.queryByRole("button", { name: "Peanuts" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "No, show the menu" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/en/menu"));
    const body = JSON.parse((fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0][1].body);
    expect(body).toMatchObject({ allergens_to_avoid: [], dietary_preferences: [] });
  });

  it("Yes shows the list; once something is picked, No is gone and the choice is sent", async () => {
    render(<ScanForm token="t" />);
    fireEvent.click(screen.getByRole("button", { name: "Yes, or a special diet" }));
    expect(screen.queryByRole("button", { name: "View Menu" })).toBeNull(); // nothing picked yet
    fireEvent.click(screen.getByRole("button", { name: "Peanuts" }));
    fireEvent.click(screen.getByRole("button", { name: "Vegan" }));
    expect(screen.queryByRole("button", { name: "No, show the menu" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "View Menu" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    const body = JSON.parse((fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0][1].body);
    expect(body).toMatchObject({ allergens_to_avoid: ["peanuts"], dietary_preferences: ["vegan"] });
  });

  it("the language buttons form a named group", () => {
    render(<ScanForm token="t" />);
    const group = screen.getByRole("group", { name: "Language" });
    expect(within(group).getAllByRole("button")).toHaveLength(2);
  });

  it("the selected language is announced as pressed", () => {
    render(<ScanForm token="t" />);
    expect(screen.getByRole("button", { name: "English" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: "اردو" }).getAttribute("aria-pressed")).toBe("false");
  });
});
