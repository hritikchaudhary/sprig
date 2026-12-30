"use client";
import { countLabel } from "@/lib/utils";
import { useGardenZone } from "@/components/GardenTime";
import { gardenDate } from "@/lib/garden-time";
import { useRef, useState, useLayoutEffect } from "react";
import { useRouter } from "next/navigation";
import { Sparkles } from "lucide-react";
import { applyScheduleProposal, optimizePlantSchedule } from "@/lib/actions/optimize";
import type { Proposal } from "@/lib/optimization";
import { Button } from "@/components/ui/Button";

function describe(zone: string, value: { days: number; date: number } | null) {
  return value ? `${countLabel(value.days, "day")} · ${gardenDate(value.date, zone)}` : "No schedule";
}

export function ScheduleProposal({ plantId, answer }: { plantId: string; answer?: string }) {
  const [proposal, setProposal] = useState<Proposal>();
  const [busy, setBusy] = useState<"preview" | "apply" | "undo">();
  const [selected, select] = useState<string[]>([]);
  const [message, setMessage] = useState("");
  const [undo, setUndo] = useState<string>();
  const trigger = useRef<HTMLButtonElement>(null);
  const request = useRef(0);
  const review = useRef<HTMLFormElement>(null);
  const returnToTrigger = useRef(false);
  useLayoutEffect(() => {
    if (returnToTrigger.current && !proposal && !busy) {
      returnToTrigger.current = false;
      trigger.current?.focus();
    }
  }, [proposal, busy]);
  useLayoutEffect(() => {
    if (proposal) {
      review.current?.scrollIntoView({ block: "nearest" });
      review.current?.querySelector("input")?.focus({ preventScroll: true });
    }
  }, [proposal]);
  const zone = useGardenZone();
  const router = useRouter();

  function cancel() {
    request.current++;
    setBusy(undefined);
    setMessage("");
    setProposal(undefined);
    returnToTrigger.current = true;
  }
  async function preview() {
    if (busy) return;
    setBusy("preview");
    setMessage("");
    const id = ++request.current;
    try {
      const result = await optimizePlantSchedule(plantId, answer);
      if (id !== request.current) return;
      if (!result.ok) return setMessage(result.error);
      if (!result.data.changes.length) return setMessage("No interval changes were suggested.");
      setProposal(result.data);
      select(result.data.changes.map((c) => c.taskType));
    } catch {
      if (id === request.current) setMessage("Could not load the preview. Retry or edit manually.");
    } finally {
      if (id === request.current) setBusy(undefined);
    }
  }
  async function commit(ticket: string, action: "apply" | "undo") {
    if (busy) return;
    setBusy(action);
    setMessage("");
    try {
      const result = await applyScheduleProposal(plantId, ticket, selected);
      if (!result.ok) {
        setMessage(result.error);
        return;
      }
      setUndo(result.data.undo ?? undefined);
      setProposal(undefined);
      setMessage(
        action === "undo"
          ? "Original schedules restored."
          : `Updated ${result.data.count} schedule${result.data.count === 1 ? "" : "s"}.`,
      );
      router.refresh();
    } catch {
      setMessage("Could not confirm the change. Check Care before retrying.");
    } finally {
      setBusy(undefined);
    }
  }
  return (
    <div className="space-y-2 text-sm">
      {!proposal && !undo && (
        <div className="flex flex-wrap gap-2">
          <Button
            ref={trigger}
            type="button"
            size="sm"
            variant={answer ? "secondary" : "primary"}
            loading={busy === "preview"}
            onClick={preview}
          >
            <Sparkles className="size-4" /> {answer ? "Review schedule suggestions" : "Optimize"}
          </Button>
          {busy === "preview" && (
            <Button variant="ghost" size="sm" onClick={cancel}>
              Cancel preview
            </Button>
          )}
        </div>
      )}
      {proposal && (
        <form
          ref={review}
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void commit(proposal.ticket, "apply");
          }}
        >
          <p>{proposal.rationale}</p>
          <fieldset disabled={!!busy}>
            <legend className="font-semibold">Choose schedule changes</legend>
            {proposal.changes.map((change) => (
              <label className="flex gap-3 py-2" key={change.taskType}>
                <input
                  type="checkbox"
                  checked={selected.includes(change.taskType)}
                  onChange={(e) =>
                    select(
                      e.target.checked
                        ? [...selected, change.taskType]
                        : selected.filter((t) => t !== change.taskType),
                    )
                  }
                />
                <span>
                  <strong className="capitalize">{change.taskType}</strong>
                  <span className="block tabular-nums">
                    {describe(zone, change.before)} → {describe(zone, change.after)}
                  </span>
                  <span className="text-(--color-ink-muted)">{change.reason}</span>
                </span>
              </label>
            ))}
          </fieldset>
          <div className="flex flex-wrap gap-2">
            <Button type="button" disabled={!!busy} variant="secondary" onClick={cancel}>
              Cancel
            </Button>
            <Button type="submit" disabled={!selected.length} loading={busy === "apply"}>
              Apply selected
            </Button>
          </div>
        </form>
      )}
      <p role="status">{busy === "preview" ? "Preparing preview…" : message}</p>
      {undo && (
        <div className="flex gap-2">
          <Button size="sm" loading={busy === "undo"} onClick={() => commit(undo, "undo")}>
            Undo schedule changes
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={!!busy}
            onClick={() => {
              setUndo(undefined);
              setMessage("");
            }}
          >
            Done
          </Button>
        </div>
      )}
    </div>
  );
}
