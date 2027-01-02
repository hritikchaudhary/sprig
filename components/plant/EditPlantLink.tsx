"use client";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { useEffect } from "react";
import { adjacentEntry } from "./PlantBack";
import { Glyph } from "@/components/ui/Glyph";

export function EditPlantLink({ id, section }: { id: string; section?: "details" | "manage" }) {
  const router = useRouter();
  const href = editorHref(useSearchParams().get("tab"));
  function editorHref(tab: string | null) {
    const query = new URLSearchParams();
    if (tab && ["timeline", "photos", "info", "care"].includes(tab)) query.set("tab", tab);
    if (section) query.set("section", section);
    return `/plants/${id}/edit${query.size ? "?" + query : ""}`;
  }
  // A reloaded editor has no dialog to hand focus back to its opener.
  useEffect(() => {
    if (section || document.activeElement !== document.body) return;
    const editor = adjacentEntry(1);
    if (editor?.pathname !== `/plants/${id}/edit`) return;
    const opener = document.getElementById("edit-" + editor.searchParams.get("section"));
    (opener ?? document.getElementById("edit-plant"))?.focus({ preventScroll: true });
  }, [id, section]);
  return (
    <Link
      id={section ? "edit-" + section : "edit-plant"}
      scroll={false}
      className={section ? "link min-h-11" : "pill"}
      href={href}
      onNavigate={(event) => {
        // replaceState updates the URL before Next commits the new tab's links.
        const current = editorHref(new URLSearchParams(location.search).get("tab"));
        if (current === href) return;
        event.preventDefault();
        router.push(current, { scroll: false });
      }}
    >
      {section === "manage" ? (
        "Restore or delete"
      ) : (
        <>
          <Glyph name="edit" size={18} />
          {section ? "Edit details" : "Edit"}
        </>
      )}
    </Link>
  );
}
