"use client";
import * as RSw from "@radix-ui/react-switch";
import { createContext, useContext, useId, type ComponentPropsWithoutRef, type ReactNode } from "react";

const RowContext = createContext<{ label: string; description?: string } | null>(null);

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
    <label className="flex cursor-pointer items-center justify-between gap-4 py-3">
      <span>
        <span id={id} className="block text-[15px] font-medium">
          {label}
        </span>
        {description && (
          <span id={id + "-hint"} className="block text-[13px] text-(--color-ink-muted)">
            {description}
          </span>
        )}
      </span>
      <RowContext.Provider value={{ label: id, description: description ? id + "-hint" : undefined }}>
        {children}
      </RowContext.Provider>
    </label>
  );
}

export function Switch(props: ComponentPropsWithoutRef<typeof RSw.Root>) {
  const row = useContext(RowContext);
  return (
    <RSw.Root aria-labelledby={row?.label} aria-describedby={row?.description} {...props} className="toggle">
      <RSw.Thumb />
    </RSw.Root>
  );
}
