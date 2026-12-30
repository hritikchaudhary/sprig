"use client";
import * as RS from "@radix-ui/react-select";
import { Check, ChevronDown } from "lucide-react";
import { createContext, useContext, useId } from "react";
import type { ComponentPropsWithoutRef, ReactNode } from "react";
import { cn } from "@/lib/utils";

const RowContext = createContext<{ label: string; description?: string } | null>(null);

type Item = { value: string; label: string; emoji?: string };

export function Select({
  id,
  "aria-label": name,
  value,
  onValueChange,
  items,
  placeholder = "Pick one",
  className,
}: {
  id?: string;
  "aria-label"?: string;
  value?: string;
  onValueChange?: (next: string) => void;
  items: Item[];
  placeholder?: string;
  className?: string;
}) {
  const row = useContext(RowContext);
  return (
    <RS.Root value={value} onValueChange={onValueChange}>
      <RS.Trigger
        id={id}
        aria-label={name}
        aria-labelledby={row?.label}
        aria-describedby={row?.description}
        className={cn(
          "inline-flex h-11 w-full items-center justify-between rounded-(--radius-md) bg-(--color-surface) hairline px-3.5 text-[15px]",
          "focus:outline-none focus:ring-2 focus:ring-(--color-leaf-500)/30",
          className,
        )}
      >
        <RS.Value placeholder={placeholder} />
        <RS.Icon>
          <ChevronDown className="h-4 w-4 opacity-60" />
        </RS.Icon>
      </RS.Trigger>
      <RS.Portal>
        <RS.Content
          position="popper"
          sideOffset={6}
          className="z-50 max-h-72 overflow-hidden rounded-(--radius-md) bg-(--color-surface) hairline shadow-(--shadow-pop) min-w-[var(--radix-select-trigger-width)]"
        >
          <RS.Viewport className="p-1">
            {items.map((it) => (
              <RS.Item
                key={it.value}
                value={it.value}
                className="relative flex h-10 cursor-pointer items-center rounded-[10px] px-3 text-[14px] outline-none data-[highlighted]:bg-(--color-surface-2)"
              >
                <span className="mr-2">{it.emoji}</span>
                <RS.ItemText>{it.label}</RS.ItemText>
                <RS.ItemIndicator className="absolute right-2 inline-flex items-center">
                  <Check className="h-4 w-4 text-(--color-leaf-600)" />
                </RS.ItemIndicator>
              </RS.Item>
            ))}
          </RS.Viewport>
        </RS.Content>
      </RS.Portal>
    </RS.Root>
  );
}

export function ToggleRow({
  label,
  description,
  children,
}: {
  label: ReactNode;
  description?: ReactNode;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <div className="flex items-center justify-between gap-4 py-3">
      <div>
        <div id={id} className="text-[15px] font-medium">
          {label}
        </div>
        {description && (
          <div id={id + "-hint"} className="text-[13px] text-(--color-ink-muted)">
            {description}
          </div>
        )}
      </div>
      <RowContext.Provider value={{ label: id, description: description ? id + "-hint" : undefined }}>
        {children}
      </RowContext.Provider>
    </div>
  );
}

import * as RSw from "@radix-ui/react-switch";

export function Switch(props: ComponentPropsWithoutRef<typeof RSw.Root>) {
  const row = useContext(RowContext);
  return (
    <RSw.Root aria-labelledby={row?.label} aria-describedby={row?.description} {...props} className="toggle">
      <RSw.Thumb />
    </RSw.Root>
  );
}

export type SelectItemProps = ComponentPropsWithoutRef<typeof RS.Item>;
