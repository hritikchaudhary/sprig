"use client";
import { useEffect, useRef, useState } from "react";
import { Card, CardBody, CardHeader, CardTitle } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { diagnosePlantHealth } from "@/lib/actions/diagnose";
import { cn } from "@/lib/utils";
import { PhotoPicker, useRevokePreview, type Preview } from "./PhotoPicker";
import type { Diagnosis } from "@/lib/ai/schemas";

const URGENCY: Record<Diagnosis["urgency"], { label: string; className: string }> = {
  low: { label: "Few visible concerns", className: "bg-(--color-leaf-500)/15 text-(--color-leaf-700)" },
  medium: { label: "Needs attention", className: "bg-(--color-sun-500)/15 text-(--color-sun-600)" },
  high: { label: "Review soon", className: "bg-(--color-warn-500)/15 text-(--color-warn-600)" },
};

export function DiagnoseDialog({ plantId, nickname }: { plantId: string; nickname: string }) {
  const [photo, setPhoto] = useState<Preview | null>(null);
  useRevokePreview(photo);
  const [result, setResult] = useState<Diagnosis | null>(null);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const request = useRef(0);
  const sending = useRef(false);
  useEffect(
    () => () => {
      request.current++;
    },
    [],
  );

  function replace(next: Preview | null) {
    request.current++;
    sending.current = false;
    setPhoto(next);
    setPending(false);
    setResult(null);
    setError("");
  }

  async function check() {
    if (!photo || sending.current) return;
    const current = ++request.current;
    sending.current = true;
    setPending(true);
    setResult(null);
    setError("");
    const form = new FormData();
    form.set("plantId", plantId);
    form.set("file", photo.file);
    const response = await diagnosePlantHealth(form).catch(() => null);
    if (request.current !== current) return;
    sending.current = false;
    setPending(false);
    if (!response?.ok)
      return setError(response?.error ?? "Could not check the photo. Check your connection and retry.");
    setResult(response.data);
  }

  const urgency = result ? URGENCY[result.urgency] : null;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Health check</CardTitle>
        <p className="mt-1 wrap-anywhere text-[13px] text-(--color-ink-muted) leading-snug">
          Check photo shares a smaller image and care context for {nickname} with your AI provider. Sprig does
          not add this picture to Photos. Verify suggestions before treatment.
        </p>
      </CardHeader>
      <CardBody className="space-y-3 wrap-anywhere">
        {photo && (
          <div className="overflow-hidden rounded-(--radius-lg) hairline">
            {/* eslint-disable-next-line @next/next/no-img-element -- local file preview */}
            <img
              src={photo.url}
              alt={"Selected photo of " + nickname}
              className="max-h-56 w-full object-contain"
            />
          </div>
        )}
        <PhotoPicker
          onChoose={replace}
          onError={(reason) => {
            replace(null);
            setError(reason);
          }}
          camera={photo ? "Retake" : "Take a photo"}
          library={photo ? "Replace photo" : "Pick from library"}
        />
        {photo && (
          <div className="flex flex-wrap gap-2">
            <Button onClick={check} loading={pending}>
              {error ? "Retry check" : "Check photo"}
            </Button>
            <Button variant="secondary" onClick={() => replace(null)}>
              {pending ? "Ignore result" : "Clear photo"}
            </Button>
          </div>
        )}
        <p role="status" className="text-sm empty:hidden">
          {pending ? "Examining the photo…" : result ? "AI suggestions ready. Check the evidence." : ""}
        </p>
        {error && (
          <p role="alert" className="text-sm text-(--color-warn-600)">
            {error}
          </p>
        )}

        {result && urgency && (
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <span
                className={cn(
                  "rounded-(--radius-pill) px-2.5 py-1 text-[12px] font-semibold capitalize",
                  urgency.className,
                )}
              >
                {urgency.label}
              </span>
              <span className="text-[12px] text-(--color-ink-muted)">{result.urgency} urgency</span>
            </div>
            <p className="text-[14px] leading-relaxed">{result.summary}</p>

            {result.issues.length > 0 && (
              <div>
                <p className="mb-1 text-[12px] font-semibold uppercase tracking-wide text-(--color-ink-muted)">
                  Possible issues
                </p>
                <ul className="space-y-1.5">
                  {result.issues.map((iss, i) => (
                    <li key={i} className="text-[13px]">
                      <span className="font-medium">{iss.name}</span>
                      <span className="text-(--color-ink-muted)">
                        {" "}
                        — {iss.evidence}{" "}
                        <span className="text-(--color-ink-subtle)">
                          (AI confidence {Math.round(iss.confidence * 100)}%)
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {result.actions.length > 0 && (
              <div>
                <p className="mb-1 text-[12px] font-semibold uppercase tracking-wide text-(--color-ink-muted)">
                  Suggestions to consider
                </p>
                <ul className="space-y-1.5">
                  {result.actions.map((a, i) => (
                    <li key={i} className="flex gap-2 text-[13px]">
                      <span className="text-(--color-leaf-600)">✓</span>
                      <span>
                        {a.step} <span className="text-(--color-ink-muted)">· {a.when}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </CardBody>
    </Card>
  );
}
