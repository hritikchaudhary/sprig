import { SprigMark } from "@/components/ui/SprigMark";

// Root loading UI — shown during navigation to any segment without its own
// loading.tsx, and on the first dynamic render. Frame-agnostic on purpose: it
// covers both the AppShell pages and the auth/onboarding pages, so it stays a
// simple centered indicator rather than one layout's skeleton.
export default function Loading() {
  return (
    <main
      id="main"
      tabIndex={-1}
      role="status"
      aria-live="polite"
      className="grid min-h-dvh place-items-center px-6"
    >
      <span className="sr-only">Loading…</span>
      <SprigMark />
    </main>
  );
}
