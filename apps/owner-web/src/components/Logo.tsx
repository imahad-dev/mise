import React from "react";

/** An M laid from table tiles, one of them lit. Takes the text colour; decorative beside the word Mise. */
export function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 448 320" fill="currentColor" aria-hidden="true" className={className}>
      <rect width="80" height="320" />
      <rect x="92" y="32" width="80" height="150" />
      <rect x="184" y="110" width="80" height="150" className="fill-soon" />
      <rect x="276" y="32" width="80" height="150" />
      <rect x="368" width="80" height="320" />
    </svg>
  );
}
