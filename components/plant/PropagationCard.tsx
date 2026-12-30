"use client";
import { useRef, useState, useTransition } from "react";
import { clientRequestId } from "@/lib/client-request-id";
import { useHydrated } from "@/lib/use-hydrated";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Card, CardBody, CardHeader, CardTitle } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { useToast } from "@/components/ui/Toaster";
import { propagateFrom, advancePropagation } from "@/lib/actions/propagation";
import { GitBranch, Sprout } from "lucide-react";
import type { Plant } from "@/db/schema";

type Stage = "rooting" | "potted" | "established";
const STAGE_LABEL: Record<Stage, string> = {
  rooting: "Rooting",
  potted: "Potted up",
  established: "Established",
};
const STAGE_NEXT: Record<Stage, string> = {
  rooting: "Mark potted up",
  potted: "Mark established",
  established: "Graduate to garden",
};

export function PropagationCard({
  plant,
  cuttings,
}: {
  plant: Plant;
  cuttings: { id: string; nickname: string; propagationStage: string | null }[];
}) {
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const request = useRef<string | null>(null);
  const hydrated = useHydrated();
  const locked = useRef(false);
  const stage = (plant.propagationStage as Stage | null) ?? null;

  // Two activations can arrive before React commits the busy button.
  function submit(save: () => Promise<void>) {
    if (!hydrated || pending || locked.current) return;
    locked.current = true;
    setError("");
    start(async () => {
      try {
        await save();
      } finally {
        locked.current = false;
      }
    });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Propagation</CardTitle>
      </CardHeader>
      <CardBody className="space-y-3">
        {error && (
          <p role="alert" className="text-sm text-(--color-warn-500)">
            {error}
          </p>
        )}
        {plant.parentPlantId && (
          <Link className="underline" href={`/plants/${plant.parentPlantId}`}>
            Open parent plant
          </Link>
        )}
        {stage ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="inline-flex items-center gap-2 text-[14px]">
              <GitBranch className="h-4 w-4 text-(--color-leaf-600)" />
              This is a cutting · <span className="font-medium">{STAGE_LABEL[stage]}</span>
            </span>
            <Button
              size="sm"
              disabled={!hydrated}
              loading={pending}
              onClick={() =>
                submit(async () => {
                  const res = await advancePropagation(plant.id, stage).catch(() => null);
                  if (!res)
                    return setError("Could not confirm the change. Retry to check the current stage.");
                  if (res.ok) {
                    toast.success(
                      res.data ? `Now ${STAGE_LABEL[res.data].toLowerCase()}` : "Graduated to your garden",
                    );
                  } else {
                    setError(res.error);
                    router.refresh();
                  }
                })
              }
            >
              {STAGE_NEXT[stage]}
            </Button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-[13px] text-(--color-ink-muted)">
              Took a cutting? Track it from rooting to established.
            </p>
            <Button
              size="sm"
              variant="secondary"
              disabled={!hydrated}
              loading={pending}
              onClick={() =>
                submit(async () => {
                  const id = (request.current ??= clientRequestId());
                  const res = await propagateFrom(plant.id, id).catch(() => null);
                  if (!res) return setError("Could not confirm the cutting. Retry to open it safely.");
                  if (res.ok) {
                    request.current = null;
                    router.push(`/plants/${res.data}`);
                  } else {
                    setError(res.error);
                  }
                })
              }
            >
              <Sprout className="h-4 w-4" /> Propagate
            </Button>
          </div>
        )}

        {cuttings.length > 0 && (
          <div className="pt-1">
            <p className="mb-1.5 text-[12px] font-semibold uppercase tracking-wide text-(--color-ink-muted)">
              Cuttings
            </p>
            <div className="flex flex-wrap gap-2">
              {cuttings.map((c) => (
                <Link className="inline-flex min-h-11 items-center" key={c.id} href={`/plants/${c.id}`}>
                  <Chip tone="leaf">
                    {c.nickname}
                    {c.propagationStage
                      ? ` · ${STAGE_LABEL[c.propagationStage as Stage] ?? c.propagationStage}`
                      : ""}
                  </Chip>
                </Link>
              ))}
            </div>
          </div>
        )}
      </CardBody>
    </Card>
  );
}
