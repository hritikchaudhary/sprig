"use client";
import { countLabel } from "@/lib/utils";
import { useRef, useState } from "react";

import { Card, CardBody, CardHeader, CardTitle } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { Download, Upload } from "lucide-react";

type Preview = {
  version: number;
  counts: Record<string, number>;
  missing: string[];
  images: number;
  confirmation: string;
  inventory: Inventory;
  weatherLocation: string | null;
  aiEnabled: boolean;
  autoOptimizeEnabled: boolean;
};

const sections: Record<string, string> = {
  rooms: "Rooms",
  plants: "Plants",
  photos: "Photos",
  species: "Species",
  notes: "Notes",
  schedules: "Schedules",
  careLog: "Care entries",
  tasks: "One-off tasks",
  tags: "Tags",
  plantTags: "Tag links",
  collections: "Collections",
  plantCollections: "Collection links",
  settings: "Settings",
  wishlist: "Wishlist",
};
type Inventory = { plants: number; photos: number; wishlist: number };

export function DataActions({ garden, inventory }: { garden: string; inventory: Inventory }) {
  const [restored, setRestored] = useState<Inventory>();
  const current = restored ?? inventory;
  const inFlight = useRef(false);

  const fileRef = useRef<HTMLInputElement>(null);
  const choose = useRef<HTMLButtonElement>(null);
  const retry = useRef<HTMLButtonElement>(null);
  const [file, setFile] = useState<File>();
  const [preview, setPreview] = useState<Preview>();
  const [busy, setBusy] = useState<"export" | "check" | "replace">();
  const [message, setMessage] = useState("");
  async function exportZip() {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy("export");
    setMessage("");
    try {
      const response = await fetch("/api/export", { cache: "no-store" });
      if (!response.ok) {
        setMessage((await response.json()).error);
        return;
      }
      if (response.headers.get("content-type") !== "application/zip") throw Error();
      const link = document.createElement("a");
      link.href = URL.createObjectURL(await response.blob());
      link.download = `plants-${new Date().toISOString().slice(0, 10)}.zip`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 60000);
      setMessage("Download started. Keep this ZIP private.");
    } catch {
      setMessage("Export failed. Check your connection and try again.");
    } finally {
      inFlight.current = false;
      setBusy(undefined);
    }
  }
  async function submit(zip: File, confirmation?: string) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(confirmation ? "replace" : "check");
    setMessage("");
    const form = new FormData();
    form.set("file", zip);
    if (confirmation) {
      form.set("action", "replace");
      form.set("confirmation", confirmation);
    }
    try {
      const response = await fetch("/api/import", { method: "POST", body: form });
      const result = await response.json();
      if (!response.ok || !result.ok) {
        if (response.status === 409) setPreview(undefined);
        setMessage(result.error || "Check the ZIP and try again.");
        return;
      }
      if (!confirmation) {
        setPreview(result.data);
        return;
      }
      if (preview)
        setRestored({
          plants: preview.counts.plants,
          photos: preview.counts.photos,
          wishlist: preview.missing.includes("wishlist")
            ? preview.inventory.wishlist
            : preview.counts.wishlist,
        });
      setPreview(undefined);
      setFile(undefined);
      setMessage(result.data.warning || "Garden restored. You can review your plants now.");

      choose.current?.focus();
    } catch {
      setMessage(
        confirmation
          ? "Restore could not be confirmed. Check your garden before retrying."
          : "Could not check the ZIP. Try again.",
      );
    } finally {
      inFlight.current = false;
      setBusy(undefined);
    }
  }
  function cancel() {
    if (busy) return;
    setFile(undefined);
    setPreview(undefined);
    setMessage("Cancelled. No changes made.");
    choose.current?.focus();
  }
  const status =
    busy === "replace"
      ? "Restoring garden…"
      : busy === "check"
        ? "Checking backup…"
        : busy === "export"
          ? "Preparing ZIP…"
          : message;
  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>Inventory</CardTitle>
        </CardHeader>
        <CardBody>
          <dl className="space-y-1 text-sm tabular-nums">
            {Object.entries(current).map(([key, value]) => (
              <div key={key} className="flex justify-between gap-2">
                <dt>{key === "plants" ? "Plants including archived" : sections[key]}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        </CardBody>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Backup</CardTitle>
        </CardHeader>
        <CardBody className="space-y-3">
          <p className="text-sm">
            The ZIP contains garden records, wishlist, settings and photos. Accounts, keys, notification
            subscriptions and AI activity stay on this server. Maximum ZIP size is 100 MB.
          </p>
          <Button className="w-full" disabled={!!busy} onClick={exportZip}>
            <Download className="size-4" /> Export garden ZIP
          </Button>
          <input
            ref={fileRef}
            type="file"
            accept=".zip"
            hidden
            onChange={(e) => {
              const selected = e.target.files?.[0];
              e.target.value = "";
              if (selected) {
                setFile(selected);
                setPreview(undefined);
                void submit(selected);
              }
            }}
          />
          <Button
            ref={choose}
            className="w-full"
            variant="secondary"
            disabled={!!busy}
            onClick={() => fileRef.current?.click()}
          >
            <Upload className="size-4" /> Choose backup ZIP
          </Button>
          {!preview && file && !busy && (
            <Button ref={retry} onClick={() => submit(file)}>
              Retry check
            </Button>
          )}
          {!preview && <p role="status">{status}</p>}
          {!preview && restored && (
            <Button variant="secondary" disabled={!!busy} onClick={() => window.location.reload()}>
              Reload with restored settings
            </Button>
          )}
          <Dialog
            className="overflow-hidden"
            busy={!!busy}
            restoreFocus={() => (retry.current ?? choose.current)?.focus()}
            open={!!preview}
            onOpenChange={(v) => {
              if (!v) cancel();
            }}
            title={`Replace ${garden}?`}
            description="This replaces the current garden, including photos, care history and settings. Export a copy first to undo a restore."
          >
            {preview && file && (
              <div className="space-y-3">
                <p className="break-all">
                  {file.name} · version {preview.version}
                </p>
                <p className="text-sm">
                  Replacing {countLabel(preview.inventory.plants, "plant")} and{" "}
                  {countLabel(preview.inventory.photos, "photo")} in {garden}. Review these incoming records.
                </p>
                <p className="text-sm">
                  {preview.images
                    ? `Verified ${countLabel(preview.images, "image file")}.`
                    : "This ZIP contains no photos."}{" "}
                  AI tools will be {preview.aiEnabled ? "on" : "off"} and automatic tuning{" "}
                  {preview.autoOptimizeEnabled ? "on" : "off"}. Existing species profiles on this server are
                  kept.
                </p>
                <p className="text-sm wrap-anywhere">
                  {preview.weatherLocation
                    ? `Weather for ${preview.weatherLocation} will share saved coordinates with Open-Meteo.`
                    : "No saved location. Weather lookups will be off."}
                </p>
                {preview.missing.length > 0 && (
                  <p>
                    Legacy ZIP missing {preview.missing.join(", ")}. Current entries in that section will be
                    kept.
                  </p>
                )}
                <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-[13px] tabular-nums">
                  {Object.entries(preview.counts)
                    .filter(([key]) => !preview.missing.includes(key))
                    .map(([key, n]) => (
                      <div key={key} className="flex min-w-0 justify-between gap-1">
                        <dt className="wrap-anywhere">{sections[key]}</dt>
                        <dd>{n}</dd>
                      </div>
                    ))}
                </dl>
                <div className="sticky -bottom-5 -mx-5 -mb-5 border-t border-(--color-border) bg-(--color-surface) px-5 py-3">
                  <div className="flex flex-wrap gap-2">
                    <Button variant="secondary" disabled={!!busy} onClick={cancel}>
                      Cancel
                    </Button>
                    <Button variant="secondary" disabled={!!busy} onClick={exportZip}>
                      Export first
                    </Button>
                    <Button
                      variant="danger"
                      disabled={!!busy}
                      onClick={() => submit(file, preview.confirmation)}
                    >
                      Replace garden
                    </Button>
                  </div>
                  <p role="status" className="text-sm not-empty:pt-2">
                    {status}
                  </p>
                </div>
              </div>
            )}
          </Dialog>
        </CardBody>
      </Card>
    </div>
  );
}
