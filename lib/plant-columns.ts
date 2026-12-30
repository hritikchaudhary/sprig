import "server-only";
import { plants } from "@/db/schema";

// Display projections stay small even when a plant has long notes or a care profile.
export const plantCover = {
  id: plants.id,
  nickname: plants.nickname,
  heroPhotoId: plants.heroPhotoId,
  emoji: plants.emoji,
};
