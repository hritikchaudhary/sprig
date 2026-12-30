import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function relativeTime(ms: number, now = Date.now()): string {
  const diff = ms - now;
  const abs = Math.abs(diff);
  const future = diff > 0;
  const day = 86_400_000;
  const hr = 3_600_000;
  const min = 60_000;
  if (abs < min) return future ? "soon" : "just now";
  if (abs < hr) {
    const v = Math.round(abs / min);
    return future ? `in ${v}m` : `${v}m ago`;
  }
  if (abs < day) {
    const v = Math.round(abs / hr);
    return future ? `in ${v}h` : `${v}h ago`;
  }
  const v = Math.round(abs / day);
  if (v === 1) return future ? "tomorrow" : "yesterday";
  return future ? `in ${v}d` : `${v}d ago`;
}

export function clampStr(s: string, max = 60): string {
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

export function countLabel(count: number, noun: string) {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}
