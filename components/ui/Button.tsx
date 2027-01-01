"use client";
import { Slot } from "@radix-ui/react-slot";
import { Loader2 } from "lucide-react";
import { forwardRef, type ButtonHTMLAttributes } from "react";
import { cn } from "@/lib/utils";

type Variant = "primary" | "secondary" | "ghost" | "danger" | "tinted";
type Size = "sm" | "md" | "lg" | "icon";

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: Variant;
  size?: Size;
  asChild?: boolean;
  loading?: boolean;
};

const VARIANTS: Record<Variant, string> = {
  primary: "bg-(--pine) text-(--paper) hover:opacity-90 active:scale-[0.98]",
  secondary: "bg-(--color-surface) text-(--color-ink) hairline hover:bg-(--color-surface-2)",
  ghost: "text-(--color-ink) hover:bg-(--color-surface-2)",
  danger: "bg-[#a13c28] text-white hover:opacity-90 active:scale-[0.98]",
  tinted:
    "bg-[color-mix(in_oklab,var(--color-leaf-500)_14%,transparent)] text-(--color-leaf-700) hover:bg-[color-mix(in_oklab,var(--color-leaf-500)_22%,transparent)]",
};

const SIZES: Record<Size, string> = {
  sm: "min-h-11 py-2 px-4 text-[14px] rounded-full gap-1.5",
  md: "min-h-11 py-2 px-[18px] text-[15px] rounded-full gap-2",
  lg: "min-h-12 py-2 px-6 text-[16px] rounded-full gap-2",
  icon: "size-11 rounded-full grid place-items-center",
};

// Only the icon↔label spacing from each size — applied to the inner span that
// holds the children during loading, so their spacing is preserved.
const SIZE_GAP: Record<Size, string> = {
  sm: "gap-1.5",
  md: "gap-2",
  lg: "gap-2",
  icon: "",
};

export const Button = forwardRef<HTMLButtonElement, Props>(function Button(
  { variant = "primary", size = "md", className, asChild, loading, children, ...rest },
  ref,
) {
  const Comp = asChild ? Slot : "button";
  return (
    <Comp
      ref={ref as never}
      aria-busy={!!loading}
      className={cn(
        "relative inline-flex items-center justify-center font-bold leading-tight tracking-[-.015em] select-none",
        "transition active:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--color-leaf-500)/40",
        "disabled:opacity-70 disabled:pointer-events-none",
        VARIANTS[variant],
        SIZES[size],
        className,
      )}
      {...rest}
      disabled={rest.disabled || loading}
    >
      {asChild ? (
        // Slot accepts exactly one child — pass it through untouched.
        children
      ) : loading ? (
        <>
          {/* Keep the label readable at its natural width while busy. */}
          <span className={cn("inline-flex items-center justify-center", SIZE_GAP[size])}>{children}</span>
          <Loader2 className="absolute bottom-0.5 size-2.5 animate-spin" aria-hidden />
        </>
      ) : (
        children
      )}
    </Comp>
  );
});
