"use client";
import Link from "next/link";
import { useState } from "react";
import { attachTag, detachTag } from "@/lib/actions/tags";
import { addPlantToCollection, removePlantFromCollection } from "@/lib/actions/collections";
import { Card, CardBody, CardHeader, CardTitle } from "@/components/ui/Card";
import { Switch, ToggleRow } from "@/components/ui/Select";

type Item = { id: string; name: string; count: number };

export function PlantAssignments({
  plantId,
  tags,
  collections,
}: {
  plantId: string;
  tags: Item[];
  collections: Item[];
}) {
  const [busy, setBusy] = useState<string>();
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  async function toggle(item: Item, group: "tag" | "collection", checked: boolean) {
    if (busy) return;
    setError("");
    setMessage("");
    setBusy(item.id);
    const action =
      group === "tag"
        ? checked
          ? attachTag
          : detachTag
        : checked
          ? addPlantToCollection
          : removePlantFromCollection;
    try {
      const result = await action(plantId, item.id);
      if (!result.ok) return setError(result.error);
      setMessage(item.name + (checked ? " assigned." : " unassigned."));
    } catch {
      setError("Could not confirm the assignment. Check your connection and retry.");
    } finally {
      setBusy(undefined);
    }
  }
  return (
    <Card className="mt-4">
      <CardHeader>
        <CardTitle>Tags &amp; collections</CardTitle>
      </CardHeader>
      <CardBody className="pt-0">
        {(["tag", "collection"] as const).map((kind) =>
          (kind === "tag" ? tags : collections).map((item) => (
            <ToggleRow
              key={kind + item.id}
              label={
                <span className="wrap-anywhere capitalize">
                  {kind} · {item.name}
                </span>
              }
            >
              <Switch
                disabled={!!busy}
                aria-busy={busy === item.id}
                checked={item.count > 0}
                onCheckedChange={(v) => toggle(item, kind, v)}
              />
            </ToggleRow>
          )),
        )}
        <p role="status" className="text-sm text-(--color-leaf-700)">
          {busy ? "Saving…" : message}
        </p>
        {error && (
          <p role="alert" className="text-sm text-(--color-warn-600)">
            {error}
          </p>
        )}
        <Link
          href="/settings/rooms"
          className="inline-flex min-h-11 items-center text-sm text-(--color-leaf-700) underline"
        >
          Manage tags and collections
        </Link>
      </CardBody>
    </Card>
  );
}
