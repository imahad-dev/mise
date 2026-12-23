import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { contrast } from "ui";

const css = readFileSync(fileURLToPath(new URL("./globals.css", import.meta.url)), "utf8").split("@layer base")[0]; // the theme only: .sample-bill repeats some names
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
