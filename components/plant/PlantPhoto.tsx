import type { Plant } from "@/db/schema";
import { imageUrl, type ImageSize } from "@/lib/imagePaths";
import { BlurhashImage } from "@/components/ui/BlurhashImage";
import { Glyph } from "@/components/ui/Glyph";

export type PhotoPlant = Pick<Plant, "id" | "nickname" | "heroPhotoId" | "emoji">;

/** A decorative cover next to the plant's visible name, never a nested control. */
export function PlantPhoto({
  plant,
  size = "thumb",
  priority = false,
}: {
  plant: PhotoPlant;
  size?: ImageSize;
  priority?: boolean;
}) {
  const photo = plant.heroPhotoId;
  return (
    <div className={photo ? "photo" : "photo blank"} aria-hidden>
      {photo ? (
        <BlurhashImage src={imageUrl(plant.id, photo, size)} alt="" priority={priority} />
      ) : plant.emoji && plant.emoji !== "🪴" ? (
        <span className="text-2xl">{plant.emoji}</span>
      ) : (
        <Glyph name="garden" size={28} />
      )}
    </div>
  );
}
