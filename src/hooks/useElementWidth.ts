import { useCallback, useLayoutEffect, useState } from "react";

/**
 * Measures an element's live width via ResizeObserver (independent of window media queries,
 * so responsive panes react accurately when the app sidebar opens or closes).
 */
export function useElementWidth(fallback = 1024): [(node: HTMLElement | null) => void, number] {
  const [node, setNode] = useState<HTMLElement | null>(null);
  const [width, setWidth] = useState<number>(fallback);

  const ref = useCallback((el: HTMLElement | null) => {
    setNode(el);
  }, []);

  useLayoutEffect(() => {
    if (!node) return;

    const update = (measured?: number) => {
      const w = Math.round(measured ?? node.getBoundingClientRect().width);
      if (w > 0) {
        setWidth((prev) => (prev === w ? prev : w));
      }
    };

    update();

    if (typeof ResizeObserver === "undefined") {
      const onResize = () => update();
      window.addEventListener("resize", onResize);
      return () => window.removeEventListener("resize", onResize);
    }

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      update(entry ? entry.contentRect.width : undefined);
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [node]);

  return [ref, width];
}
