"use client";
import { clientRequestId } from "@/lib/client-request-id";
import { useGardenZone } from "@/components/GardenTime";
import { gardenDate, gardenDay } from "@/lib/garden-time";
import { useLayoutEffect, useRef, useState, useTransition, type MouseEvent, type PointerEvent } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { logCareAction, undoCare } from "@/lib/actions/plants";
import { completeTask, undoTask } from "@/lib/actions/tasks";
import { Sheet } from "@/components/ui/Sheet";
import Link from "next/link";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { Glyph } from "@/components/ui/Glyph";
import { PlantPhoto, type PhotoPlant } from "@/components/plant/PlantPhoto";
import { CareKind, taskVerbs } from "./CareKind";
import { useToast } from "@/components/ui/Toaster";
import type { TaskType } from "@/db/schema";
import type { Result } from "@/lib/result";

// Keep the physical location of a touch, never the plant or the account.
// A different row or keyboard action should always be available immediately.
type Tap = { x: number; y: number; until: number };
const lastTouch = new WeakMap<Document, Tap>();
function repeatedTap(event: MouseEvent<HTMLButtonElement>) {
  const prior = lastTouch.get(event.currentTarget.ownerDocument);
  if (!prior) return;
  // Use the time of contact, even when a busy main thread handles it later.
  const now = performance.now();
  const when = event.timeStamp > 0 && event.timeStamp <= now ? event.timeStamp : now;
  if (when <= prior.until && Math.hypot(prior.x - event.clientX, prior.y - event.clientY) < 16) return prior;
}

export type CareTarget = {
  plantId: string;
  plantName: string;
  cover?: PhotoPlant;
  taskType: TaskType;
  label?: string | null;
  taskId?: string | null;
  scheduleId: string;
  revision: string | null;
  dueAt: number;
  intervalDays?: number | null;
};

