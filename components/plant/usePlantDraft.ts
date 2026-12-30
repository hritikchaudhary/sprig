"use client";
import { useCallback, useEffect, useRef } from "react";

export function usePlantDraft(dirty: boolean, pending: boolean) {
  const leaving = useRef(false);
  useEffect(() => {
    if (!dirty && !pending) return;
    const current = location.href;
    const entry = history.state;
    const navigation = (window as Window & { navigation?: { currentEntry?: { index: number } } }).navigation;
    const originalIndex = navigation?.currentEntry?.index;
    function unload(event: BeforeUnloadEvent) {
      if (!leaving.current) {
        event.preventDefault();
        event.returnValue = true;
      }
    }
    function mayLeave() {
      if (leaving.current) return true;
      if (pending || !window.confirm("Discard unsaved plant edits?")) return false;
      leaving.current = true;
      return true;
    }
    function click(event: MouseEvent) {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      const link = event.target instanceof Element ? event.target.closest("a") : null;
      if (
        link &&
        link.target !== "_blank" &&
        link.href !== location.href &&
        !link.getAttribute("href")?.startsWith("#") &&
        !mayLeave()
      ) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    }
    function pop(event: Event) {
      if (location.href !== current && !mayLeave()) {
        event.preventDefault();
        const index = navigation?.currentEntry?.index;
        if (originalIndex !== undefined && index !== undefined && index !== originalIndex) {
          history.go(originalIndex - index);
        } else {
          history.pushState(entry, "", current);
        }
      }
    }
    window.addEventListener("beforeunload", unload);
    window.addEventListener("click", click, true);
    window.addEventListener("sprig:before-traversal", pop);
    return () => {
      window.removeEventListener("beforeunload", unload);
      window.removeEventListener("click", click, true);
      window.removeEventListener("sprig:before-traversal", pop);
    };
  }, [dirty, pending]);

  return useCallback(() => {
    leaving.current = true;
  }, []);
}
