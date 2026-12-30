"use client";
import "./globals.css";
import { SprigMark } from "@/components/ui/SprigMark";
import { useEffect, useRef, useTransition } from "react";

// Last-resort boundary: catches errors thrown by the ROOT layout itself (e.g. a
// database outage while it resolves theme/settings), where the normal error.tsx
// — which renders inside the layout — can't help. It must provide its own
// <html>/<body>. Kept dependency-free so it works even when most of the app
// failed to initialize.
export default function GlobalError({ retry }: { error: Error & { digest?: string }; retry: () => void }) {
  const heading = useRef<HTMLHeadingElement>(null);
  const [pending, start] = useTransition();
  useEffect(() => heading.current?.focus(), []);
  return (
    <html lang="en">
      <head>
        <title>Couldn’t load · Sprig</title>
      </head>
      <body className="min-h-dvh font-sans">
        <main id="main" tabIndex={-1} className="grid min-h-dvh place-items-center px-6 text-center">
          <div className="recovery max-w-sm">
            <SprigMark />
            <h1 ref={heading} tabIndex={-1} className="recovery-title">
              Sprig couldn’t load
            </h1>
            <p className="mt-1 text-[14px] text-(--color-ink-muted)">
              Something failed while starting the app. If this persists, check that the database is reachable.
            </p>
            <button
              type="button"
              aria-busy={pending}
              disabled={pending}
              onClick={() => start(retry)}
              className="btn mx-auto mt-5"
            >
              Try again
            </button>
            <form action="/" method="get">
              <button className="p-3 underline" type="submit">
                Go home
              </button>
            </form>
          </div>
        </main>
      </body>
    </html>
  );
}
