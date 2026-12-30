"use client";

import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { Glyph } from "@/components/ui/Glyph";

export function EditPlantLink({ id }: { id: string }) {
  const tab = useSearchParams().get("tab");
  const suffix = tab && ["timeline", "photos", "info", "care"].includes(tab) ? "?tab=" + tab : "";
  return (
    <Link id="edit-plant" scroll={false} className="pill" href={`/plants/${id}/edit${suffix}`}>
      <Glyph name="edit" size={18} />
      Edit
    </Link>
  );
}
