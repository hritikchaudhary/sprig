"use client";
import { clientRequestId } from "@/lib/client-request-id";
import { useHydrated } from "@/lib/use-hydrated";
import { ACCEPT_PHOTO, validPhoto, PHOTO_REQUIREMENTS } from "@/lib/photo-input";
import { useEffect, useRef, useState, useTransition } from "react";
import type { Photo, Plant } from "@/db/schema";
import { Dialog } from "@/components/ui/Dialog";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { Button } from "@/components/ui/Button";
import { BlurhashImage } from "@/components/ui/BlurhashImage";
import { imageUrl } from "@/lib/imagePaths";
import { addPhoto, deletePhoto, setHeroPhoto } from "@/lib/actions/photos";
import { useGardenZone } from "@/components/GardenTime";
import { gardenDate } from "@/lib/garden-time";
import { ChevronLeft, ChevronRight, ImagePlus, Star, Trash } from "lucide-react";

export function PlantPhotos({ plant, photos }: { plant: Plant; photos: Photo[] }) {
  const hydrated = useHydrated();
  const confirm = useConfirm();
  const [view, setView] = useState<Photo>();
  const zone = useGardenZone();
  const index = view ? photos.findIndex((photo) => photo.id === view.id) : -1;
  function step(offset: number) {
    setView(photos[(index + offset + photos.length) % photos.length]);
  }
  const opener = useRef<HTMLButtonElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const [busy, setBusy] = useState("");
  const focusAdd = useRef(false);
  const [retry, setRetry] = useState<{ file: File; requestId: string }>();
  const inFlight = useRef(false);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!pending && focusAdd.current) {
      focusAdd.current = false;
      addButton.current?.focus();
    }
  }, [pending]);

  async function remove(photo: Photo, trigger: HTMLButtonElement) {
    if (
      pending ||
      !(await confirm({
        trigger,
        title:
          "Delete photo " +
          (photos.findIndex((item) => item.id === photo.id) + 1) +
          " of " +
          plant.nickname +
          "?",
        description:
          "This removes it from Photos and Timeline. The newest remaining photo or plant emoji will replace a deleted cover.",
        confirmLabel: "Delete photo",
        danger: true,
      }))
    )
      return;
    setBusy("delete:" + photo.id);
    setError(null);
    start(async () => {
      try {
        const result = await deletePhoto(plant.id, photo.id);
        if (!result.ok) return setError(result.error);
        if (result.data.warning) setError(result.data.warning);
        focusAdd.current = true;
      } catch {
        setError("Could not confirm deletion. Refresh before retrying.");
      } finally {
        setBusy("");
      }
    });
  }

  function pin(photo: Photo) {
    if (pending || photo.id === plant.heroPhotoId) return;
    setBusy("cover:" + photo.id);
    setError(null);
    start(async () => {
      try {
        const result = await setHeroPhoto(plant.id, photo.id);
        if (!result.ok) setError(result.error);
      } catch {
        setError("Could not confirm this cover. Refresh and retry.");
      } finally {
        setBusy("");
      }
    });
  }

  function handleFile(file: File, requestId: string = clientRequestId()) {
    if (pending || inFlight.current) return;
    if (requestId !== retry?.requestId) setRetry(undefined);
    if (!validPhoto(file)) {
      setError(PHOTO_REQUIREMENTS);
      return;
    }
    inFlight.current = true;
    setError(null);
    setUploading(true);
    // Pass the File straight to the server action — React serializes it across
    // the boundary and the action converts it to a Buffer server-side. (Building
    // a Buffer here and sending that tripped Flight's array-nesting guard.)
    start(async () => {
      try {
        // Newly added photos become the plant's display image (latest wins);
        // the star on any photo re-pins a different one as the cover.
        const result = await addPhoto({ plantId: plant.id, file, setHero: true, requestId });
        if (!result.ok) {
          setRetry({ file, requestId });
          return setError(result.error);
        }
        setRetry(undefined);
        focusAdd.current = true;
      } catch {
        setRetry({ file, requestId });
        setError("Could not confirm this upload. Retry to check whether it was saved.");
      } finally {
        inFlight.current = false;
        setUploading(false);
      }
    });
  }

  return (
    <div>
      <input
        ref={fileRef}
        id="plant-photo-file"
        type="file"
        aria-label="Choose plant photo"
        accept={ACCEPT_PHOTO}
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) handleFile(f);
        }}
      />
      <div className="between subheading">
        <h3>Photos</h3>
        <button
          className="link"
          ref={addButton}
          id="add-photo"
          type="button"
          onClick={() => fileRef.current?.click()}
          disabled={!hydrated || pending}
          aria-busy={uploading && !retry}
        >
          <ImagePlus className="size-[18px]" aria-hidden />
          Add photo
        </button>
      </div>
      <p role="status">
        {uploading
          ? "Uploading and preparing photo…"
          : busy.startsWith("delete:")
            ? "Deleting photo…"
            : busy
              ? "Updating cover…"
              : ""}
      </p>
      {error && (
        <p role="alert" className="mt-2 text-[12px] text-(--color-warn-500)">
          {error}
        </p>
      )}
      {retry && (
        <div className="mt-2 flex flex-wrap gap-2">
          <Button
            variant="secondary"
            disabled={pending}
            loading={uploading}
            onClick={() => handleFile(retry.file, retry.requestId)}
          >
            Retry upload
          </Button>
          <Button
            variant="ghost"
            disabled={pending}
            onClick={() => {
              setRetry(undefined);
              setError(null);
              addButton.current?.focus();
            }}
          >
            Clear selection
          </Button>
        </div>
      )}
      <div className="album">
        {photos.length === 0 && (
          <div className="empty">
            <ImagePlus className="mx-auto" aria-hidden />
            <h3>Start a photo journal</h3>
            <p>Add a picture to track new growth.</p>
          </div>
        )}
        {photos.map((p, index) => (
          <div key={p.id} className="min">
            <button
              id={"photo-" + p.id}
              aria-label={`View photo ${index + 1}`}
              onClick={(e) => {
                opener.current = e.currentTarget;
                setView(p);
              }}
              className="photo"
            >
              <BlurhashImage
                src={imageUrl(plant.id, p.id, "thumb")}
                blurhash={p.blurhash}
                alt={plant.nickname}
                className="h-full w-full"
              />
              {plant.heroPhotoId === p.id && <span className="album-cover">Cover</span>}
            </button>
            <div className="flex items-center justify-between text-(--mute)">
              <button
                disabled={pending}
                aria-pressed={plant.heroPhotoId === p.id}
                aria-label={`Set photo ${index + 1} as cover`}
                className="icon"
                aria-busy={busy === "cover:" + p.id}
                onClick={() => pin(p)}
              >
                <Star className="h-4 w-4" fill={plant.heroPhotoId === p.id ? "currentColor" : "none"} />
              </button>

              <button
                disabled={pending}
                aria-label={`Delete photo ${index + 1}`}
                className="icon"
                aria-busy={busy === "delete:" + p.id}
                onClick={(event) => void remove(p, event.currentTarget)}
              >
                <Trash className="h-4 w-4" />
              </button>
            </div>
          </div>
        ))}
      </div>
      <p className="meta mt-2">New photos become the cover. Use the star to change it.</p>
      <Dialog
        className="photo-viewer"
        focusClose
        open={index >= 0}
        onKeyDown={(event) => {
          if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey || photos.length < 2) return;
          if (event.key === "ArrowLeft") step(-1);
          if (event.key === "ArrowRight") step(1);
        }}
        onOpenChange={(v) => {
          if (!v) setView(undefined);
        }}
        restoreFocus={() => opener.current?.focus()}
        title={plant.nickname}
      >
        {view && (
          <>
            <BlurhashImage
              key={view.id}
              retryable
              className="aspect-square w-full"
              src={imageUrl(plant.id, view.id, "full")}
              alt={plant.nickname}
            />
            <div className="between mt-2">
              {photos.length > 1 && (
                <button className="icon" aria-label="Previous photo" onClick={() => step(-1)}>
                  <ChevronLeft size={20} />
                </button>
              )}
              <span className="meta text-center" role="status">
                {gardenDate(view.takenAt, zone)}
                {photos.length > 1 && ` · ${index + 1} of ${photos.length}`}
              </span>
              {photos.length > 1 && (
                <button className="icon" aria-label="Next photo" onClick={() => step(1)}>
                  <ChevronRight size={20} />
                </button>
              )}
            </div>
          </>
        )}
      </Dialog>
    </div>
  );
}
