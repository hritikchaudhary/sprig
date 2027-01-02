"use client";
import * as Toast from "@radix-ui/react-toast";
import { createContext, useCallback, useContext, useState, type ComponentProps, type ReactNode } from "react";
import { CircleCheck, AlertCircle, X } from "lucide-react";
import { cn } from "@/lib/utils";

// F8 reaches the viewport. Give actionable notices more time.
const AUTO_DISMISS_MS = 5000;
const ACTION_DISMISS_MS = 7000;

function ToastRoot({ duration, ...props }: ComponentProps<typeof Toast.Root>) {
  const [focused, setFocused] = useState(false);
  // Radix resumes timers on window focus, even if Undo still has keyboard focus.
  return (
    <Toast.Root
      {...props}
      duration={focused ? Infinity : duration}
      onFocusCapture={() => setFocused(true)}
      onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false);
      }}
    />
  );
}

type ToastTone = "success" | "error" | "info";
type ToastItem = {
  id: number;
  title: string;
  description?: string;
  tone: ToastTone;
  action?: { label: string; onClick: () => void };
};

type ToastApi = {
  toast: (t: Omit<ToastItem, "id">) => void;
  success: (title: string, opts?: Omit<ToastItem, "id" | "title" | "tone">) => void;
  error: (title: string, opts?: Omit<ToastItem, "id" | "title" | "tone">) => void;
};

const Ctx = createContext<ToastApi | null>(null);

export function useToast() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useToast must be used inside <ToasterProvider>");
  return v;
}

let nextId = 1;

const TONE_STYLES: Record<ToastTone, string> = {
  success: "bg-(--color-ink) text-(--color-canvas)",
  error: "bg-[#a13c28] text-white",
  info: "bg-(--color-ink) text-(--color-canvas)",
};

const TONE_ICON: Record<ToastTone, ReactNode> = {
  success: <CircleCheck className="size-[21px] shrink-0" strokeWidth={1.8} />,
  error: <AlertCircle className="h-4 w-4" />,
  info: null,
};

export function ToasterProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);

  const add = useCallback((item: Omit<ToastItem, "id">) => {
    const id = nextId++;
    setItems((previous) => [
      // Supersede routine confirmations without taking away Undo or an error.
      ...previous.filter((notice) => notice.action || notice.tone !== "success"),
      { ...item, id },
    ]);
  }, []);

  const api: ToastApi = {
    toast: add,
    success: (title, opts) => add({ ...(opts ?? {}), title, tone: "success" }),
    error: (title, opts) => add({ ...(opts ?? {}), title, tone: "error" }),
  };

  return (
    <Ctx.Provider value={api}>
      <Toast.Provider duration={AUTO_DISMISS_MS} swipeDirection="down" label="Notifications">
        {children}
        {items.map((item) => (
          <ToastRoot
            key={item.id}
            // Keep the latest action at the visible bottom of the reversed
            // stack. Radix still traverses the newest DOM item first on F8.
            style={{ order: -item.id }}
            duration={item.action ? ACTION_DISMISS_MS : AUTO_DISMISS_MS}
            // Errors announce assertively (interrupt other screen-reader
            // speech); successes/info announce politely.
            type={item.tone === "error" ? "foreground" : "background"}
            className={cn(
              "rounded-[18px] shadow-(--shadow-pop) py-1 pr-1 pl-3 sm:py-[5px] sm:pr-2 sm:pl-[19px]",
              "pointer-events-auto flex shrink-0 items-center gap-2 sm:gap-3 w-fit max-w-[min(92vw,500px)] mx-auto",
              "sprig-toast",
              TONE_STYLES[item.tone],
            )}
            onOpenChange={(open) => {
              if (!open) setItems((prev) => prev.filter((i) => i.id !== item.id));
            }}
          >
            {TONE_ICON[item.tone]}
            <div className="flex-1 min-w-0">
              <Toast.Title
                id={"notice-" + item.id}
                className="text-[14px] wrap-anywhere font-medium leading-tight"
              >
                {item.title}
              </Toast.Title>
              {item.description && (
                <Toast.Description className="text-[12px] opacity-90 leading-snug">
                  {item.description}
                </Toast.Description>
              )}
            </div>
            {item.action && (
              <>
                <Toast.Action altText={item.action.label} asChild onClick={item.action.onClick}>
                  <button
                    aria-describedby={"notice-" + item.id}
                    className="inline-flex min-h-11 items-center gap-1 text-sm font-bold underline underline-offset-2 px-1 py-1 rounded-(--radius-xs) outline-none focus-visible:ring-2 focus-visible:ring-white/60 hover:opacity-80"
                  >
                    {item.action.label}
                  </button>
                </Toast.Action>
                <Toast.Close
                  aria-label="Dismiss"
                  aria-describedby={"notice-" + item.id}
                  className="grid size-11 shrink-0 place-items-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-white/60 hover:bg-white/15"
                >
                  <X className="h-4 w-4" />
                </Toast.Close>
              </>
            )}
          </ToastRoot>
        ))}
        <Toast.Viewport
          aria-label="Sprig notifications (F8)"
          aria-keyshortcuts="F8"
          className="fixed bottom-[calc(76px+env(safe-area-inset-bottom))] min-[851px]:bottom-[max(24px,env(safe-area-inset-bottom))] inset-x-3 z-[60] flex max-h-[28dvh] overflow-y-auto [overflow-anchor:none] flex-col-reverse gap-2 outline-none pointer-events-none"
        />
      </Toast.Provider>
    </Ctx.Provider>
  );
}
