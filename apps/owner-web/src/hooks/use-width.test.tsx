// @vitest-environment jsdom
import React from "react";
import { act, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useWidth } from "./use-width";

afterEach(() => vi.unstubAllGlobals());

it("follows the frame, and keeps the last width while the page is not laid out", () => {
  let fire: (width: number) => void = () => {};
  vi.stubGlobal("ResizeObserver", class {
    constructor(cb: (e: unknown[]) => void) {
      fire = (width) => cb([{ contentRect: { width } }]);
    }
    observe() {}
    disconnect() {}
  });
  const Chart = () => {
    const { frame, width } = useWidth(1100);
    return <div ref={frame}>{width}</div>;
  };
  render(<Chart />);
  act(() => fire(700.4));
  expect(screen.getByText("700")).toBeTruthy();
  act(() => fire(0));
  expect(screen.getByText("700")).toBeTruthy();
});
