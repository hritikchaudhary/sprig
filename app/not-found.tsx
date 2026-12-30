import { SprigMark } from "@/components/ui/SprigMark";
import { RecoveryHeading } from "@/components/ui/RecoveryHeading";
import Link from "next/link";
import { Sprout } from "lucide-react";
import { Button } from "@/components/ui/Button";

export const metadata = { title: { absolute: "Page not found · Sprig" } };

// Styled 404 — replaces the default unstyled Next not-found page for any
// `notFound()` call or unmatched route.
export default function NotFound() {
  return (
    <main id="main" tabIndex={-1} className="grid min-h-dvh place-items-center px-6 text-center">
      <div className="recovery max-w-sm">
        <SprigMark />
        <RecoveryHeading>Page not found</RecoveryHeading>
        <p className="mt-1 text-[14px] text-(--color-ink-muted)">
          This page may have moved, or the link is broken.
        </p>
        <div className="mt-5">
          <Button asChild>
            <Link href="/">
              <Sprout className="h-4 w-4" /> Back home
            </Link>
          </Button>
        </div>
      </div>
    </main>
  );
}
