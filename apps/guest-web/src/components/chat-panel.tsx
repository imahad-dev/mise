"use client";

import React, { useEffect, useRef, useState } from "react";
import { getDictionary, withVenue } from "../i18n";
import { useVenue } from "./BrandShell";
import { LANGUAGE_NAMES, isGuestLanguage } from "../i18n/languages";
import { figureParts } from "../lib/figure";
import { servesTemplate } from "../lib/serves";
import { pathInLanguage } from "../lib/switch-language";
import {
  pickVoice,
  readSpeakOn,
  recognitionCtor,
  speechLang,
  transcriptOf,
  writeSpeakOn,
  type RecognitionLike,
} from "../lib/speech";

export interface ChatPanelProps {
  locale?: string;
  /** Placed by the parent (e.g. in the menu's bottom stack) instead of floating over the page. */
  docked?: boolean;
  /** Opens a dish's normal sheet. Without it the dish cards carry no "See" button. */
  onSeeDish?: (id: string) => void;
  /** Does what the menu's "+" does for the dish. Without it the dish cards carry no "Add" button. */
  onAddDish?: (id: string) => void;
}

interface WaiterDish {
  id: string;
  name: string;
  price: string;
  serves?: string | null;
  signature?: boolean;
}

interface ChatMessage {
  sender: "user" | "assistant";
  text: string;
  dishes?: WaiterDish[];
  noVoice?: boolean;
}

