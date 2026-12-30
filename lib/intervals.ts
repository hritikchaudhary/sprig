export const taskTypes = [
  "water",
  "fertilize",
  "repot",
  "prune",
  "mist",
  "rotate",
  "dust",
  "photo",
  "custom",
] as const;
export type TaskType = (typeof taskTypes)[number];

export const intervalBounds: Record<TaskType, [number, number]> = {
  water: [1, 365],
  fertilize: [7, 365],
  repot: [90, 3650],
  prune: [7, 730],
  mist: [1, 60],
  rotate: [3, 365],
  dust: [3, 180],
  photo: [1, 365],
  custom: [1, 3650],
};
