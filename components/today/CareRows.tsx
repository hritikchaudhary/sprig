"use client";

import { useLayoutEffect, useRef, type ReactNode } from "react";

// Keep keyed rows mounted and acknowledge input immediately. Only the short
// vertical move of a surviving row animates, never focus or the request.
export function CareRows({ children, label }: { children: ReactNode; label: string }) {
  const list = useRef<HTMLUListElement>(null);
  const previous = useRef(new Map<Element, number>());
  useLayoutEffect(() => {
    const container = list.current;
    if (!container) return;
    const nodes = Array.from(container.children);
    const positions = new Map(
      nodes.map((row) => [row, row.getBoundingClientRect().top - container.getBoundingClientRect().top]),
    );
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const animations: Animation[] = [];
    if (!reduced)
      for (const [row, top] of positions) {
        const was = previous.current.get(row);
        if (was == null) continue;
        const shift = was - top;
        if (Math.abs(shift) > 1 && Math.abs(shift) < 160)
          animations.push(
            row.animate([{ transform: `translateY(${shift}px)` }, { transform: "none" }], {
              duration: 195,
              easing: "cubic-bezier(.23,1,.32,1)",
            }),
          );
      }
    previous.current = positions;
    return () => animations.forEach((a) => a.cancel());
  }, [children]);
  return (
    <ul ref={list} aria-label={label}>
      {children}
    </ul>
  );
}
