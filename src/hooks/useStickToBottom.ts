import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

export function useStickToBottom(key: string | undefined, count: number, growth = 0) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const lastCount = useRef(count);
  const animating = useRef(0);
  const [atBottom, setAtBottom] = useState(true);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    let lastTop = el.scrollTop;
    const onScroll = () => {
      const bottom = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
      if (bottom) stick.current = true;
      else if (el.scrollTop < lastTop - 2 && Date.now() > animating.current) stick.current = false;
      lastTop = el.scrollTop;
      setAtBottom(bottom || stick.current);
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, [key]);

  useEffect(() => {
    const el = scrollRef.current;
    const content = contentRef.current;
    if (!el || !content) return;
    const ro = new ResizeObserver(() => {
      if (stick.current) el.scrollTop = el.scrollHeight;
    });
    ro.observe(content);
    ro.observe(el);
    return () => ro.disconnect();
  }, [key]);

  useLayoutEffect(() => {
    stick.current = true;
    lastCount.current = count;
    setAtBottom(true);
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [growth]);

  const scrollToBottom = useCallback((smooth = true) => {
    const el = scrollRef.current;
    if (!el) return;
    stick.current = true;
    setAtBottom(true);
    if (smooth) animating.current = Date.now() + 700;
    el.scrollTo({ top: el.scrollHeight, behavior: smooth ? "smooth" : "auto" });
  }, []);

  useEffect(() => {
    if (count > lastCount.current) scrollToBottom(false);
    lastCount.current = count;
  }, [count, scrollToBottom]);

  return { scrollRef, contentRef, atBottom, scrollToBottom };
}
