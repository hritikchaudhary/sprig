"use client";
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Dialog } from "@/components/ui/Dialog";
import { Button } from "@/components/ui/Button";

type ConfirmOptions = {
  title: string;
  trigger?: HTMLElement;
  description?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
};

type Confirm = (options: ConfirmOptions) => Promise<boolean>;
const Context = createContext<Confirm | null>(null);

export function ConfirmProvider({ children }: { children: React.ReactNode }) {
  const [pending, setPending] = useState<ConfirmOptions | null>(null);
  const resolve = useRef<((result: boolean) => void) | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  const cancelled = useRef(false);
  const confirm = useCallback<Confirm>((options) => {
    if (resolve.current) return Promise.resolve(false);
    // WebKit leaves the previously focused field active on a pointer click.
    opener.current =
      options.trigger ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    return new Promise<boolean>((finish) => {
      resolve.current = finish;
      setPending(options);
    });
  }, []);
  useEffect(
    () => () => {
      resolve.current?.(false);
      resolve.current = null;
    },
    [],
  );

  const close = useCallback((result: boolean) => {
    const finish = resolve.current;
    if (!finish) return;
    cancelled.current = !result;
    resolve.current = null;
    setPending(null);
    finish(result);
  }, []);

  useLayoutEffect(() => {
    if (!pending) return;
    // Cancel can receive focus before Radix finishes registering its
    // dismissible layer. While this confirmation is open it owns Escape,
    // including the first keypress over a parent sheet.
    function cancel(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.isComposing || event.defaultPrevented) return;
      event.preventDefault();
      event.stopPropagation();
      close(false);
    }
    window.addEventListener("keydown", cancel, true);
    return () => window.removeEventListener("keydown", cancel, true);
  }, [close, pending]);

  return (
    <Context.Provider value={confirm}>
      {children}
      <Dialog
        open={pending !== null}
        onOpenChange={(next) => {
          if (!next) close(false);
        }}
        title={pending?.title}
        description={pending?.description}
        restoreFocus={() => {
          // A previous save can focus a field during the exit animation.
          // Cancellation belongs to the invoker. After a confirmed action,
          // respect the destination chosen by the successful mutation.
          if (
            !resolve.current &&
            opener.current?.isConnected &&
            (cancelled.current ||
              document.activeElement === document.body ||
              document.activeElement?.closest('[role="dialog"][data-state="closed"]'))
          ) {
            opener.current.focus({ preventScroll: true });
          }
        }}
      >
        <div className="flex flex-wrap gap-2 pt-2">
          <Button variant="secondary" className="flex-1" onClick={() => close(false)}>
            {pending?.cancelLabel ?? "Cancel"}
          </Button>
          <Button
            variant={pending?.danger ? "danger" : "primary"}
            className="flex-1"
            onClick={() => close(true)}
          >
            {pending?.confirmLabel ?? "Confirm"}
          </Button>
        </div>
      </Dialog>
    </Context.Provider>
  );
}

export function useConfirm() {
  const confirm = useContext(Context);
  if (!confirm) throw Error("useConfirm requires ConfirmProvider");
  return confirm;
}
