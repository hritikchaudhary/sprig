"use client";

import { useEffect, useRef, useState } from "react";
import type { Settings } from "@/db/schema";
import { updateSettings } from "@/lib/actions/settings";

type Patch = Parameters<typeof updateSettings>[0];

// Coalesce edits behind the current request. Each field rolls back to its
// last acknowledged value unless the gardener has already changed it again.
export function useSettings(initial: Settings, onSaved?: (patch: Patch) => void) {
  const [draft, setDraft] = useState(initial);
  const committed = useRef(initial);
  const queue = useRef<Patch>({});
  const running = useRef(false);
  const [pending, setPending] = useState(false);
  const [saved, setSaved] = useState(false);
  const [failure, setFailure] = useState<{ message: string; patch: Patch }>();

  async function save(patch: Patch) {
    setDraft((current) => ({ ...current, ...patch }));
    queue.current = { ...queue.current, ...patch };
    if (running.current) return;
    running.current = true;
    setPending(true);
    setSaved(false);
    setFailure(undefined);
    const failed: Patch = { ...failure?.patch };
    let message = failure?.message;
    while (Object.keys(queue.current).length) {
      const sending = queue.current;
      queue.current = {};
      const result = await updateSettings(sending).catch(() => null);
      if (result?.ok) {
        committed.current = { ...committed.current, ...sending };
        for (const key of Object.keys(sending)) delete failed[key as keyof Patch];
        onSaved?.(sending);
      } else {
        message = result?.error ?? "Save could not be confirmed. Check your connection.";
        Object.assign(failed, sending);
      }
      setDraft({ ...committed.current, ...queue.current });
    }
    running.current = false;
    setPending(false);
    if (message && Object.keys(failed).length) setFailure({ message, patch: failed });
    else setSaved(true);
  }

  const status = (
    <div className="sticky bottom-20 z-10 w-fit rounded-(--radius-md) bg-(--color-surface) px-3 text-sm text-(--color-ink-muted) lg:bottom-4">
      <span role="status" aria-live="polite" aria-atomic="true">
        {pending ? "Saving…" : failure ? failure.message : saved ? "Settings saved" : ""}
      </span>
      {failure && (
        <button
          type="button"
          className="ml-2 min-h-11 text-(--color-leaf-700) underline"
          onClick={() => void save(failure.patch)}
        >
          Retry save
        </button>
      )}
    </div>
  );
  return { draft, save, status, pending };
}

// Apply the user's choice immediately, including rollback after a failed save.
// Removing data-theme hands control back to the system color-scheme media query.
export function useTheme(mode: Settings["themeMode"], serverMode: Settings["themeMode"]) {
  useEffect(() => {
    const html = document.documentElement;
    if (mode && mode !== "system") html.setAttribute("data-theme", mode);
    else html.removeAttribute("data-theme");
  }, [mode, serverMode]);
}
