"use client";
import { SprigMark } from "@/components/ui/SprigMark";
import { RecoveryHeading } from "@/components/ui/RecoveryHeading";
import { useTransition } from "react";
import Link from "next/link";
import { RotateCw } from "lucide-react";
import { Button } from "@/components/ui/Button";

// Route-level error boundary. Next.js renders this in place of the segment when
// a render/data error escapes, and reports the error itself (see
// instrumentation.ts onRequestError). Retry fetches fresh server data after a transient failure.
export default function Error({ retry }: { error: Error & { digest?: string }; retry: () => void }) {
  const [pending, start] = useTransition();
  return (
    <main id="main" tabIndex={-1} className="grid min-h-dvh place-items-center px-6 text-center">
      <div className="recovery max-w-sm">
        <SprigMark />
        <RecoveryHeading>Something went wrong</RecoveryHeading>
        <p className="mt-1 text-[14px] text-(--color-ink-muted)">
          An unexpected error interrupted this page. Trying again often clears it.
        </p>
        <div className="mt-5 flex items-center justify-center gap-2">
          <Button loading={pending} onClick={() => start(retry)}>
            <RotateCw className="h-4 w-4" /> Try again
          </Button>
          <Button asChild variant="secondary">
            <Link href="/">Go home</Link>
          </Button>
        </div>
      </div>
    </main>
  );
}
