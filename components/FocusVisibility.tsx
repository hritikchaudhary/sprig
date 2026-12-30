"use client";

import { useEffect } from "react";

function covered(node: HTMLElement) {
  const rect = node.getBoundingClientRect();
  const header = document.querySelector("header#top")?.getBoundingClientRect().bottom ?? 0;
  const nav = document.querySelector("[data-bottom-nav]")?.getBoundingClientRect();
  const bottom = nav?.height ? nav.top : window.innerHeight;
  return rect.height < bottom - header && (rect.top < header + 5 || rect.bottom > bottom - 5);
}

// Native focus scrolling can stop under the sticky header or bottom bar. Only
// schedule a correction if the target actually needs revealing. An already
// visible tab mustn't pull the page back when the reader scrolls its content.
export function FocusVisibility() {
  useEffect(() => {
    let frame = 0;
    const controller = new AbortController();
    // WebKit can focus a surrounding tab panel when pressing its button.
    // Scrolling between pointerdown and pointerup would move the button out
    // from under the pointer. Keyboard and post-click focus still need reveal.
    let pressed: Node | null = null;
    function press(event: PointerEvent) {
      cancelAnimationFrame(frame);
      pressed = event.target instanceof Node ? event.target : null;
    }
    function release() {
      pressed = null;
    }
    function reveal(event: FocusEvent) {
      cancelAnimationFrame(frame);
      const node = event.target;
      if (
        !(node instanceof HTMLElement) ||
        node.contains(pressed) ||
        !node.closest("main") ||
        node.matches("main") ||
        !covered(node)
      )
        return;
      frame = requestAnimationFrame(() => {
        if (node.isConnected && document.activeElement === node && covered(node)) {
          node.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" });
        }
      });
    }
    const events = { capture: true, signal: controller.signal };
    document.addEventListener("pointerdown", press, events);
    document.addEventListener("pointerup", release, events);
    document.addEventListener("pointercancel", release, events);
    document.addEventListener("keydown", release, events);
    window.addEventListener("blur", release, { signal: controller.signal });
    document.addEventListener("focusin", reveal, { signal: controller.signal });
    return () => {
      cancelAnimationFrame(frame);
      controller.abort();
    };
  }, []);
  return null;
}
