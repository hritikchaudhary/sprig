import { Chip } from "@/components/ui/Chip";
import { PawPrint, ShieldCheck, HelpCircle } from "lucide-react";
import { plantSafety } from "@/lib/safety";

/**
 * Pet/child safety chip derived from a species' toxicity note. Green = pet-safe,
 * red = toxic, grey = unknown.
 */
export function SafetyBadge({ toxicity }: { toxicity?: string | null }) {
  const { level, label } = plantSafety(toxicity);
  if (level === "toxic")
    return (
      <Chip tone="warn">
        <PawPrint className="h-3 w-3" /> {label}
      </Chip>
    );
  if (level === "safe")
    return (
      <Chip tone="leaf">
        <ShieldCheck className="h-3 w-3" /> {label}
      </Chip>
    );
  return (
    <Chip tone="neutral">
      <HelpCircle className="h-3 w-3" /> {label}
    </Chip>
  );
}
