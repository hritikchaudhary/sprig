"use client";

import { useEffect, useRef } from "react";
import { useHydrated } from "@/lib/use-hydrated";
import { Camera, ImagePlus } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { ACCEPT_PHOTO, PHOTO_REQUIREMENTS, validPhoto } from "@/lib/photo-input";

export type Preview = { file: File; url: string };

// A persistent input per source lets mobile browsers honor capture reliably.
// Clearing the native input also makes the same file retryable after failure.
export function PhotoPicker({
  onChoose,
  onError,
  onDecodingChange,
  disabled = false,
  camera = "Take a photo",
  library = "Pick from library",
}: {
  onChoose: (photo: Preview) => void;
  onError: (reason: string) => void;
  onDecodingChange?: (decoding: boolean) => void;
  disabled?: boolean;
  camera?: string;
  library?: string;
}) {
  const hydrated = useHydrated();
  const take = useRef<HTMLInputElement>(null);
  const choose = useRef<HTMLInputElement>(null);
  const generation = useRef(0);
  useEffect(
    () => () => {
      generation.current++;
      onDecodingChange?.(false);
    },
    [onDecodingChange],
  );

  async function pick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const id = ++generation.current;
    if (!validPhoto(file)) {
      onDecodingChange?.(false);
      return onError(PHOTO_REQUIREMENTS);
    }
    onDecodingChange?.(true);
    const url = URL.createObjectURL(file);
    try {
      const image = new Image();
      image.src = url;
      await image.decode();
      if (image.naturalWidth * image.naturalHeight > 50000000) throw Error("Photo too large");
    } catch {
      URL.revokeObjectURL(url);
      if (id === generation.current) {
        onDecodingChange?.(false);
        onError("Could not open this image. Choose a readable photo up to 50 megapixels.");
      }
      return;
    }
    if (id !== generation.current) {
      URL.revokeObjectURL(url);
      return;
    }
    onDecodingChange?.(false);
    onChoose({ file, url });
  }
  return (
    <>
      <input hidden type="file" ref={take} accept={ACCEPT_PHOTO} capture="environment" onChange={pick} />
      <input hidden type="file" ref={choose} accept={ACCEPT_PHOTO} onChange={pick} />
      <div className="flex flex-wrap gap-2">
        <Button type="button" disabled={!hydrated || disabled} onClick={() => take.current?.click()}>
          <Camera className="size-4" />
          {camera}
        </Button>
        <Button
          type="button"
          variant="secondary"
          disabled={!hydrated || disabled}
          onClick={() => choose.current?.click()}
        >
          <ImagePlus className="size-4" />
          {library}
        </Button>
      </div>
    </>
  );
}

export function useRevokePreview(photo: Preview | null) {
  useEffect(
    () => () => {
      if (photo) URL.revokeObjectURL(photo.url);
    },
    [photo],
  );
}
