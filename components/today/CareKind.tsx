import { Glyph, type GlyphName } from "@/components/ui/Glyph";
import type { TaskType } from "@/db/schema";
import { Feather, Camera, Clock } from "lucide-react";

export const taskLabels: Record<TaskType, string> = {
  water: "Water",
  fertilize: "Fertilize",
  rotate: "Rotate",
  mist: "Mist",
  prune: "Prune",
  repot: "Repot",
  dust: "Dust",
  photo: "Photo",
  custom: "Task",
};
export const taskVerbs: Record<TaskType, string> = {
  water: "Watered",
  fertilize: "Fertilized",
  rotate: "Rotated",
  mist: "Misted",
  prune: "Pruned",
  repot: "Repotted",
  dust: "Dusted",
  photo: "Photographed",
  custom: "Completed",
};

export function CareIcon({ type, size = 16 }: { type: TaskType; size?: number }) {
  const extra = { photo: Camera, dust: Feather, custom: Clock };
  if (type === "photo" || type === "dust" || type === "custom") {
    const Icon = extra[type];
    return <Icon aria-hidden className="i" size={size} />;
  }
  return <Glyph name={type satisfies GlyphName} size={size} />;
}

export function CareKind({
  type,
  label,
  compact = false,
}: {
  type: TaskType;
  label?: string | null;
  compact?: boolean;
}) {
  const action = label || taskLabels[type];
  return (
    <span className={compact ? `m-kind in-${type}` : `kind ${type}`} title={action}>
      <CareIcon type={type} size={compact ? 15 : 16} />
      <span className="ellipsis">{action}</span>
    </span>
  );
}
