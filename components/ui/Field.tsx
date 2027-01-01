"use client";
import { forwardRef, type InputHTMLAttributes, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";
import { cn } from "@/lib/utils";

// 16px is the magic number: iOS Safari auto-zooms the viewport on focus
// whenever a form input has computed font-size < 16px. Lock at 16px to
// prevent that disorienting zoom and the layout shift that follows.
const baseField = cn(
  "w-full rounded-(--radius-md) bg-(--color-surface) hairline",
  "px-3.5 py-3 text-[16px] text-(--color-ink) placeholder-(--color-ink-subtle)",
  "focus:outline-none focus:ring-2 focus:ring-(--color-leaf-500)/30",
  "transition",
);

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input(
  { className, ...rest },
  ref,
) {
  return <input ref={ref} className={cn(baseField, className)} {...rest} />;
});

// Keep the native picker and keyboard behavior. WebKit can force a 24px
// intrinsic height unless the platform appearance is reset.
export const NativeSelect = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(
  function NativeSelect({ className, ...rest }, ref) {
    return (
      <select
        ref={ref}
        className={cn(baseField, "native-select block h-12 max-w-full truncate py-0 pr-9", className)}
        {...rest}
      />
    );
  },
);

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(
  function Textarea({ className, ...rest }, ref) {
    return <textarea ref={ref} className={cn(baseField, "min-h-20 leading-relaxed", className)} {...rest} />;
  },
);

export function Label({
  htmlFor,
  children,
  className,
}: {
  htmlFor?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <label htmlFor={htmlFor} className={cn("text-sm font-bold text-(--color-ink) mb-1.5 block", className)}>
      {children}
    </label>
  );
}