export function ChatPanel({ locale = "en", docked = false, onSeeDish, onAddDish }: ChatPanelProps) {
  const dict = getDictionary(locale);
  const venue = useVenue();
  const name = venue.name;
  const otherLanguages = (venue.languages ?? []).filter(isGuestLanguage).filter((l) => l !== locale);
  const chatKey = `mise:waiter:${venue.slug}`;
  const title = withVenue(dict.ui.chatTitle, name);
  const [isOpen, setIsOpen] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  // Decided after mount so the server render and the first client render agree.
  const [canListen, setCanListen] = useState(false);
  const [listening, setListening] = useState(false);
  const [heard, setHeard] = useState("");
  const [speechNote, setSpeechNote] = useState<string | null>(null);
  const [speakOn, setSpeakOn] = useState(true);
  const [speaking, setSpeaking] = useState(false);
  const recRef = useRef<RecognitionLike | null>(null);
  const uttRef = useRef<SpeechSynthesisUtterance | null>(null);
  const speakOnRef = useRef(true);
  const busyRef = useRef(false);
  const logRef = useRef<HTMLDivElement | null>(null);
  // State, not a ref: StrictMode re-runs effects before re-rendering, and a ref would let the first pass write [] over the kept chat.
  const [restored, setRestored] = useState(false);

  // The chat kept by a language switch (or a reload) comes back once, after mount.
  useEffect(() => {
    try {
      const kept = JSON.parse(sessionStorage.getItem(chatKey) ?? "null");
      if (Array.isArray(kept?.messages)) setMessages(kept.messages);
      if (kept?.open) setIsOpen(true);
    } catch {
      // Storage blocked or corrupt: start a fresh chat.
    }
    setRestored(true);
  }, [chatKey]);

  useEffect(() => {
    if (!restored) return; // never overwrite the kept chat before it is in state
    try {
      sessionStorage.setItem(chatKey, JSON.stringify({ open: false, messages }));
    } catch {
      // Storage blocked: the chat just won't survive a reload.
    }
  }, [messages, chatKey, restored]);

  // Show the newest message from its top, so a reply's words come into view before its dish cards.
  useEffect(() => {
    const log = logRef.current;
    const last = log?.lastElementChild as HTMLElement | null | undefined;
    if (log && last) log.scrollTop = last.offsetTop;
  }, [messages]);

  /** Stops listening without letting the recogniser's late events send anything. */
  const stopListening = () => {
    const r = recRef.current;
    if (!r) return;
    r.onend = r.onerror = r.onresult = null;
    recRef.current = null;
    r.abort();
  };

  useEffect(() => {
    // Browsers refuse the mic on a plain-http address, so the button could never work there.
    setCanListen(recognitionCtor() !== null && window.isSecureContext !== false);
    const on = readSpeakOn();
    setSpeakOn(on);
    speakOnRef.current = on;
    window.speechSynthesis?.getVoices(); // starts the voice list loading
    return () => {
      stopListening();
      window.speechSynthesis?.cancel();
    };
  }, []);

  if (hidden) {
    return null;
  }

  /** iOS only speaks after a tap: a silent utterance inside the gesture unlocks the later reply. */
  const unlockSpeech = () => {
    const synth = window.speechSynthesis;
    if (speakOnRef.current && synth && typeof SpeechSynthesisUtterance !== "undefined") {
      synth.speak(new SpeechSynthesisUtterance(""));
    }
  };

  /** Reads the reply aloud; false when this phone has voices but none for the page language. */
  const speak = (text: string): boolean => {
    const synth = window.speechSynthesis;
    if (!synth || typeof SpeechSynthesisUtterance === "undefined") return false;
    const tag = speechLang(locale);
    const voices = synth.getVoices();
    const voice = voices.length ? pickVoice(voices, tag) : null;
    if (voices.length && !voice) return false;
    const utterance = new SpeechSynthesisUtterance(text);
    if (voice) utterance.voice = voice;
    utterance.lang = voice?.lang ?? tag;
    const done = () => {
      if (uttRef.current === utterance) {
        uttRef.current = null;
        setSpeaking(false);
      }
    };
    utterance.onend = done;
    utterance.onerror = (e) => {
      done();
      if (e.error === "language-unavailable" || e.error === "voice-unavailable") {
        setMessages((prev) => {
          const k = prev.length - 1;
          return k >= 0 && prev[k].sender === "assistant" ? prev.map((m, n) => (n === k ? { ...m, noVoice: true } : m)) : prev;
        });
      }
    };
    uttRef.current = utterance;
    synth.cancel();
    synth.speak(utterance);
    setSpeaking(true);
    return true;
  };

  const stopSpeaking = () => {
    uttRef.current = null;
    window.speechSynthesis?.cancel();
    setSpeaking(false);
  };

  const closePanel = () => {
    stopListening();
    setListening(false);
    setHeard("");
    stopSpeaking();
    setIsOpen(false);
  };

  const send = async (query: string) => {
    if (!query || busyRef.current) return;
    busyRef.current = true;
    setMessages((prev) => [...prev, { sender: "user", text: query }]);
    setInput("");
    setIsLoading(true);
    try {
      const res = await fetch("/api/guest/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: query.slice(0, 500) }), // the API refuses more
      });
      if (res.status === 404 || res.status === 503) {
        setHidden(true);
        return;
      }
      if (res.ok) {
        const data: { reply: string; dishes?: WaiterDish[] } = await res.json();
        const noVoice = speakOnRef.current && !speak(data.reply);
        setMessages((prev) => [...prev, { sender: "assistant", text: data.reply, dishes: data.dishes ?? [], noVoice }]);
      } else {
        setMessages((prev) => [...prev, { sender: "assistant", text: dict.ui.chatUnavailable }]);
      }
    } catch {
      setMessages((prev) => [...prev, { sender: "assistant", text: dict.ui.chatOffline }]);
    } finally {
      busyRef.current = false;
      setIsLoading(false);
    }
  };

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault();
    unlockSpeech();
    void send(input.trim());
  };

  /** One tap, one question: listens until a pause (or a second tap), then sends. */
  const toggleMic = () => {
    if (recRef.current) {
      recRef.current.stop();
      return;
    }
    unlockSpeech();
    const Recognition = recognitionCtor();
    if (!Recognition) return;
    stopSpeaking();
    const rec = new Recognition();
    rec.lang = speechLang(locale);
    rec.interimResults = true;
    rec.continuous = false;
    let text = "";
    let failed = false;
    rec.onresult = (e) => {
      text = transcriptOf(e.results);
      setHeard(text);
    };
    rec.onerror = (e) => {
      failed = true;
      // The browser's own speech service failing (e.g. Edge with Windows online speech recognition off) is not a mishearing.
      const unavailable = ["network", "service-not-allowed", "language-not-supported", "audio-capture"].includes(e.error);
      setSpeechNote(
        e.error === "not-allowed" ? dict.ui.waiterMicBlocked : unavailable ? dict.ui.waiterVoiceUnavailable : dict.ui.waiterNotHeard,
      );
    };
    rec.onend = () => {
      recRef.current = null;
      setListening(false);
      setHeard("");
      if (text.trim()) void send(text.trim());
      else if (!failed) setSpeechNote(dict.ui.waiterNotHeard);
    };
    recRef.current = rec;
    setSpeechNote(null);
    setListening(true);
    try {
      rec.start();
    } catch {
      recRef.current = null;
      setListening(false);
      setSpeechNote(dict.ui.waiterNotHeard);
    }
  };

  /** The guest's other language for the rest of the visit: the server checks the venue offers it. */
  const switchLanguage = async (code: string) => {
    stopListening();
    setListening(false);
    stopSpeaking();
    const res = await fetch("/api/guest/session", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ language: code }),
    }).catch(() => null);
    if (!res?.ok) return;
    try {
      sessionStorage.setItem(chatKey, JSON.stringify({ open: true, messages }));
    } catch {
      // Storage blocked: the page still switches, with a fresh chat.
    }
    window.location.assign(pathInLanguage(window.location.pathname, code) + window.location.search);
  };

  const toggleSpeak = () => {
    const next = !speakOn;
    setSpeakOn(next);
    speakOnRef.current = next;
    writeSpeakOn(next);
    if (!next) stopSpeaking();
  };

  return (
    <div className={docked ? "relative" : "fixed start-4 bottom-4 z-40"}>
      {!isOpen ? (
        <button
          onClick={() => setIsOpen(true)}
          className="flex h-12 w-12 items-center justify-center rounded-full bg-terracotta text-cream shadow-lg shadow-ink/10 transition-all hover:bg-terracotta-strong active:scale-95"
          aria-label={title}
          title={title}
        >
          <svg className="h-5 w-5 fill-current" viewBox="0 0 20 20" aria-hidden="true">
            <path d="M2 5a2 2 0 012-2h12a2 2 0 012 2v8a2 2 0 01-2 2H6.414l-2.707 2.707A1 1 0 012 17V5z" />
          </svg>
        </button>
      ) : (
        // Fits a 320 px phone: never wider than the screen minus its gutters, never taller than the space above the order bar. On a short
        // phone the middle scrolls: the title with its close button and the typing box always stay in view.
        <div className={`${docked ? "absolute bottom-0 start-0 " : ""}w-[min(20rem,calc(100vw-2rem))] sm:w-96 rounded-2xl bg-card border border-line shadow-2xl flex flex-col max-h-[min(560px,calc(100dvh-18rem))] overflow-y-auto`}>
          <div className="sticky top-0 z-10 ps-4 pe-2 py-1 bg-paper-2 border-b border-line flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="w-2 h-2 rounded-full bg-olive shrink-0" />
              <h3 className="text-sm font-semibold text-ink truncate">{title}</h3>
            </div>
            <div className="flex items-center gap-1">
              {speaking && (
                <button type="button" onClick={stopSpeaking} className="min-h-11 text-sm px-2 py-1 rounded border border-line text-ink">
                  {dict.ui.waiterStopSpeaking}
                </button>
              )}
              <button
                type="button"
                onClick={toggleSpeak}
                aria-pressed={speakOn}
                aria-label={dict.ui.waiterSpeakOn}
                title={dict.ui.waiterSpeakOn}
                className={`flex h-11 w-11 items-center justify-center rounded ${speakOn ? "text-ink" : "text-ink-muted opacity-50"}`}
              >
                <svg aria-hidden="true" className="h-4 w-4 fill-current" viewBox="0 0 24 24">
                  <path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3A4.5 4.5 0 0 0 14 8v8a4.5 4.5 0 0 0 2.5-4z" />
                </svg>
              </button>
              <button
                onClick={closePanel}
                className="h-11 w-11 rounded text-base text-ink-muted hover:text-ink"
                aria-label={dict.ui.chatClose}
              >
                ✕
              </button>
            </div>
          </div>

          <div className="px-3 py-2 bg-warn-bg border-b border-warn-fg/30 text-sm text-warn-fg/90 leading-tight">
            ⚠️ {dict.ui.chatNotice}
          </div>

          <div ref={logRef} role="log" aria-live="polite" className="relative p-3 flex-1 overflow-y-auto space-y-2 min-h-24 max-h-[300px] text-sm">
            {messages.length === 0 ? (
              <p className="text-ink-muted text-center py-6 italic">{dict.ui.chatEmpty}</p>
            ) : (
              messages.map((m, idx) => (
                <div key={idx} className={`flex ${m.sender === "user" ? "justify-end" : "justify-start"}`}>
                  <div
                    className={`max-w-[85%] rounded-xl px-3 py-2 ${
                      m.sender === "user"
                        ? "bg-terracotta text-cream rounded-ee-none"
                        : "bg-paper-2 text-ink rounded-es-none border border-line"
                    }`}
                  >
                    <p>{m.text}</p>
                    {m.dishes && m.dishes.length > 0 && (
                      <div className="mt-2 space-y-1.5">
                        {m.dishes.map((d) => (
                          // Every figure on the card is the server's, never the model's text.
                          <div
                            key={d.id}
                            role="group"
                            aria-label={d.name}
                            className="rounded-lg border border-line bg-card px-2.5 py-2"
                          >
                            <div className="flex items-baseline justify-between gap-2">
                              <span className="font-semibold text-ink">{d.name}</span>
                              <span className="figure shrink-0 text-ink">{d.price}</span>
                            </div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-sm text-ink-muted">
                              {d.signature && (
                                <span className="rounded-full border border-terracotta px-1.5 text-terracotta">
                                  {dict.ui.waiterTopPick}
                                </span>
                              )}
                              {d.serves && <span>{figureParts(servesTemplate(dict.dish, d.serves), { n: d.serves })}</span>}
                            </div>
                            {(onSeeDish || onAddDish) && (
                              <div className="mt-1.5 flex gap-1.5">
                                {onSeeDish && (
                                  <button
                                    type="button"
                                    onClick={() => onSeeDish(d.id)}
                                    className="min-h-11 flex-1 rounded-full border border-terracotta px-2.5 py-1 text-sm font-medium text-terracotta hover:bg-terracotta hover:text-cream"
                                  >
                                    {dict.ui.waiterSeeDish.replace("{dish}", () => d.name)}
                                  </button>
                                )}
                                {onAddDish && (
                                  <button
                                    type="button"
                                    onClick={() => onAddDish(d.id)}
                                    className="min-h-11 flex-1 rounded-full bg-terracotta px-2.5 py-1 text-sm font-medium text-cream hover:bg-terracotta-strong"
                                  >
                                    {dict.ui.addDish.replace("{name}", () => d.name)}
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                    {m.noVoice && <p className="mt-1 text-sm text-ink-muted">{dict.ui.waiterNoVoice}</p>}
                  </div>
                </div>
              ))
            )}
            {isLoading && (
              <div className="flex justify-start">
                <div className="bg-paper-2 text-ink-muted rounded-xl px-3 py-2 text-sm">{dict.ui.chatThinking}</div>
              </div>
            )}
          </div>

          {canListen && (
            <div className="border-t border-line bg-card px-3 pt-2 pb-1 flex flex-col items-center gap-1.5 text-center">
              <button
                type="button"
                onClick={toggleMic}
                disabled={isLoading && !listening}
                aria-pressed={listening}
                aria-label={dict.ui.waiterMic}
                className={`flex h-14 w-14 items-center justify-center rounded-full bg-terracotta text-cream shadow-lg disabled:opacity-50 ${
                  listening ? "ring-4 ring-terracotta/40 animate-pulse motion-reduce:animate-none" : "hover:bg-terracotta-strong"
                }`}
              >
                <svg aria-hidden="true" className="h-6 w-6 fill-current" viewBox="0 0 24 24">
                  <path d="M12 14a3 3 0 0 0 3-3V5a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.92V21h2v-3.08A7 7 0 0 0 19 11h-2z" />
                </svg>
              </button>
              <p aria-live="polite" className="min-h-4 text-sm text-ink">
                {listening ? heard || dict.ui.waiterListening : speechNote ?? ""}
              </p>
              <p className="text-sm leading-tight text-ink-muted">{dict.ui.waiterSpeechNote}</p>
            </div>
          )}

          {otherLanguages.length > 0 && (
            <div
              role="group"
              aria-label={dict.ui.waiterSwitchLanguage}
              className="border-t border-line bg-card px-3 py-1.5 flex flex-wrap justify-center gap-2"
            >
              {otherLanguages.map((code) => (
                <button
                  key={code}
                  type="button"
                  lang={code}
                  disabled={isLoading}
                  onClick={() => void switchLanguage(code)}
                  className="min-h-11 rounded-full border border-line px-3 text-sm font-medium text-ink hover:bg-paper-2"
                >
                  {LANGUAGE_NAMES[code]}
                </button>
              ))}
            </div>
          )}

          <form onSubmit={handleSend} className="sticky bottom-0 z-10 p-2 border-t border-line flex gap-1.5 bg-card">
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              aria-label={dict.ui.chatPlaceholder}
              placeholder={dict.ui.chatPlaceholder}
              maxLength={500}
              className="min-h-11 min-w-0 flex-1 bg-paper border border-line rounded-lg px-2.5 py-1.5 text-base text-ink focus:outline-none focus:border-terracotta placeholder:text-ink-muted"
            />
            <button
              type="submit"
              disabled={isLoading || !input.trim()}
              className="min-h-11 px-3 py-1.5 rounded-lg bg-terracotta hover:bg-terracotta-strong disabled:opacity-50 text-cream text-sm font-medium"
            >
              {dict.ui.chatSend}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