export function QuickLogTile({
  plantId,
  plantName,
  cover,
  taskType,
  label,
  taskId,
  scheduleId,
  revision,
  dueAt,
  intervalDays,
}: CareTarget) {
  const zone = useGardenZone();
  const router = useRouter();
  const pathname = usePathname();
  const confirm = useConfirm();
  const [pending, start] = useTransition();
  const [openedAt, setOpenedAt] = useState(dueAt);
  const anchor = Math.max(openedAt, dueAt);
  const shortDate = (days: number) =>
    new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric" }).format(
      new Date(gardenDay(anchor, zone, days) + "T00:00:00Z"),
    );
  const due = gardenDay(dueAt, zone);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState("");
  const [error, setError] = useState("");
  const button = useRef<HTMLButtonElement>(null);
  const locked = useRef(false);
  const request = useRef<string | null>(null);
  const lastActivation = useRef<Tap | null>(null);
  // The next task can move under a finger before the browser draws it.
  // Keep this one spot protected through the first paint, even after a long
  // render. A different target, a keyboard action or a third tap stays live.
  useLayoutEffect(
    () => () => {
      const activation = lastActivation.current;
      if (!activation || lastTouch.get(document) !== activation) return;
      activation.until = Infinity;
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          // This token cannot extend a newer touch or replace a consumed one.
          activation.until = performance.now() + 650;
        });
      });
    },
    [],
  );
  const contact = useRef<{ x: number; y: number; isTouch: boolean; repeat?: Tap } | null>(null);
  function remember(event: PointerEvent<HTMLButtonElement>) {
    const isTouch = event.pointerType === "touch";
    contact.current = {
      x: event.clientX,
      y: event.clientY,
      isTouch,
      repeat: isTouch ? repeatedTap(event) : undefined,
    };
  }
  const more = useRef<HTMLButtonElement>(null);
  const restored = useRef<HTMLElement | null>(null);
  const toast = useToast();
  const name = label || taskType;
  function run(action: "done" | "skip" | "snooze", days?: number) {
    if (locked.current || pending) return;
    locked.current = true;
    setActive(action + (days ?? ""));
    setError("");
    const buttons = Array.from(
      document.querySelectorAll<HTMLButtonElement>("[data-care]:not([disabled])"),
    ).filter((b) => b.getClientRects().length);
    const index = buttons.indexOf(button.current!);
    const next = buttons[index + 1] ?? buttons[index - 1];
    start(async () => {
      try {
        let description: string | undefined;
        let undo: () => Promise<Result<null>>;
        if (taskId) {
          const result = await completeTask(taskId);
          if (!result.ok) {
            toast.error(result.error);
            router.refresh();
            return;
          }
          undo = () => undoTask(taskId, result.data.completedAt);
        } else {
          if (!revision) return;
          const requestId = (request.current ??= clientRequestId());
          const result = await logCareAction({
            plantId,
            scheduleId,
            revision,
            taskType,
            action,
            snoozeDays: days,
            requestId,
            reason: action === "skip" && taskType === "water" ? "wet" : undefined,
          });
          if (!result.ok) {
            toast.error(result.error);
            router.refresh();
            return;
          }
          request.current = null;
          if (action !== "done") description = "Next " + gardenDate(result.data.nextDueAt, zone);
          undo = () => undoCare({ plantId, logId: result.data.logId });
        }
        const title =
          action === "done"
            ? label
              ? `Completed ${label}`
              : taskVerbs[taskType]
            : action === "skip"
              ? `Skipped ${name}`
              : `Snoozed ${name} ${days}d`;
        toast.success(`${title} · ${plantName}`, {
          description,
          action: {
            label: "Undo",
            onClick: async () => {
              try {
                const result = await undo();
                if (!result.ok) {
                  toast.error(result.error);
                  router.refresh();
                } else toast.success("Care restored");
              } catch {
                toast.error("Could not verify Undo. Refresh to check the task.");
              }
            },
          },
        });
        const target = next?.isConnected
          ? next
          : (document.getElementById("caretitle") ?? document.getElementById("main"));
        restored.current = target;
        setOpen(false);
        if (!open && button.current?.isConnected) target?.focus({ preventScroll: true });
      } catch {
        setError("Could not confirm. Check your connection and retry.");
      } finally {
        locked.current = false;
      }
    });
  }
  return (
    <div className="flex shrink-0 flex-col items-end">
      <div className="row commit">
        <button
          ref={button}
          data-care={scheduleId}
          type="button"
          aria-label={`Mark ${name} done for ${plantName}`}
          disabled={pending}
          aria-busy={pending && active === "done"}
          className="check"
          onPointerDown={remember}
          onPointerCancel={() => {
            contact.current = null;
          }}
          onClick={(event) => {
            const point = contact.current;
            contact.current = null;
            if (event.detail) {
              const owner = event.currentTarget.ownerDocument;
              // WebKit can start a touch in the gap between moving rows,
              // then send only the synthesized click to the next button.
              const repeat = point ? point.repeat : repeatedTap(event);
              if (repeat) {
                // Consume just one repeat. A deliberate follow-up can proceed.
                if (lastTouch.get(owner) === repeat) lastTouch.delete(owner);
                return;
              }
              if (point?.isTouch) {
                const tap = { x: point.x, y: point.y, until: performance.now() + 350 };
                lastTouch.set(owner, tap);
                lastActivation.current = tap;
              }
            }
            if (gardenDay(dueAt, zone) > gardenDay(Date.now(), zone)) {
              void confirm({
                title: "Log this early?",
                description: `${name[0].toUpperCase() + name.slice(1)} for ${plantName} is due ${gardenDate(dueAt, zone)}. ${intervalDays ? "Record it today and count the next interval from that due date, around " + gardenDate(dueAt, zone, intervalDays) + " before weather adjustments?" : "Complete this one-time task today?"}`,
                confirmLabel: "Log today",
                trigger: event.currentTarget,
                danger: false,
              }).then((yes) => {
                if (yes && button.current?.isConnected) run("done");
              });
            } else run("done");
          }}
        >
          {pending && active === "done" ? (
            <Loader2 className="size-5 animate-spin" />
          ) : (
            <Glyph name="check" size={18} />
          )}
          <span>Done</span>
        </button>
        {!taskId && (
          <button
            ref={more}
            aria-expanded={open}
            aria-haspopup="dialog"
            type="button"
            aria-label={`More actions for ${name} on ${plantName}`}
            disabled={pending}
            className="icon"
            onClick={() => {
              setOpenedAt(Date.now());
              restored.current = more.current;
              setOpen(true);
            }}
          >
            <Glyph name="more" size={21} />
          </button>
        )}
      </div>
      {!open && error && (
        <p role="alert" className="max-w-28 text-xs">
          {error}
        </p>
      )}
      <Sheet
        busy={pending}
        restoreFocus={() => restored.current?.focus({ preventScroll: true })}
        open={open}
        onOpenChange={(v) => {
          if (!pending) setOpen(v);
        }}
        title={plantName}
      >
        <div className="taskcontext row">
          {cover && <PlantPhoto plant={cover} />}
          <CareKind type={taskType} label={label} />
          <span className="meta">
            {due === gardenDay(openedAt, zone)
              ? "Today"
              : due === gardenDay(openedAt, zone, -1)
                ? "Yesterday"
                : gardenDate(dueAt, zone)}
          </span>
        </div>
        {[1, 3, 7].map((days) => (
          <button
            type="button"
            key={days}
            className="choice"
            disabled={pending}
            aria-busy={pending && active === "snooze" + days}
            onClick={() => run("snooze", days)}
          >
            {pending && active === "snooze" + days ? (
              <Loader2 className="size-5 animate-spin" />
            ) : (
              <Glyph name="clock" />
            )}
            <strong className="grow">
              Snooze {days} {days === 1 ? "day" : "days"}
            </strong>
            <span className="meta">
              <time dateTime={gardenDay(anchor, zone, days)} title={gardenDate(anchor, zone, days)}>
                {shortDate(days)}
              </time>
            </span>
          </button>
        ))}
        <button
          type="button"
          className="choice task-skip"
          disabled={pending}
          aria-busy={pending && active === "skip"}
          onClick={() => run("skip")}
        >
          {pending && active === "skip" ? (
            <Loader2 className="size-5 animate-spin" />
          ) : (
            <Glyph name="calendar" />
          )}
          <span className="grow">
            <strong>Skip once</strong>
            {taskType === "water" && <span className="meta block">soil still wet</span>}
          </span>
          {intervalDays && (
            <span className="meta">Next {shortDate(Math.max(1, Math.round(intervalDays / 2)))}</span>
          )}
        </button>
        <Link
          replace={pathname === `/plants/${plantId}`}
          className="choice"
          href={`/plants/${plantId}?tab=care#schedule-${encodeURIComponent(scheduleId)}`}
          aria-disabled={pending}
          onNavigate={(event) => {
            if (pending) event.preventDefault();
            else setOpen(false);
          }}
        >
          <Glyph name="edit" />
          <strong className="grow">Edit task</strong>
        </Link>
        {error && (
          <p role="alert" className="danger">
            {error}
          </p>
        )}
      </Sheet>
    </div>
  );
}
