import { useCallback, useEffect, useRef, useState } from "react";

export interface UseSseOptions<T> {
  url: string | null;
  /** Memoize it: when it changes (another tab or filter), replies to the old one are dropped. */
  fetchState: () => Promise<T>;
  onMessage?: (event: MessageEvent) => void;
  pollingIntervalMs?: number;
  /** How often to reload although the stream is up. */
  reloadMs?: number;
  enabled?: boolean;
}

export interface UseSseReturn<T> {
  data: T | null;
  isConnected: boolean;
  isReconnecting: boolean;
  error: Error | null;
  refetch: () => Promise<void>;
}

/** A safety net on every page: a change whose message was lost still shows, and levels age on the server. */
const RELOAD_MS = 30_000;
/** Messages this close together cause one load. */
const BURST_MS = 250;

const isHeartbeat = (data: unknown): boolean => {
  try {
    return (JSON.parse(String(data)) as { event?: string } | null)?.event === "heartbeat";
  } catch {
    return false;
  }
};

export function useSse<T>({
  url,
  fetchState,
  onMessage,
  pollingIntervalMs = 5000,
  reloadMs = RELOAD_MS,
  enabled = true,
}: UseSseOptions<T>): UseSseReturn<T> {
  const [data, setData] = useState<T | null>(null);
  const [isConnected, setIsConnected] = useState<boolean>(false);
  const [isReconnecting, setIsReconnecting] = useState<boolean>(false);
  const [error, setError] = useState<Error | null>(null);

  const pollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const eventSourceRef = useRef<EventSource | null>(null);
  const fetchStateRef = useRef(fetchState);
  fetchStateRef.current = fetchState;

  const onMessageRef = useRef(onMessage);
  onMessageRef.current = onMessage;

  // Loads may overlap. A reply is dropped only when a newer one is already on screen: dropping it
  // because a newer one had started would show nothing while loads are slower than messages.
  const fetchSeqRef = useRef(0);
  const shownSeqRef = useRef(0);
  const failedSeqRef = useRef(0);

  const executeFetch = useCallback(async () => {
    const seq = ++fetchSeqRef.current;
    const asked = fetchStateRef.current;
    const outdated = () => seq < shownSeqRef.current || asked !== fetchStateRef.current;
    try {
      const res = await asked();
      if (outdated()) return;
      shownSeqRef.current = seq;
      setData(res);
      setError(null);
    } catch (err: unknown) {
      if (outdated()) return;
      failedSeqRef.current = Math.max(failedSeqRef.current, seq);
      setError(err instanceof Error ? err : new Error(String(err)));
    }
  }, []);

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current !== null) {
      clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  const startPolling = useCallback(() => {
    if (pollTimerRef.current !== null) return;
    // Immediate fetch on fallback
    void executeFetch();
    pollTimerRef.current = setInterval(() => {
      void executeFetch();
    }, pollingIntervalMs);
  }, [executeFetch, pollingIntervalMs]);

  useEffect(() => {
    // New stream (e.g. venue switch): drop the old data and ignore in-flight responses.
    shownSeqRef.current = ++fetchSeqRef.current;
    setData(null);
    setError(null);
    setIsConnected(false);
    setIsReconnecting(false);
    if (!enabled || !url) {
      stopPolling();
      return;
    }

    // Initial state fetch
    void executeFetch();
    const reload = setInterval(() => void executeFetch(), reloadMs);
    let burst: ReturnType<typeof setTimeout> | null = null;
    const loadSoon = () => {
      burst ??= setTimeout(() => {
        burst = null;
        void executeFetch();
      }, BURST_MS);
    };

    let es: EventSource | null = null;
    try {
      const EventSourceClass =
        typeof window !== "undefined"
          ? window.EventSource
          : (globalThis as unknown as { EventSource?: typeof EventSource }).EventSource;
      if (EventSourceClass) {
        es = new EventSourceClass(url);
        eventSourceRef.current = es;

        es.onopen = () => {
          setIsConnected(true);
          setIsReconnecting(false);
          stopPolling();
          // Re-fetch full state on every connect and reconnect
          loadSoon();
        };

        es.onmessage = (event: MessageEvent) => {
          onMessageRef.current?.(event);
          // A heartbeat changes nothing; it only retries when the latest load failed.
          if (isHeartbeat(event.data) && failedSeqRef.current <= shownSeqRef.current) return;
          loadSoon();
        };

        es.onerror = () => {
          setIsConnected(false);
          setIsReconnecting(true);
          setError(new Error("SSE connection interrupted"));
          // Start polling fallback while disconnected
          startPolling();
        };
      } else {
        // Fallback to polling if EventSource not supported
        setIsReconnecting(true);
        startPolling();
      }
    } catch (e: unknown) {
      setIsConnected(false);
      setIsReconnecting(true);
      setError(e instanceof Error ? e : new Error(String(e)));
      startPolling();
    }

    return () => {
      stopPolling();
      clearInterval(reload);
      if (burst) clearTimeout(burst);
      if (es) {
        es.close();
      }
      eventSourceRef.current = null;
    };
  }, [url, enabled, reloadMs, executeFetch, startPolling, stopPolling]);

  return {
    data,
    isConnected,
    isReconnecting,
    error,
    refetch: executeFetch,
  };
}
