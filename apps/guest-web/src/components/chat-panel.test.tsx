// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ChatPanel } from "./chat-panel";

const venue = vi.hoisted(() => ({ slug: "angeethi-house", name: "Tikka Town", languages: ["en"] as string[] }));
vi.mock("./BrandShell", () => ({ useVenue: () => venue }));

class FakeRecognition {
  static last: FakeRecognition | null = null;
  lang = "";
  interimResults = false;
  continuous = true;
  onresult: ((e: unknown) => void) | null = null;
  onerror: ((e: { error: string }) => void) | null = null;
  onend: (() => void) | null = null;
  constructor() {
    FakeRecognition.last = this;
  }
  start() {}
  stop() {
    this.onend?.();
  }
  abort() {}
  hear(text: string) {
    this.onresult?.({ results: [Object.assign([{ transcript: text }], { isFinal: true })] });
    this.onend?.();
  }
}

class FakeUtterance {
  lang = "";
  voice: unknown = null;
  onend: (() => void) | null = null;
  onerror: ((e: { error: string }) => void) | null = null;
  constructor(public text: string) {}
}

const reply = {
  reply: "Our Lamb Chops is the kitchen's signature.",
  dishes: [{ id: "d1", name: "Lamb Chops", price: "£14.50", serves: "1", signature: true }],
  source: "model",
};
const w = window as unknown as Record<string, unknown>;

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  delete w.SpeechRecognition;
  FakeRecognition.last = null;
  venue.languages = ["en"];
  sessionStorage.clear();
});

const open = (name = "Ask Tikka Town") => fireEvent.click(screen.getByRole("button", { name }));
const type = (text: string) => {
  fireEvent.change(screen.getByPlaceholderText(/Ask about dishes/), { target: { value: text } });
  fireEvent.click(screen.getByRole("button", { name: "Send" }));
};

