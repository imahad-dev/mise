// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook } from "@testing-library/react";
import { useSse } from "./use-sse";

class Stream {
  static last: Stream;
  onopen?: () => void;
  onmessage?: (e: { data: string }) => void;
  onerror?: () => void;
  constructor(public url: string) { Stream.last = this; }
  close() {}
}
const say = (event: string) => act(() => Stream.last.onmessage?.({ data: JSON.stringify({ event }) }));
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

/** Every load, answered by hand and in any order. */
let loads: { ok: (value: string) => Promise<void>; fail: () => Promise<void> }[] = [];
const fetchState = () =>
  new Promise<string>((resolve, reject) => {
    loads.push({ ok: (v) => act(async () => resolve(v)), fail: () => act(async () => reject(new Error("no"))) });
  });
const open = (onMessage?: (e: MessageEvent) => void) =>
  renderHook(({ url }) => useSse<string>({ url, fetchState, onMessage }), { initialProps: { url: "/a" } });

beforeEach(() => { loads = []; vi.useFakeTimers(); vi.stubGlobal("EventSource", Stream); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("useSse", () => {
  it("shows a reply although a newer load has started", async () => {
    const { result } = open();
    say("order_placed");
    await wait(250);
    expect(loads).toHaveLength(2);
    await loads[0].ok("first");
    expect(result.current.data).toBe("first");
    await loads[1].ok("second");
    expect(result.current.data).toBe("second");
  });
  it("drops a reply, or a failure, older than what is on screen", async () => {
    const { result } = open();
    say("order_placed");
    await wait(250);
    say("order_placed");
    await wait(250);
    await loads[2].ok("newest");
    await loads[0].ok("old");
    await loads[1].fail();
    expect(result.current.data).toBe("newest");
    expect(result.current.error).toBeNull();
  });
  it("drops the old venue's data and its late replies", async () => {
    const { result, rerender } = open();
    await loads[0].ok("a");
    act(() => void result.current.refetch());
    rerender({ url: "/b" });
    expect(result.current.data).toBeNull();
    await loads[1].ok("a, late");
    expect(result.current.data).toBeNull();
    await loads[2].ok("b");
    expect(result.current.data).toBe("b");
  });
  it("drops replies to the filter that was left", async () => {
    const answers: Record<string, (v: string) => void> = {};
    const ask = (tab: string) => () => new Promise<string>((ok) => (answers[tab] = ok));
    const [opened, cancelled] = [ask("open"), ask("cancelled")];
    const { result, rerender } = renderHook(({ tab }) => useSse<string>({ url: "/a", fetchState: tab }), { initialProps: { tab: opened } });
    await act(async () => answers.open("open list"));
    rerender({ tab: cancelled });
    act(() => void result.current.refetch());
    rerender({ tab: opened });
    act(() => void result.current.refetch());
    await act(async () => answers.cancelled("cancelled list"));
    expect(result.current.data).toBe("open list");
  });
  it("loads once for connecting, and once for a burst of messages", async () => {
    open();
    act(() => Stream.last.onopen?.());
    say("connected");
    await wait(250);
    expect(loads).toHaveLength(2); // the first load, then one for the open stream
    for (let i = 0; i < 5; i++) { say("order_placed"); await wait(20); }
    await wait(250);
    expect(loads).toHaveLength(3);
  });
  it("still loads while messages never pause", async () => {
    open();
    for (let i = 0; i < 20; i++) { say("order_placed"); await wait(100); }
    expect(loads.length).toBeGreaterThanOrEqual(5);
  });
  it("loads nothing for a heartbeat, but passes every message on", async () => {
    const heard = vi.fn();
    open(heard);
    await loads[0].ok("a");
    say("heartbeat");
    await wait(1000);
    expect(loads).toHaveLength(1);
    expect(heard).toHaveBeenCalledTimes(1);
  });
  it("tries again on a heartbeat after a failed load, keeping the last data", async () => {
    const { result } = open();
    await loads[0].ok("a");
    say("order_placed");
    await wait(250);
    await loads[1].fail();
    expect(result.current.data).toBe("a");
    expect(result.current.error).not.toBeNull();
    say("heartbeat");
    await wait(250);
    await loads[2].ok("b");
    expect(result.current).toMatchObject({ data: "b", error: null });
    say("heartbeat");
    await wait(250);
    expect(loads).toHaveLength(3);
  });
  it("reloads every 30 seconds without any message, and stops when left", async () => {
    const { unmount } = open();
    await wait(29_000);
    expect(loads).toHaveLength(1);
    await wait(1_000);
    expect(loads).toHaveLength(2);
    say("order_placed");
    unmount();
    await wait(60_000);
    expect(loads).toHaveLength(2);
  });
  it("reloads as often as the page asks", async () => {
    renderHook(() => useSse<string>({ url: "/a", fetchState, reloadMs: 15_000 }));
    await wait(14_000);
    expect(loads).toHaveLength(1);
    await wait(1_000);
    expect(loads).toHaveLength(2);
    await wait(15_000);
    expect(loads).toHaveLength(3);
  });
  it("polls and says so while the stream is down", async () => {
    const { result } = open();
    act(() => Stream.last.onerror?.());
    expect(result.current).toMatchObject({ isReconnecting: true, isConnected: false });
    expect(loads).toHaveLength(2);
    await wait(5_000);
    expect(loads).toHaveLength(3);
    act(() => Stream.last.onopen?.());
    expect(result.current).toMatchObject({ isReconnecting: false, isConnected: true });
    await wait(10_000);
    expect(loads).toHaveLength(4); // only the one for reconnecting
  });
});
