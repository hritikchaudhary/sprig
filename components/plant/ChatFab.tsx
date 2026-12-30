"use client";
import { useRef, useState } from "react";
import { Glyph } from "@/components/ui/Glyph";
import { LazyPlantChat } from "./LazyChat";

import type { Plant, Species } from "@/db/schema";

// Lazy-load the transcript only when the header action is used.
export function ChatFab({ plant, species }: { plant: Plant; species: Species | null }) {
  const opener = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        ref={opener}
        type="button"
        onClick={() => setOpen(true)}
        aria-label={`Ask Sprig · Chat about ${plant.nickname}`}
        className="link"
        aria-haspopup="dialog"
      >
        <Glyph name="spark" size={18} />
        Ask Sprig
      </button>
      {open && (
        <LazyPlantChat
          plant={plant}
          species={species}
          onClose={() => setOpen(false)}
          restoreFocus={() => opener.current?.focus()}
        />
      )}
    </>
  );
}
