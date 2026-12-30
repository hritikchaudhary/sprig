"use client";
import { createContext, useCallback, useContext, useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";

const threshold = 80;
const Context = createContext<{ pending: boolean; refresh: () => void } | null>(null);
export function useRefresh() {
  const value = useContext(Context);
  if (!value) throw Error("Refresh provider missing");
  return value;
}

export function PullToRefresh({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [pull, setPull] = useState(0);
  const refresh = useCallback(() => {
    if (!pending) start(() => router.refresh());
  }, [pending, router]);

  useEffect(() => {
    let origin: Touch | undefined;
    let distance = 0;
    function cancel() {
      origin = undefined;
      distance = 0;
      setPull(0);
    }
    function begin(e: TouchEvent) {
      cancel();
      if (
        pending ||
        window.scrollY > 0 ||
        e.touches.length !== 1 ||
        document.querySelector('[role="dialog"]')
      )
        return;
      const el = e.target;
      if (
        !(el instanceof Element) ||
        !el.closest("main") ||
        el.closest("button, a, input, textarea, select, form, [contenteditable], [role=tablist]")
      )
        return;
      for (let node: Element | null = el; node && node !== document.body; node = node.parentElement) {
        const style = getComputedStyle(node);
        if (
          (node.scrollHeight > node.clientHeight && /auto|scroll/.test(style.overflowY)) ||
          (node.scrollWidth > node.clientWidth && /auto|scroll/.test(style.overflowX))
        )
          return;
      }
      origin = e.touches[0];
    }
    function move(e: TouchEvent) {
      if (!origin) return;
      const touch = e.touches[0];
      if (e.touches.length !== 1 || touch.identifier !== origin.identifier || window.scrollY > 0)
        return cancel();
      const dy = touch.clientY - origin.clientY,
        dx = Math.abs(touch.clientX - origin.clientX);
      if (dy < 0 || (dx > 8 && dx >= dy)) return cancel();
      if (dy < 8) {
        distance = 0;
        setPull(0);
        return;
      }
      if (e.cancelable) e.preventDefault();
      distance = Math.min(125, dy / 2);
      setPull(distance);
    }
    function end(e: TouchEvent) {
      const commit = origin && !e.touches.length && distance >= threshold;
      cancel();
      if (commit) refresh();
    }
    window.addEventListener("touchstart", begin, { passive: true });
    window.addEventListener("touchmove", move, { passive: false });
    window.addEventListener("touchcancel", cancel);
    window.addEventListener("touchend", end);
    return () => {
      window.removeEventListener("touchstart", begin);
      window.removeEventListener("touchmove", move);
      window.removeEventListener("touchcancel", cancel);
      window.removeEventListener("touchend", end);
    };
  }, [refresh, pending]);
  return (
    <Context.Provider value={{ pending, refresh }}>
      <span className="sr-only" role="status">
        {pending ? "Refreshing" : pull >= threshold ? "Release to refresh" : ""}
      </span>
      {pull > 0 && (
        <div
          aria-hidden
          className="pointer-events-none fixed inset-x-0 top-20 z-40 flex justify-center"
          style={{ opacity: Math.min(1, pull / threshold) }}
        >
          <span className="grid size-10 place-items-center rounded-full bg-(--color-surface) hairline">
            <RefreshCw
              className="size-5 text-(--color-leaf-700) motion-reduce:!rotate-0"
              style={{ rotate: Math.min(1, pull / threshold) * 360 + "deg" }}
            />
          </span>
        </div>
      )}
      {children}
    </Context.Provider>
  );
}
