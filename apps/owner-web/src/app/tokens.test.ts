import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { contrast } from "ui";

const all = readFileSync(fileURLToPath(new URL("./globals.css", import.meta.url)), "utf8");
const css = all.split("@layer base")[0]; // the theme only: .sample-bill and .qr-card repeat some names
const token = (name: string) => {
  const m = css.match(new RegExp(`--color-${name}:\\s*(#[0-9a-fA-F]{6})`));
  if (!m) throw new Error(`no --color-${name} in globals.css`);
  return m[1];
};

describe("owner colours", () => {
  it.each([
    ["ink", "paper"], ["ink-muted", "paper"], ["ink-muted", "paper-2"],
    ["cream", "terracotta"], ["cream", "terracotta-strong"], ["rail", "terracotta"],
    ["terracotta", "busy"], ["cream", "now"], ["soon-ink", "soon"], ["good", "paper"],
    ["danger-fg", "paper"], ["danger-fg", "danger-bg"], ["warn-fg", "warn-bg"], ["safe-fg", "safe-bg"],
    ["cream", "espresso"], ["kds-muted", "espresso"],
  ])("%s on %s is readable (4.5)", (fg, bg) => {
    expect(contrast(token(fg), token(bg))).toBeGreaterThanOrEqual(4.5);
  });
  it("field borders can be seen (3.0)", () => {
    expect(contrast(token("field"), token("paper"))).toBeGreaterThanOrEqual(3);
  });
});

describe("printed QR cards", () => {
  // Cards already stand on tables: a new one must look the same, so these are the values from before the redesign.
  const card = all.match(/\.qr-card \{([^}]*)\}/)![1].replace(/\s+/g, " ");
  it.each([
    "--color-line: rgb(43 33 24 / 0.14);", "--color-ink-muted: #6b5a48;", "border-radius: 16px;", "font-size: 1rem;", '"Inter Variable"',
  ])("keep %s", (rule) => {
    expect(card).toContain(rule);
  });
});
