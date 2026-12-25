import { useEffect, useRef, useState } from "react";

/** The width a chart has, so it is drawn at its real size and its labels stay readable on a phone. */
export function useWidth(start: number) {
  const frame = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(start);
  useEffect(() => {
    if (!frame.current || typeof ResizeObserver === "undefined") return;
    const watch = new ResizeObserver(([e]) => {
      // Zero means the page is not laid out just now, not that the chart is narrow.
      if (e.contentRect.width) setWidth(Math.max(280, Math.round(e.contentRect.width)));
    });
    watch.observe(frame.current);
    return () => watch.disconnect();
  }, []);
  return { frame, width };
}