describe("ChatPanel waiter", () => {
  it("hides the mic without speech support but still types", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(reply))));
    render(<ChatPanel locale="en" onSeeDish={() => {}} />);
    open();
    expect(screen.queryByRole("button", { name: "Talk to your waiter" })).toBeNull();
    type("best?");
    await waitFor(() => expect(screen.getByText(reply.reply)).toBeTruthy());
  });

  it("listens in the page language, sends what it heard and offers the dish", async () => {
    w.SpeechRecognition = FakeRecognition;
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(reply)));
    vi.stubGlobal("fetch", fetchMock);
    const onSeeDish = vi.fn();
    render(<ChatPanel locale="ar" onSeeDish={onSeeDish} />);
    open("اسأل Tikka Town");
    fireEvent.click(await screen.findByRole("button", { name: "تحدّث مع النادل" }));
    expect(FakeRecognition.last!.lang).toBe("ar-AE");
    act(() => FakeRecognition.last!.hear("ما هو أفضل طبق؟"));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(String(init.body))).toEqual({ message: "ما هو أفضل طبق؟" });
    fireEvent.click(await screen.findByRole("button", { name: "عرض Lamb Chops" }));
    expect(onSeeDish).toHaveBeenCalledWith("d1");
  });

  it("sends at most 500 characters so a long voice transcript is not refused", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(reply)));
    vi.stubGlobal("fetch", fetchMock);
    render(<ChatPanel locale="en" onSeeDish={() => {}} />);
    open();
    type("a".repeat(600));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(String(init.body)).message).toBe("a".repeat(500));
  });

  it("shows a dish card with the server's price, serves and top pick, and adds on tap", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(reply))));
    const onAddDish = vi.fn();
    render(<ChatPanel locale="en" onSeeDish={() => {}} onAddDish={onAddDish} />);
    open();
    type("best?");
    const card = await screen.findByRole("group", { name: "Lamb Chops" });
    expect(card.textContent).toContain("£14.50");
    expect(card.textContent).toContain("Serves 1");
    expect(card.textContent).toContain("Top pick");
    fireEvent.click(screen.getByRole("button", { name: "Add Lamb Chops" }));
    expect(onAddDish).toHaveBeenCalledWith("d1");
  });

  it("shows the card without buttons where there is no menu", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(reply))));
    render(<ChatPanel locale="en" />);
    open();
    type("best?");
    await screen.findByRole("group", { name: "Lamb Chops" });
    expect(screen.queryByRole("button", { name: "Add Lamb Chops" })).toBeNull();
    expect(screen.queryByRole("button", { name: "See Lamb Chops" })).toBeNull();
  });

  it("says so when the microphone is refused", async () => {
    w.SpeechRecognition = FakeRecognition;
    vi.stubGlobal("fetch", vi.fn());
    render(<ChatPanel locale="en" />);
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Talk to your waiter" }));
    act(() => {
      FakeRecognition.last!.onerror?.({ error: "not-allowed" });
      FakeRecognition.last!.onend?.();
    });
    expect(
      screen.getByText("Allow the microphone to talk to your waiter, or type your question."),
    ).toBeTruthy();
  });

  it("says to type when the browser's speech service fails, not that it misheard", async () => {
    w.SpeechRecognition = FakeRecognition;
    vi.stubGlobal("fetch", vi.fn());
    render(<ChatPanel locale="en" />);
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Talk to your waiter" }));
    act(() => {
      FakeRecognition.last!.onerror?.({ error: "network" });
      FakeRecognition.last!.onend?.();
    });
    expect(screen.getByText("Voice input isn't working in this browser — please type your question.")).toBeTruthy();
  });

  it("hides the mic on an insecure address, where browsers refuse it", async () => {
    w.SpeechRecognition = FakeRecognition;
    vi.stubGlobal("isSecureContext", false);
    render(<ChatPanel locale="en" />);
    open();
    await screen.findByPlaceholderText(/Ask about dishes/);
    expect(screen.queryByRole("button", { name: "Talk to your waiter" })).toBeNull();
  });

  it("shows the reply as text when the phone has no voice for the language", async () => {
    vi.stubGlobal("speechSynthesis", { getVoices: () => [{ lang: "fr-FR" }], speak: vi.fn(), cancel: vi.fn() });
    vi.stubGlobal("SpeechSynthesisUtterance", FakeUtterance);
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(reply))));
    render(<ChatPanel locale="en" />);
    open();
    type("best?");
    await waitFor(() => expect(screen.getByText("Voice not available on this phone")).toBeTruthy());
  });

  it("never adds by voice", async () => {
    w.SpeechRecognition = FakeRecognition;
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(reply))));
    const onAddDish = vi.fn();
    render(<ChatPanel locale="en" onSeeDish={() => {}} onAddDish={onAddDish} />);
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Talk to your waiter" }));
    act(() => FakeRecognition.last!.hear("add the lamb chops"));
    await screen.findByRole("group", { name: "Lamb Chops" });
    expect(onAddDish).not.toHaveBeenCalled();
  });

  it("sends nothing after unmount and stops the phone's speech", async () => {
    w.SpeechRecognition = FakeRecognition;
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const synth = { getVoices: () => [], speak: vi.fn(), cancel: vi.fn() };
    vi.stubGlobal("speechSynthesis", synth);
    const { unmount } = render(<ChatPanel locale="en" />);
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Talk to your waiter" }));
    const rec = FakeRecognition.last!;
    const abort = vi.spyOn(rec, "abort").mockImplementation(() => rec.onend?.());
    act(() => rec.onresult?.({ results: [Object.assign([{ transcript: "hello" }], { isFinal: true })] }));
    unmount();
    expect(abort).toHaveBeenCalled();
    expect(synth.cancel).toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("speaks with the language alone when voices have not loaded yet", async () => {
    const synth = { getVoices: () => [], speak: vi.fn(), cancel: vi.fn() };
    vi.stubGlobal("speechSynthesis", synth);
    vi.stubGlobal("SpeechSynthesisUtterance", FakeUtterance);
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(reply))));
    render(<ChatPanel locale="en" />);
    open();
    type("best?");
    await screen.findByRole("group", { name: "Lamb Chops" });
    const spoken = synth.speak.mock.calls.map((c) => c[0] as FakeUtterance).find((u) => u.text === reply.reply)!;
    expect(spoken.lang).toBe("en-GB");
    expect(screen.queryByText("Voice not available on this phone")).toBeNull();
  });

  it("says the assistant is unavailable when the request fails", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new Error("down"))));
    render(<ChatPanel locale="en" />);
    open();
    type("best?");
    await waitFor(() => expect(screen.getByText("Unable to connect to assistant.")).toBeTruthy());
  });

  it("does not speak when read-aloud is off", async () => {
    const synth = { getVoices: () => [{ lang: "en-GB" }], speak: vi.fn(), cancel: vi.fn() };
    vi.stubGlobal("speechSynthesis", synth);
    vi.stubGlobal("SpeechSynthesisUtterance", FakeUtterance);
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(reply))));
    render(<ChatPanel locale="en" />);
    open();
    fireEvent.click(screen.getByRole("button", { name: "Read replies aloud" }));
    type("best?");
    await screen.findByRole("group", { name: "Lamb Chops" });
    expect(synth.speak).not.toHaveBeenCalled();
  });

  it("scrolls the log to the start of the newest message", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(reply))));
    // jsdom has no layout: each message sits 100px below the last.
    const top = vi.spyOn(HTMLElement.prototype, "offsetTop", "get").mockImplementation(function (this: HTMLElement) {
      const log = this.parentElement;
      return log?.getAttribute("role") === "log" ? Array.from(log.children).indexOf(this) * 100 : 0;
    });
    render(<ChatPanel locale="en" onSeeDish={() => {}} />);
    open();
    type("best?");
    await waitFor(() => expect(screen.getByText(reply.reply)).toBeTruthy());
    // question at 0, reply at 100: the reply's top, so its text shows above its dish card
    expect(screen.getByRole("log").scrollTop).toBe(100);
    top.mockRestore();
  });

  it("shows a code-built reply like any other", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ ...reply, source: "code" }))));
    render(<ChatPanel locale="en" />);
    open();
    type("best?");
    await waitFor(() => expect(screen.getByText(reply.reply)).toBeTruthy());
  });
  it("offers the venue's other language and switches the visit to it, keeping the chat", async () => {
    venue.languages = ["en", "ur"];
    const fetchMock = vi.fn(async (url: string) =>
      url === "/api/guest/chat" ? new Response(JSON.stringify(reply)) : new Response("{}"),
    );
    vi.stubGlobal("fetch", fetchMock);
    render(<ChatPanel locale="en" />);
    open();
    type("best?");
    await screen.findByText(reply.reply);
    fireEvent.click(screen.getByRole("button", { name: "اردو" }));
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith("/api/guest/session", expect.objectContaining({ method: "PATCH" })),
    );
    const [, init] = fetchMock.mock.calls.find(([u]) => u === "/api/guest/session") as unknown as [string, RequestInit];
    expect(JSON.parse(String(init.body))).toEqual({ language: "ur" });
    await waitFor(() => expect(JSON.parse(sessionStorage.getItem("mise:waiter:angeethi-house")!).open).toBe(true));
    const kept = JSON.parse(sessionStorage.getItem("mise:waiter:angeethi-house")!);
    expect(kept.messages.at(-1).text).toBe(reply.reply);
  });

  it("shows no language chip for a one-language venue", async () => {
    render(<ChatPanel locale="en" />);
    open();
    await screen.findByPlaceholderText(/Ask about dishes/);
    expect(screen.queryByRole("button", { name: "اردو" })).toBeNull();
  });

  it("reopens with the kept conversation after a language switch", async () => {
    sessionStorage.setItem(
      "mise:waiter:angeethi-house",
      JSON.stringify({ open: true, messages: [{ sender: "assistant", text: "Kept answer", dishes: [] }] }),
    );
    render(<ChatPanel locale="en" />);
    expect(await screen.findByText("Kept answer")).toBeTruthy();
  });
  it("keeps the conversation through StrictMode's double effects", async () => {
    const kept = { open: true, messages: [{ sender: "assistant", text: "Kept answer", dishes: [] }] };
    sessionStorage.setItem("mise:waiter:angeethi-house", JSON.stringify(kept));
    render(
      <React.StrictMode>
        <ChatPanel locale="en" />
      </React.StrictMode>,
    );
    expect(await screen.findByText("Kept answer")).toBeTruthy();
    expect(JSON.parse(sessionStorage.getItem("mise:waiter:angeethi-house")!).messages).toEqual(kept.messages);
  });
});
