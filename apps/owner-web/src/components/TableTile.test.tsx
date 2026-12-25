// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { FloorTile } from "../lib/floor";
import { TableTile } from "./TableTile";

afterEach(cleanup);
const base: FloorTile = {
  table_id: "t6", label: "T6", state: "paying", level: "red", since: "x", reason: null, reason_label: null,
  running_total: "7180.00", bill_id: "b", call_id: null, sitting_open: true, waiting_for_open: false,
  pending_order_ids: [], pending_order_total: null, pending_order_items: null,
};

describe("TableTile", () => {
  it("shows the state, wait and money, and hands over its action", () => {
    const onAction = vi.fn();
    render(<TableTile tile={base} currency="PKR" wait="6 min" busy={false} onAction={onAction} />);
    expect(screen.getByText("Wants to pay")).toBeTruthy();
    expect(screen.getByText("6 min")).toBeTruthy();
    expect(screen.getByText("Needs someone now")).toBeTruthy(); // never colour alone
    expect(screen.getByText(/7,180/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Settle bill, T6" }));
    expect(onAction).toHaveBeenCalledWith("settle", base);
  });
  it("shows a first order's own total, since it is on no bill yet", () => {
    render(
      <TableTile
        tile={{ ...base, state: "approval_needed", running_total: null, pending_order_items: 3, pending_order_total: "4250.00" }}
        currency="PKR" wait={null} busy={false} onAction={() => {}}
      />,
    );
    expect(screen.getByText(/^3 items · Rs/)).toBeTruthy();
  });
});
