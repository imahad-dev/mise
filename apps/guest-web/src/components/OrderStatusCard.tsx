import React from "react";
import type { OrderStage } from "../lib/ordering";

const line = { fill: "none", stroke: "currentColor", strokeWidth: 3, strokeLinecap: "round", strokeLinejoin: "round" } as const;

/** A pot on the boil: the steam rises and the lid rattles. Still when the phone asks for less motion. */
export function CookingPot() {
  return (
    <svg viewBox="0 0 96 96" aria-hidden="true" className="mx-auto h-28 w-28 text-terracotta" {...line}>
      <path className="steam" d="M34 30c-4-5 4-8 0-14" />
      <path className="steam" d="M48 28c-4-6 4-10 0-17" />
      <path className="steam" d="M62 30c-4-5 4-8 0-14" />
      <g className="pot-lid">
        <path d="M22 46c2-7 12-9 26-9s24 2 26 9z" fill="currentColor" />
        <path d="M44 34h8" />
      </g>
      <path d="M22 52h52v22a8 8 0 0 1-8 8H30a8 8 0 0 1-8-8z" fill="currentColor" />
      <path d="M22 59h-9M74 59h9" strokeWidth={5} />
    </svg>
  );
}

function StageIcon({ stage }: { stage: OrderStage }) {
  if (stage === "cooking") return <CookingPot />;
  const icon = "mx-auto h-20 w-20 text-terracotta";
  if (stage === "ready") {
    return (
      <svg viewBox="0 0 96 96" aria-hidden="true" className={icon} {...line}>
        <path d="M18 66a30 30 0 0 1 60 0z" fill="currentColor" />
        <circle cx="48" cy="29" r="4" />
        <path d="M10 76h76" strokeWidth={5} />
      </svg>
    );
  }
  if (stage === "confirming") {
    return (
      <svg viewBox="0 0 96 96" aria-hidden="true" className={icon} {...line}>
        <circle cx="48" cy="48" r="34" />
        <path d="M48 28v20l13 9" />
      </svg>
    );
  }
  return null;
}

/** The first thing on the order page: one picture and one line saying how the food is doing. */
export function OrderStatusCard({ stage, text, children }: { stage: OrderStage; text: string; children?: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-line bg-card px-5 py-6 text-center space-y-3">
      <StageIcon stage={stage} />
      <h2 className={`text-2xl ${stage === "cancelled" ? "text-danger-fg" : "text-ink"}`}>{text}</h2>
      {children}
    </section>
  );
}
