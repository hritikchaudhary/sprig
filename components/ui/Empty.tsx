import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function Empty({
  icon,
  title,
  message,
  action,
  className,
}: {
  icon?: ReactNode;
  title: string;
  message?: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center text-center py-16 px-6",
        className,
      )}
    >
      {icon && <div className="mb-4 text-4xl">{icon}</div>}
      <h3 className="text-[20px] font-semibold tracking-tight">{title}</h3>
      {message && (
        <p className="mt-1 max-w-sm text-[14px] text-(--color-ink-muted)">{message}</p>
      )}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}
