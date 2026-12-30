"use client";
import dynamic from "next/dynamic";

/**
 * Defers loading PlantChat (and its react-markdown + remark-gfm dependencies,
 * ~50KB gzipped) until the user actually opens the chat from the inline
 * button. Saves bundle on every plant-detail page visit where they don't chat.
 */
export const LazyPlantChat = dynamic(
  () => import("./PlantChat").then((m) => ({ default: m.PlantChat })),
  { ssr: false, loading: () => null },
);
