import type { HTMLAttributes } from "react";
import { cn } from "@/lib/utils";

type Tone = "neutral" | "leaf" | "water" | "sun" | "fertilize" | "warn";

const TONES: Record<Tone, string> = {
  neutral: "bg-(--color-surface-2) text-(--color-ink-muted)",
  leaf:
    "bg-[color-mix(in_oklab,var(--color-leaf-500)_14%,transparent)] text-(--color-leaf-700)",
  water:
    "bg-[color-mix(in_oklab,var(--color-water-500)_14%,transparent)] text-(--color-water-600)",
  sun:
    "bg-[color-mix(in_oklab,var(--color-sun-500)_22%,transparent)] text-(--color-sun-600)",
  fertilize:
    "bg-[color-mix(in_oklab,var(--color-fertilize-500)_18%,transparent)] text-(--color-fertilize-600)",
  warn:
    "bg-[color-mix(in_oklab,var(--color-warn-500)_16%,transparent)] text-(--color-warn-500)",
};

export function Chip({
  tone = "neutral",
  className,
  ...rest
}: HTMLAttributes<HTMLSpanElement> & { tone?: Tone }) {
  return (
    <span
      className={cn(
        "inline-flex max-w-full wrap-anywhere items-center gap-1 px-2.5 py-1 text-[12px] font-medium rounded-(--radius-pill) tabular-nums",
        TONES[tone],
        className,
      )}
      {...rest}
    />
  );
}
