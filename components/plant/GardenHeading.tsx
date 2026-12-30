import Link from "next/link";
import { Glyph } from "@/components/ui/Glyph";
import { countLabel } from "@/lib/utils";
import type { getGarden } from "@/lib/garden-view";

export function gardenHeading({
  controls: { filters, counts, matched },
  rows,
}: Awaited<ReturnType<typeof getGarden>>) {
  const total = filters.archived ? counts.archived : counts.active;
  const rooms = new Set(rows.map((row) => row.room?.id).filter(Boolean)).size;
  const filtered = !!(filters.query || filters.room || filters.safety || filters.due);
  return {
    title: filters.archived ? "Archive" : "My garden",
    subtitle: (
      <span role="status" aria-label="Garden results">
        {filtered ? (
          <span>
            {matched} of {countLabel(total, filters.archived ? "archived plant" : "plant")}
          </span>
        ) : filters.archived ? (
          countLabel(total, "archived plant") + " · Restoring a plant resumes its care."
        ) : (
          <>
            {countLabel(total, "plant")}
            {rooms > 0 && " across " + countLabel(rooms, "room")}
          </>
        )}
      </span>
    ),
    trailing: (
      <Link href="/plants/wishlist" className="icon mobile" aria-label="Wishlist">
        <Glyph name="heart" size={23} />
      </Link>
    ),
  };
}
