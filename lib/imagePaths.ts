export const IMAGE_SIZES = ["thumb", "card", "full"] as const;
export type ImageSize = (typeof IMAGE_SIZES)[number];

export function imageUrl(plantId: string, id: string, size: ImageSize): string {
  return `/api/images/${plantId}/${id}-${size}.webp`;
}
