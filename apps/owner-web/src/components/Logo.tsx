import React from "react";

/** An M laid from table tiles, one of them lit. Takes the text colour; decorative beside the word Mise. */
export function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 384 304" fill="currentColor" aria-hidden="true" className={className}>
      <rect width="64" height="304" />
      <rect x="80" y="40" width="64" height="90" />
      <rect x="160" y="120" width="64" height="90" className="fill-soon" />
      <rect x="240" y="40" width="64" height="90" />
      <rect x="320" width="64" height="304" />
    </svg>
  );
}
