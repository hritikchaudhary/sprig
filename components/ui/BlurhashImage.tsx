"use client";
import { useEffect, useRef, useState } from "react";
import { decode as decodeBlurhash } from "blurhash";
import { cn } from "@/lib/utils";

type Props = {
  src: string;
  blurhash?: string | null;
  alt: string;
  className?: string;
  loading?: "lazy" | "eager";
  priority?: boolean;
  /** Only for a standalone image, never inside an existing link or button. */
  retryable?: boolean;
};

export function BlurhashImage(props: Props) {
  return <Picture key={props.src} {...props} />;
}

function Picture({ src, blurhash, alt, className, loading = "lazy", priority, retryable }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const [status, setStatus] = useState<"loading" | "loaded" | "error">("loading");
  const [attempt, setAttempt] = useState(0);
  const loaded = status === "loaded";

  useEffect(() => {
    if (!blurhash || !canvasRef.current) return;
    try {
      const pixels = decodeBlurhash(blurhash, 32, 32);
      const ctx = canvasRef.current.getContext("2d");
      if (!ctx) return;
      const data = ctx.createImageData(32, 32);
      data.data.set(pixels);
      ctx.putImageData(data, 0, 0);
    } catch {}
  }, [blurhash]);

  // The browser may finish loading the <img> before React attaches `onLoad` —
  // most importantly on the initial server-rendered page, where the image is in
  // the HTML and is often already `complete` by the time we hydrate. `onLoad`
  // never fires for an already-complete image, so without this check the image
  // would stay at opacity-0 (invisible) until an unrelated re-render. Re-check
  // whenever `src` changes; reset to the placeholder for a not-yet-loaded src.
  useEffect(() => {
    const img = imgRef.current;
    if (img?.complete) setStatus(img.naturalWidth ? "loaded" : "error");
  }, [src, attempt]);

  return (
    <div className={cn("relative isolate overflow-hidden bg-(--color-surface-2)", className)}>
      {blurhash && status !== "error" && (
        <canvas
          ref={canvasRef}
          width={32}
          height={32}
          className={cn(
            "absolute inset-0 h-full w-full transition-opacity duration-150",
            loaded ? "opacity-0" : "opacity-100",
          )}
          style={{ filter: "blur(4px)" }}
        />
      )}
      {/* eslint-disable-next-line @next/next/no-img-element -- raw <img> is required for the blurhash crossfade overlay; next/image cannot layer here */}
      <img
        key={attempt}
        ref={imgRef}
        src={src}
        alt={status === "error" ? "" : alt}
        loading={priority ? "eager" : loading}
        fetchPriority={priority ? "high" : "auto"}
        decoding="async"
        className={cn(
          "h-full w-full object-cover transition-opacity duration-150",
          status === "error" || (blurhash && !loaded) ? "opacity-0" : "opacity-100",
        )}
        onLoad={() => setStatus("loaded")}
        onError={() => setStatus("error")}
      />
      {status === "error" && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-(--color-surface-2) text-center text-xs text-(--color-ink-muted)">
          <span role="img" aria-label={alt + " photo unavailable"}>
            🪴
          </span>
          {retryable && (
            <>
              <span>Photo unavailable</span>
              <button
                type="button"
                onClick={() => {
                  setStatus("loading");
                  setAttempt((n) => n + 1);
                }}
                className="min-h-11 px-3 font-medium text-(--color-leaf-700) underline"
              >
                Retry photo
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
