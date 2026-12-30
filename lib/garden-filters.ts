import type { PlantSort } from "./queries";

export type GardenView = "grid" | "list" | "rooms";
export type GardenFilters = {
  query: string;
  room: string;
  sort: PlantSort;
  archived: boolean;
  safety: string;
  due?: boolean;
};
export type GardenPageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export const sortOptions: { value: PlantSort; label: string }[] = [
  { value: "lastUpdated", label: "Recently used" },
  { value: "due", label: "Next care" },
  { value: "recent", label: "Newest first" },
  { value: "oldest", label: "Oldest first" },
  { value: "nickname", label: "By name (A→Z)" },
  { value: "health", label: "By estimated health" },
];

export function readFilters(
  params: Awaited<GardenPageProps["searchParams"]>,
  petSafety: boolean,
): GardenFilters {
  const text = (key: string) => (typeof params[key] === "string" ? params[key].trim() : "");
  const safety = text("safety");
  return {
    query: text("q"),
    archived: text("archived") === "1",
    room: text("room"),
    due: text("due") === "1" && text("archived") !== "1",
    sort: sortOptions.find((option) => option.value === text("sort"))?.value ?? "lastUpdated",
    safety: petSafety && ["safe", "toxic", "unknown"].includes(safety) ? safety : "",
  };
}

export function gardenHref(view: GardenView, filters: GardenFilters) {
  const params = new URLSearchParams();
  if (filters.archived) params.set("archived", "1");
  if (filters.query.trim()) params.set("q", filters.query.trim());
  if (filters.due && !filters.archived) params.set("due", "1");
  if (filters.room) params.set("room", filters.room);
  if (filters.sort !== "lastUpdated") params.set("sort", filters.sort);
  if (filters.safety) params.set("safety", filters.safety);
  const path = view === "grid" ? "/plants" : "/plants/" + view;
  return params.size ? path + "?" + params : path;
}
