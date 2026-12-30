"use client";

import { useEffect, useRef } from "react";

// A failed navigation can remove the button or link that previously had focus.
export function RecoveryHeading({ children }: { children: string }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  return (
    <h1 ref={heading} tabIndex={-1} className="recovery-title">
      {children}
    </h1>
  );
}
