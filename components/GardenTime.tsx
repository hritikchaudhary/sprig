"use client";
import { createContext, useContext, type ReactNode } from "react";

const Zone = createContext("UTC");

export function GardenTime({ zone, children }: { zone: string; children: ReactNode }) {
  return <Zone.Provider value={zone}>{children}</Zone.Provider>;
}

export function useGardenZone() {
  return useContext(Zone);
}
