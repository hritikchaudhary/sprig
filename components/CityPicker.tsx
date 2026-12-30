"use client";

import { useEffect, useRef, useState } from "react";
import { Check, MapPin } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Input, Label } from "@/components/ui/Field";
import type { CityChoice, CityMatch } from "@/lib/location";
import type { Result } from "@/lib/result";
import { cn } from "@/lib/utils";
import { useHydrated } from "@/lib/use-hydrated";

type Props = {
  id: string;
  label: string;
  query: string;
  choice: CityChoice | null;
  onEdit: (value: string) => void;
  onChoose: (choice: CityChoice | null) => void;
};

export function CityPicker({ id, label, query, choice, onEdit, onChoose }: Props) {
  const hydrated = useHydrated();
  const field = useRef<HTMLInputElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const request = useRef<AbortController | null>(null);
  const composing = useRef(false);
  const [items, setItems] = useState<CityMatch[]>([]);
  const [active, setActive] = useState(-1);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const text = query.trim();
  const listId = id + "-matches";
  const optionId = (index: number) => listId + "-" + index;

  function cancel() {
    clearTimeout(timer.current);
    request.current?.abort();
    request.current = null;
  }
  useEffect(() => cancel, []);
  function dismiss() {
    cancel();
    setPending(false);
    setItems([]);
    setActive(-1);
    setError("");
  }

  async function lookup(value: string) {
    dismiss();
    if (value.trim().length < 2) return setError("Enter at least two characters to search.");
    const controller = new AbortController();
    request.current = controller;
    setPending(true);
    try {
      const response = await fetch("/api/location", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: value }),
        signal: controller.signal,
        cache: "no-store",
        redirect: "error",
      });
      const result: Result<CityMatch[]> = await response.json();
      if (controller.signal.aborted) return;
      if (!result.ok) return setError(result.error);
      if (!result.data.length) return setError("No city found. Try a different spelling.");
      setItems(result.data);
    } catch {
      if (!controller.signal.aborted) setError("City lookup unavailable. Check your connection and retry.");
    } finally {
      if (!controller.signal.aborted) {
        setPending(false);
        request.current = null;
      }
    }
  }

  function searchLater(value: string) {
    dismiss();
    if (!composing.current && value.trim().length >= 2)
      timer.current = setTimeout(() => void lookup(value), 300);
  }
  function choose(value: CityChoice) {
    dismiss();
    onChoose(value);
    field.current?.focus({ preventScroll: true });
  }
  function find() {
    onChoose(null);
    field.current?.focus();
    void lookup(query);
  }

  return (
    <div className="min-w-0 space-y-2">
      <div>
        <Label htmlFor={id}>{label}</Label>
        <div className="flex gap-2">
          <Input
            ref={field}
            id={id}
            disabled={!hydrated}
            maxLength={200}
            className="min-w-0"
            placeholder="Start typing a city"
            autoComplete="off"
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={items.length > 0}
            aria-controls={items.length ? listId : undefined}
            aria-activedescendant={active >= 0 ? optionId(active) : undefined}
            aria-describedby={id + "-status"}
            enterKeyHint="search"
            value={query}
            onChange={(event) => {
              onEdit(event.target.value);
              onChoose(null);
              searchLater(event.target.value);
            }}
            onCompositionStart={() => {
              composing.current = true;
              dismiss();
            }}
            onCompositionEnd={(event) => {
              composing.current = false;
              searchLater(event.currentTarget.value);
            }}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing || composing.current) return;
              if (event.key === "Escape") {
                event.preventDefault();
                dismiss();
              } else if (event.key === "Enter") {
                event.preventDefault();
                if (items.length) choose(items[Math.max(0, active)]);
                else if (!pending) find();
              } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                event.preventDefault();
                if (!items.length) {
                  if (!pending && text.length >= 2) find();
                  return;
                }
                const next =
                  event.key === "ArrowDown"
                    ? (active + 1) % items.length
                    : active <= 0
                      ? items.length - 1
                      : active - 1;
                setActive(next);
                document.getElementById(optionId(next))?.scrollIntoView({ block: "nearest" });
              }
            }}
          />
          <Button
            type="button"
            aria-label="Find city"
            onClick={find}
            disabled={!hydrated || text.length < 2}
            loading={pending}
            variant="secondary"
          >
            <MapPin aria-hidden className="size-4" />
          </Button>
        </div>
      </div>

      <div role="status" id={id + "-status"} aria-atomic="true">
        <span className="sr-only">
          {pending
            ? "Finding cities…"
            : items.length
              ? items.length + " suggestions. Use arrow keys and Enter to choose."
              : ""}
        </span>
        {choice && (
          <div className="flex items-start gap-2 rounded-(--radius-md) bg-(--color-leaf-500)/10 p-3 text-sm">
            <span className="sr-only">Selected</span>
            <Check aria-hidden className="size-5 shrink-0 text-(--color-leaf-700)" />
            <div className="min-w-0 wrap-anywhere">
              <p className="font-medium">{choice.name}</p>
              <p className="text-(--color-ink-muted)">
                {choice.lat === null
                  ? "Weather off"
                  : "Weather location · " + choice.lat.toFixed(3) + ", " + choice.lon.toFixed(3)}
              </p>
            </div>
          </div>
        )}
      </div>
      {items.length > 0 && (
        <div
          id={listId}
          role="listbox"
          aria-label="City suggestions"
          className="max-h-60 divide-y divide-(--color-border) overflow-y-auto overscroll-contain rounded-(--radius-md) bg-(--color-surface) hairline"
        >
          {items.map((item, index) => (
            <button
              id={optionId(index)}
              key={optionId(index)}
              type="button"
              role="option"
              tabIndex={-1}
              aria-selected={active === index}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => choose(item)}
              className={cn(
                "block w-full px-3 py-2.5 text-left wrap-anywhere hover:bg-(--color-surface-2)",
                active === index && "bg-(--color-surface-2) ring-2 ring-inset ring-(--color-leaf-700)",
              )}
            >
              <span className="block text-[15px] font-medium">{item.name}</span>
              <span className="block text-[13px] tabular-nums text-(--color-ink-muted)">
                {item.lat.toFixed(3)}, {item.lon.toFixed(3)}
              </span>
            </button>
          ))}
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm text-(--color-warn-500)">
          {error}
        </p>
      )}
      {text && !choice && (
        <button
          type="button"
          className="min-h-11 w-full rounded-(--radius-md) px-1 text-left text-sm font-medium wrap-anywhere text-(--color-leaf-700) underline underline-offset-4"
          onClick={() => choose({ name: text, lat: null, lon: null })}
        >
          Keep “{text}” without weather
        </button>
      )}
    </div>
  );
}
