"use client";
import { useRef, useState } from "react";
import { BlurhashImage } from "@/components/ui/BlurhashImage";
import { Dialog } from "@/components/ui/Dialog";
import { showPlantTab } from "@/components/ui/Tabs";
import { imageUrl } from "@/lib/imagePaths";
import { PlantPhoto, type PhotoPlant } from "./PlantPhoto";

export function PlantPortrait({ plant, blurhash }: { plant: PhotoPlant; blurhash?: string | null }) {
  const opener = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const photo = plant.heroPhotoId;
  return (
    <aside className="portrait" aria-label="Plant photo" style={{ viewTransitionName: "plant-hero" }}>
      <div className="portrait-frame">
        <button
          type="button"
          ref={opener}
          className="portrait-button"
          aria-label={photo ? "Enlarge photo" : "Add a photo"}
          onClick={() => {
            if (photo) return setOpen(true);
            showPlantTab("photos");
            document.getElementById("plant-photo-file")?.click();
            requestAnimationFrame(() => document.getElementById("add-photo")?.focus());
          }}
        />
        {photo ? (
          <div className="photo">
            <BlurhashImage
              src={imageUrl(plant.id, photo, "card")}
              blurhash={blurhash}
              alt={plant.nickname}
              priority
              retryable
            />
          </div>
        ) : (
          <PlantPhoto plant={plant} />
        )}
      </div>
      {photo && (
        <Dialog
          open={open}
          onOpenChange={setOpen}
          restoreFocus={() => opener.current?.focus({ preventScroll: true })}
          title={plant.nickname}
          className="photo-viewer"
          focusClose
        >
          <BlurhashImage
            className="aspect-square w-full"
            src={imageUrl(plant.id, photo, "full")}
            alt={plant.nickname}
            retryable
          />
        </Dialog>
      )}
    </aside>
  );
}
