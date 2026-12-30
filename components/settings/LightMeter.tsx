"use client";
import { useRef, useState, useEffect } from "react";

import { Card, CardBody, CardHeader, CardTitle } from "@/components/ui/Card";
import { NativeSelect } from "@/components/ui/Field";
import { Button } from "@/components/ui/Button";

import { measureRoomLight } from "@/lib/actions/light";
import { setRoomLight } from "@/lib/actions/rooms";
import { Camera, ImagePlus, Sun } from "lucide-react";
import type { LightEstimation } from "@/lib/ai/schemas";

const LEVEL_LABEL: Record<LightEstimation["level"], string> = {
  low: "Low light",
  medium: "Medium light",
  bright_indirect: "Bright indirect",
  direct: "Direct sun",
};

type RoomOpt = { id: string; name: string; emoji?: string | null };

/**
 * Light meter — estimate a spot's light from a photo (estimateLight call site)
 * and optionally write the result onto a room's lightLevel.
 */
export function LightMeter({ rooms }: { rooms: RoomOpt[] }) {
  const request = useRef(0);
  const fileRef = useRef<HTMLInputElement>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [result, setResult] = useState<LightEstimation | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [roomId, setRoomId] = useState("");
  const [pending, setPending] = useState<"reading" | "applying">();
  const [saved, setSaved] = useState("");
  useEffect(
    () => () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    },
    [previewUrl],
  );
  useEffect(
    () => () => {
      request.current++;
    },
    [],
  );
  const selected = rooms.find((room) => room.id === roomId);

  function pick(fromLibrary: boolean) {
    const el = fileRef.current;
    if (!el) return;
    if (fromLibrary) el.removeAttribute("capture");
    else el.setAttribute("capture", "environment");
    el.click();
  }

  async function handleFile(file: File) {
    const version = ++request.current;
    setError(null);
    setSaved("");
    setResult(null);
    setPreviewUrl(null);
    setPending(undefined);
    if (!file.size || file.size > 10 * 1024 * 1024 || !/^image\/(jpeg|png|avif|webp)$/.test(file.type))
      return setError("Choose a JPEG, PNG, AVIF or WebP up to 10 MB.");
    setPreviewUrl(URL.createObjectURL(file));
    const fd = new FormData();
    fd.append("file", file);
    setPending("reading");
    const response = await measureRoomLight(fd).catch(() => null);
    if (version !== request.current) return;
    setPending(undefined);
    if (!response?.ok) {
      setPreviewUrl(null);
      return setError(response?.error ?? "Could not read this photo. Try again.");
    }
    setResult(response.data);
  }

  async function apply() {
    if (!result || !selected || pending) return;
    setError(null);
    setPending("applying");
    const response = await setRoomLight(selected.id, result.level).catch(() => null);
    setPending(undefined);
    if (!response?.ok) return setError(response?.error ?? "Could not confirm this light level. Retry Apply.");
    setSaved(LEVEL_LABEL[result.level] + " saved to " + response.data.name + ".");
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Light meter</CardTitle>
        <p className="mt-1 text-[13px] text-(--color-ink-muted) leading-snug">
          Your AI provider receives a smaller photo to estimate light and suggest plants. This is an estimate
          from a single image. Sprig does not keep this photo.
        </p>
      </CardHeader>
      <CardBody className="space-y-3">
        <input
          ref={fileRef}
          type="file"
          aria-label="Room photo"
          accept="image/jpeg,image/png,image/avif,image/webp"
          capture="environment"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) handleFile(f);
            e.target.value = "";
          }}
        />

        {previewUrl && (
          <div className="overflow-hidden rounded-(--radius-lg) hairline">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={previewUrl} alt="Spot to measure" className="max-h-56 w-full object-cover" />
          </div>
        )}

        {pending === "reading" && (
          <p role="status" className="text-center text-[13px] text-(--color-ink-muted)">
            Reading the light…
          </p>
        )}

        {error && (
          <div
            role="alert"
            className="rounded-(--radius-md) bg-(--color-warn-500)/10 p-3 text-[13px] text-(--color-warn-600)"
          >
            {error}
          </div>
        )}

        {result && (
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <Sun className="h-5 w-5 text-(--color-sun-500)" />
              <span className="text-[16px] font-semibold">{LEVEL_LABEL[result.level]}</span>
            </div>
            <p className="text-[14px] leading-relaxed">{result.rationale}</p>

            {result.suggested_plants.length > 0 && (
              <div>
                <p className="mb-1 text-[12px] font-semibold uppercase tracking-wide text-(--color-ink-muted)">
                  Try growing
                </p>
                <div className="flex flex-wrap gap-2">
                  {result.suggested_plants.map((p) => (
                    <span
                      key={p}
                      className="rounded-(--radius-pill) bg-(--color-surface-2) hairline px-3 py-1 text-[13px]"
                    >
                      {p}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {!rooms.length && <p>Add a room above to save this estimate.</p>}
            {rooms.length > 0 && (
              <div className="flex items-end gap-2 pt-1">
                <div className="flex-1">
                  <label htmlFor="light-room" className="text-[12px] text-(--color-ink-muted)">
                    Save to room
                  </label>
                  <NativeSelect
                    id="light-room"
                    value={selected?.id ?? ""}
                    disabled={pending === "applying"}
                    onChange={(e) => {
                      setRoomId(e.target.value);
                      setSaved("");
                    }}
                  >
                    <option value="">Choose a room</option>
                    {rooms.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.emoji} {r.name}
                      </option>
                    ))}
                  </NativeSelect>
                </div>
                <Button
                  size="sm"
                  onClick={apply}
                  loading={pending === "applying"}
                  disabled={!selected || !!saved}
                >
                  Apply
                </Button>
              </div>
            )}
          </div>
        )}

        <p role="status" className="text-sm text-(--color-leaf-700)">
          {saved}
        </p>
        <div className="flex gap-2">
          <Button size="sm" className="flex-1" onClick={() => pick(false)} disabled={pending === "applying"}>
            {previewUrl ? (
              "Retake photo"
            ) : (
              <>
                <Camera className="h-4 w-4" /> Take a photo
              </>
            )}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => pick(true)}
            disabled={pending === "applying"}
            aria-label="Pick from library"
          >
            <ImagePlus className="h-4 w-4" />
          </Button>
        </div>
      </CardBody>
    </Card>
  );
}
