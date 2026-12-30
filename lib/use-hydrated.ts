"use client";

import { useSyncExternalStore } from "react";

const subscribe = () => () => {};
const ready = () => true;
const waiting = () => false;

// A client-only handler cannot protect a form while the server HTML is visible
// but scripts are still loading. Client-side navigations are ready immediately.
export function useHydrated() {
  return useSyncExternalStore(subscribe, ready, waiting);
}
