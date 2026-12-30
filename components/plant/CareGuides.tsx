"use client";
import { useEffect, useRef, useState } from "react";
import { Card, CardBody, CardHeader, CardTitle } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { getCareGuide } from "@/lib/actions/guides";
import { BookOpen } from "lucide-react";
import type { CareGuide } from "@/lib/ai/schemas";

const TASKS = ["Repot", "Prune", "Propagate", "Mist", "Fertilize", "Clean leaves"];

/**
 * On-demand, species-specific how-to guides for care tasks. Gated by the AI
 * toggle (mounted only when aiEnabled in PlantCare).
 */
export function CareGuides({ plantId }: { plantId: string }) {
  const [pending, setPending] = useState(false);
  const generation = useRef(0);
  useEffect(
    () => () => {
      generation.current++;
    },
    [],
  );
  const [active, setActive] = useState<string | null>(null);
  const [guide, setGuide] = useState<CareGuide | null>(null);
  const [error, setError] = useState<string | null>(null);

  function cancel() {
    generation.current++;
    setPending(false);
    setActive(null);
    setGuide(null);
    setError(null);
  }

  async function load(task: string) {
    const id = ++generation.current;
    setActive(task);
    setError(null);
    setGuide(null);
    setPending(true);
    const res = await getCareGuide(plantId, task.toLowerCase()).catch(() => null);
    if (id !== generation.current) return;
    setPending(false);
    if (!res?.ok)
      return setError(res?.error ?? "Could not load this guide. Check your connection and retry.");
    setGuide(res.data);
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Care guides</CardTitle>
        <p className="mt-1 text-[13px] text-(--color-ink-muted) leading-snug">
          Choose a task to share the species or plant name with your AI provider. Check the suggested steps
          before using them.
        </p>
      </CardHeader>
      <CardBody className="space-y-3">
        <div className="flex flex-wrap gap-2">
          {TASKS.map((t) => (
            <Button
              key={t}
              size="sm"
              variant={active === t ? "tinted" : "secondary"}
              aria-pressed={active === t}
              aria-label={t + " guide"}
              loading={pending && active === t}
              onClick={() => load(t)}
            >
              {t}
            </Button>
          ))}
        </div>

        <p role="status" className="text-sm empty:hidden">
          {pending ? "Preparing " + active + " guide…" : guide ? active + " guide ready." : ""}
        </p>
        {pending && (
          <Button variant="secondary" onClick={cancel}>
            Ignore pending guide
          </Button>
        )}
        {error && (
          <div
            role="alert"
            className="rounded-(--radius-md) bg-(--color-warn-500)/10 p-3 text-[13px] text-(--color-warn-600)"
          >
            {error} You can still set schedules above.
            {active && (
              <Button variant="secondary" onClick={() => load(active)}>
                Retry {active} guide
              </Button>
            )}
          </div>
        )}

        {guide && (
          <div className="space-y-3 wrap-anywhere pt-1">
            <div className="flex items-center gap-2">
              <BookOpen className="h-4 w-4 text-(--color-leaf-600)" />
              <p className="text-[15px] font-semibold">{guide.title}</p>
            </div>
            <p className="text-[13px] text-(--color-ink-muted)">{guide.summary}</p>
            <ol className="space-y-2.5">
              {guide.steps.map((s, i) => (
                <li key={i} className="flex gap-3">
                  <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-(--color-leaf-500)/15 text-[12px] font-semibold text-(--color-leaf-700)">
                    {i + 1}
                  </span>
                  <div className="min-w-0">
                    <p className="text-[14px] font-medium">{s.step}</p>
                    <p className="text-[13px] text-(--color-ink-muted)">{s.detail}</p>
                  </div>
                </li>
              ))}
            </ol>
            {guide.tips.length > 0 && (
              <div>
                <p className="mb-1 text-[12px] font-semibold uppercase tracking-wide text-(--color-ink-muted)">
                  Tips
                </p>
                <ul className="space-y-1">
                  {guide.tips.map((t, i) => (
                    <li key={i} className="flex gap-2 text-[13px]">
                      <span className="text-(--color-leaf-600)">•</span>
                      <span>{t}</span>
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
