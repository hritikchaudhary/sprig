import type { HTMLAttributes } from "react";
import { cn } from "@/lib/utils";

/**
 * Skeleton — a subtly animated shimmer placeholder block.
 *
 * The shimmer is a soft highlight that sweeps left→right across a tinted
 * surface, matching the design tokens (--color-surface-2 base, a faint
 * --color-ink wash for the moving band). The keyframes are defined once,
 * inline, so this primitive is self-contained and doesn't depend on global
 * CSS. Users with `prefers-reduced-motion` get a static block automatically:
 * globals.css forces `animation-duration: 0.01ms` on every element, and we
 * keep a steady (non-flashing) resting appearance so it reads as "loading"
 * rather than a stuck flicker.
 *
 * Accessibility: skeletons are decorative. They're hidden from assistive tech
 * here (`aria-hidden`); the surrounding region should expose its own loading
 * state (e.g. `aria-busy` / a polite live message), as PlantChat does.
 */
export function Skeleton({
  className,
  ...rest
}: HTMLAttributes<HTMLDivElement>) {
  return (
    <>
      <SkeletonKeyframes />
      <div
        aria-hidden
        className={cn(
          "relative overflow-hidden rounded-(--radius-sm) bg-(--color-surface-2)",
          // The moving highlight band.
          "before:absolute before:inset-0 before:-translate-x-full",
          "before:bg-gradient-to-r before:from-transparent before:via-[color-mix(in_oklab,var(--color-ink)_7%,transparent)] before:to-transparent",
          "before:[animation:skeleton-shimmer_1.6s_var(--ease-ios)_infinite]",
          className,
        )}
        {...rest}
      />
    </>
  );
}

/**
 * Injects the shimmer keyframes exactly once. Rendering the same <style> in
 * multiple Skeletons is harmless — identical inline rules dedupe in the
 * cascade — but keeping it tiny keeps the cost negligible.
 */
function SkeletonKeyframes() {
  return (
    <style
      // The keyframe name is namespaced to avoid colliding with anything else.
      dangerouslySetInnerHTML={{
        __html:
          "@keyframes skeleton-shimmer{100%{transform:translateX(100%)}}",
      }}
    />
  );
}

/**
 * CardSkeleton — placeholder shaped like a typical plant card: a thumbnail
 * with a couple of text lines and a trailing status chip slot.
 */
export function CardSkeleton({
  className,
  ...rest
}: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      aria-hidden
      className={cn(
        "flex items-center gap-3 rounded-(--radius-xl) bg-(--color-surface) hairline shadow-(--shadow-soft) p-4",
        className,
      )}
      {...rest}
    >
      <Skeleton className="h-14 w-14 shrink-0 rounded-(--radius-md)" />
      <div className="flex-1 min-w-0 space-y-2">
        <Skeleton className="h-4 w-1/2" />
        <Skeleton className="h-3 w-2/3" />
      </div>
      <Skeleton className="h-6 w-16 rounded-(--radius-pill)" />
    </div>
  );
}

/**
 * ListRowSkeleton — placeholder for a compact list row (avatar + two lines).
 * Use several in a column to stand in for a loading list.
 */
export function ListRowSkeleton({
  className,
  ...rest
}: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      aria-hidden
      className={cn("flex items-center gap-3 py-2", className)}
      {...rest}
    >
      <Skeleton className="h-9 w-9 shrink-0 rounded-full" />
      <div className="flex-1 min-w-0 space-y-1.5">
        <Skeleton className="h-3.5 w-2/5" />
        <Skeleton className="h-3 w-3/5" />
      </div>
    </div>
  );
}

/**
 * TypingDots — a calm three-dot "assistant is typing" indicator. Lives here
 * alongside the loading primitives so loading states share one home. Used by
 * PlantChat while a response is streaming but no text has arrived yet.
 */
export function TypingDots({ className }: { className?: string }) {
  return (
    <>
      <TypingDotsKeyframes />
      <span
        role="status"
        aria-label="Assistant is typing"
        className={cn("inline-flex items-center gap-1", className)}
      >
        {[0, 1, 2].map((i) => (
          <span
            key={i}
            className="h-1.5 w-1.5 rounded-full bg-(--color-ink-muted) [animation:typing-bounce_1.2s_ease-in-out_infinite]"
            style={{ animationDelay: `${i * 0.16}s` }}
          />
        ))}
      </span>
    </>
  );
}

function TypingDotsKeyframes() {
  return (
    <style
      dangerouslySetInnerHTML={{
        __html:
          "@keyframes typing-bounce{0%,80%,100%{opacity:.35;transform:translateY(0)}40%{opacity:1;transform:translateY(-2px)}}",
      }}
    />
  );
}
