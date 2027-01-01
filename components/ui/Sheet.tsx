"use client";
import { X } from "lucide-react";
import { Drawer } from "vaul";
import { useSyncExternalStore, type ReactNode } from "react";
import { Dialog } from "./Dialog";

const smallScreen = () => window.matchMedia("(max-width: 560px)");
function watchSize(change: () => void) {
  const query = smallScreen();
  query.addEventListener("change", change);
  return () => query.removeEventListener("change", change);
}
const isCompact = () => smallScreen().matches;
import { cn } from "@/lib/utils";

type SheetProps = {
  open: boolean;
  busy?: boolean;
  restoreFocus: () => void;
  onOpenChange: (next: boolean) => void;
  children: ReactNode;
  title?: ReactNode;
  description?: ReactNode;
  className?: string;
};

export function Sheet({
  open,
  busy = false,
  restoreFocus,
  onOpenChange,
  children,
  title,
  description,
  className,
}: SheetProps) {
  const compact = useSyncExternalStore(watchSize, isCompact, () => false);
  if (!compact)
    return (
      <Dialog focusClose {...{ open, busy, onOpenChange, restoreFocus, title, description, className }}>
        {children}
      </Dialog>
    );
  return (
    <Drawer.Root
      open={open}
      autoFocus
      dismissible={!busy}
      onOpenChange={(next) => {
        if (!busy) onOpenChange(next);
      }}
    >
      <Drawer.Portal>
        <Drawer.Overlay className="dialog-veil" />
        <Drawer.Content
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            restoreFocus();
          }}
          {...(!description ? { "aria-describedby": undefined } : {})}
          className={cn(
            "fixed bottom-0 left-0 right-0 z-50 max-h-[90dvh] flex flex-col rounded-t-(--radius-3xl)",
            "bg-(--color-surface) hairline shadow-(--shadow-pop) safe-bottom",
            className,
          )}
        >
          <div className="mx-auto my-2 h-1 w-9 rounded-full bg-(--color-border)" />
          {(title || description) && (
            <div className="pl-5 pr-14 pt-1 pb-3">
              {title && (
                <Drawer.Title className="wrap-anywhere text-[1.53rem] font-normal tracking-[-.04em]">
                  {title}
                </Drawer.Title>
              )}
              {description && (
                <Drawer.Description className="text-[13px] text-(--color-ink-muted) mt-1">
                  {description}
                </Drawer.Description>
              )}
            </div>
          )}
          <Drawer.Close
            disabled={busy}
            aria-label="Close"
            className="absolute right-3 top-3 grid size-11 place-items-center"
          >
            <X className="size-5" />
          </Drawer.Close>
          <div className="overflow-y-auto overscroll-contain px-5 pb-5">{children}</div>
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
}
