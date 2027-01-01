"use client";
import * as RD from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { useRef, type KeyboardEventHandler, type ReactNode } from "react";
import { cn } from "@/lib/utils";

export type DialogProps = {
  restoreFocus?: () => void;
  busy?: boolean;
  open: boolean;
  onOpenChange: (next: boolean) => void;
  title?: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  className?: string;
  focusClose?: boolean;
  focusSelector?: string;
  onKeyDown?: KeyboardEventHandler<HTMLDivElement>;
};
export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  className,
  restoreFocus,
  busy = false,
  focusClose = false,
  focusSelector,
  onKeyDown,
}: DialogProps) {
  const close = useRef<HTMLButtonElement>(null);
  return (
    <RD.Root
      open={open}
      onOpenChange={(next) => {
        if (!busy) onOpenChange(next);
      }}
    >
      <RD.Portal>
        <RD.Overlay className="dialog-veil" />
        <RD.Content
          onKeyDown={onKeyDown}
          onOpenAutoFocus={(event) => {
            const target =
              focusSelector && event.currentTarget instanceof HTMLElement
                ? event.currentTarget.querySelector<HTMLElement>(focusSelector)
                : null;
            if (target) {
              event.preventDefault();
              target.focus({ preventScroll: true });
              return;
            }
            if (focusClose) {
              event.preventDefault();
              close.current?.focus({ preventScroll: true });
            }
          }}
          onCloseAutoFocus={(event) => {
            if (restoreFocus) {
              event.preventDefault();
              restoreFocus();
            }
          }}
          {...(!description ? { "aria-describedby": undefined } : {})}
          className={cn("journal-dialog", className)}
        >
          {(title || description) && (
            <div className="dialog-title">
              {title && <RD.Title>{title}</RD.Title>}
              {description && <RD.Description className="muted text-sm mt-1">{description}</RD.Description>}
            </div>
          )}
          <div className="dialog-body">{children}</div>
          <RD.Close asChild>
            <button ref={close} disabled={busy} aria-label="Close" className="icon dialog-close">
              <X className="size-5" />
            </button>
          </RD.Close>
        </RD.Content>
      </RD.Portal>
    </RD.Root>
  );
}
