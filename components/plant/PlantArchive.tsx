"use client";

import { useState, useTransition } from "react";
import { archivePlant, restorePlant } from "@/lib/actions/plants";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { Glyph } from "@/components/ui/Glyph";
import { useToast } from "@/components/ui/Toaster";

export function PlantArchive({ id, name, archived }: { id: string; name: string; archived: boolean }) {
  const confirm = useConfirm();
  const toast = useToast();
  const [busy, change] = useTransition();
  const [error, setError] = useState("");
  return (
    <>
      <button
        type="button"
        className={archived ? "link gap" : "link gap danger"}
        disabled={busy}
        aria-busy={busy}
        onClick={async (event) => {
          if (busy) return;
          if (
            !archived &&
            !(await confirm({
              trigger: event.currentTarget,
              title: "Archive " + name + "?",
              description:
                "Care reminders will pause. Your plant, photos and history will stay in the archive until you restore it.",
              confirmLabel: "Archive plant",
            }))
          )
            return;
          setError("");
          change(async () => {
            try {
              const result = await (archived ? restorePlant(id) : archivePlant(id));
              if (!result.ok) return setError(result.error);
              toast.success(archived ? "Plant restored" : "Plant archived");
            } catch {
              setError("Could not confirm the change. Check your connection and retry.");
            }
          });
        }}
      >
        <Glyph name="archive" size={18} />
        {archived ? "Restore plant" : "Archive plant"}
      </button>
      {error && (
        <p role="alert" className="danger">
          {error}
        </p>
      )}
    </>
  );
}
