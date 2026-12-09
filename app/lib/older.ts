"use client";
import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";

/** 📜 Scroll up near the top of a thread → load the next older page, keeping the view exactly where it was.
 *  Put `box` on the scrolling element and `top` on a sentinel that is its first child (rendered only while `more`). */
export function useOlder(more: boolean, firstId: string | undefined, load: () => Promise<void>, scroller?: RefObject<HTMLDivElement | null>) {
  const own = useRef<HTMLDivElement>(null);
  const box = scroller ?? own;
  const top = useRef<HTMLDivElement>(null);
  const snap = useRef<{ h: number; t: number } | null>(null);
  const busy = useRef(false);
  const skip = useRef(false); // set just before older rows are put in front: the next "scroll to the newest" must not run
  const go = useRef(load);
  go.current = load;
  useEffect(() => {
    const el = top.current;
    if (!more || !el) return;
    const io = new IntersectionObserver(async es => {
      if (!es.some(e => e.isIntersecting) || busy.current) return;
      busy.current = true;
      const b = box.current;
      if (b) snap.current = { h: b.scrollHeight, t: b.scrollTop };
      try { await go.current(); } catch { snap.current = null; } finally { busy.current = false; }
    }, { root: box.current, rootMargin: "300px 0px 0px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, [more, firstId]);
  useLayoutEffect(() => {
    const s = snap.current, b = box.current;
    if (s && b) { b.scrollTop = b.scrollHeight - s.h + s.t; snap.current = null; }
  }, [firstId]);
  return { box, top, skip };
}

/** The newest page from the server, laid over whatever older pages are already loaded. */
export function mergeNewest<T extends { id?: string }>(old: T[] | null, fresh: T[]): T[] {
  if (!old || !fresh.length) return fresh;
  const real = (x: T) => !!x.id && !x.id.startsWith("tmp-");
  const at = old.findIndex(x => x.id === fresh[0].id);
  if (at >= 0) return [...old.slice(0, at).filter(real), ...fresh];
  const ids = new Set(fresh.map(x => x.id));
  return [...old.filter(x => real(x) && !ids.has(x.id)), ...fresh];
}

/** Older rows put in front, skipping any already there. */
export function prependOlder<T extends { id?: string }>(old: T[] | null, older: T[]): T[] {
  const have = new Set((old || []).map(x => x.id));
  return [...older.filter(x => !have.has(x.id)), ...(old || [])];
}
