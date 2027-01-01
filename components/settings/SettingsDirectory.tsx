"use client";

import { useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import Link from "next/link";
import { saveDisplayName } from "@/lib/actions/settings";
import type { Settings } from "@/db/schema";
import { Glyph, type GlyphName } from "@/components/ui/Glyph";
import { Switch } from "@/components/ui/Select";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { Input, Label } from "@/components/ui/Field";
import { Names } from "./RoomsTagsUI";
import { useSettings, useTheme } from "./useSettings";

const darkQuery = "(prefers-color-scheme: dark)";
function subscribe(onChange: () => void) {
  const media = matchMedia(darkQuery);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

function Option({
  icon,
  label,
  detail,
  children,
  href,
}: {
  icon: GlyphName;
  label: string;
  detail: string;
  children: ReactNode;
  href?: string;
}) {
  const content = (
    <>
      <Glyph name={icon} size={21} />
      <span className="grow">
        <span className="title">{label}</span>
        <span className="meta">{detail}</span>
      </span>
      {children}
    </>
  );
  return href ? (
    <Link href={href} className="option">
      {content}
    </Link>
  ) : (
    <label className="option cursor-pointer">{content}</label>
  );
}

function NameOption({ name }: { name: string }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const trigger = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const first = name.trim().split(/\s+/)[0];
  return (
    <>
      <Option icon="garden" label="First name" detail={first || "No greeting name"}>
        <button
          ref={trigger}
          className="pill"
          type="button"
          aria-label="Edit display name"
          onClick={() => {
            setError("");
            setOpen(true);
          }}
        >
          Edit
        </button>
      </Option>
      <Dialog
        title="Edit name"
        open={open}
        onOpenChange={setOpen}
        busy={busy}
        focusSelector="#profile-name"
        restoreFocus={() => trigger.current?.focus()}
      >
        <form
          onSubmit={async (event) => {
            event.preventDefault();
            if (busy || !input.current) return;
            setError("");
            setBusy(true);
            const result = await saveDisplayName(input.current.value).catch(() => null);
            setBusy(false);
            if (!result?.ok) {
              setError(result?.error ?? "Could not confirm the change. Check your connection and retry.");
              input.current?.focus();
              return;
            }
            setOpen(false);
          }}
        >
          <Label htmlFor="profile-name">Display name</Label>
          <Input
            ref={input}
            name="name"
            id="profile-name"
            autoComplete="name"
            defaultValue={name}
            readOnly={busy}
            required
            maxLength={100}
            aria-invalid={!!error}
            aria-describedby={error ? "name-hint name-error" : "name-hint"}
            onChange={() => setError("")}
          />
          <p className="meta mt-2" id="name-hint">
            Sprig uses the first word of your display name to greet you on Today.
          </p>
          {error && (
            <p className="field-error" role="alert" id="name-error">
              {error}
            </p>
          )}
          <div className="row mt-5">
            <Button
              type="button"
              className="flex-1"
              variant="secondary"
              disabled={busy}
              onClick={() => setOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" className="flex-1" loading={busy}>
              Save
            </Button>
          </div>
        </form>
      </Dialog>
    </>
  );
}

type Props = {
  settings: Settings;
  name: string;
  rooms: { id: string; name: string; count: number }[];
  archived: number;
  tags: number;
  collections: number;
  provider: string;
};

function plural(n: number, noun: string) {
  return n + " " + noun + (n === 1 ? "" : "s");
}

export function SettingsDirectory({ settings, name, rooms, archived, tags, collections, provider }: Props) {
  const { draft, save, status } = useSettings(settings);
  const [managing, setManaging] = useState(false);
  const [busy, setBusy] = useState(false);
  const manage = useRef<HTMLButtonElement>(null);
  const systemDark = useSyncExternalStore(
    subscribe,
    () => matchMedia(darkQuery).matches,
    () => false,
  );
  useTheme(draft.themeMode, settings.themeMode);
  const dark = (draft.themeMode ?? "system") === "system" ? systemDark : draft.themeMode === "dark";
  const summary = [
    draft.homeCity ?? "No location",
    draft.experienceLevel ?? "beginner",
    draft.units === "oz" ? "US fl oz" : "ml",
    draft.themeMode ?? "system",
  ].join(" · ");
  return (
    <>
      <div className="settingsgrid">
        <section aria-labelledby="personal">
          <h2 id="personal">Personal</h2>
          <NameOption name={name} />
          <Option
            icon="moon"
            label="Dark mode"
            detail={
              !draft.themeMode || draft.themeMode === "system"
                ? "Following your device."
                : "Use deeper greens after hours."
            }
          >
            <Switch
              aria-label="Dark mode"
              checked={dark}
              onCheckedChange={(next) => void save({ themeMode: next ? "dark" : "light" })}
            />
          </Option>
          <Option icon="calendar" label="Start week on Monday" detail="Used by the monthly calendar.">
            <Switch
              aria-label="Start week on Monday"
              checked={draft.weekStart === 1}
              onCheckedChange={(next) => void save({ weekStart: next ? 1 : 0 })}
            />
          </Option>
          <Option
            icon="spark"
            label="AI tools"
            detail="Providers can receive plant details and photos you select."
          >
            <Switch
              aria-label="AI tools"
              checked={draft.aiEnabled !== false}
              onCheckedChange={(next) => void save({ aiEnabled: next })}
            />
          </Option>
        </section>
        <section aria-labelledby="your-garden">
          <h2 id="your-garden">Your garden</h2>
          <Option icon="home" label="Rooms" detail={plural(rooms.length, "room")}>
            <button
              ref={manage}
              type="button"
              className="pill"
              aria-label="Manage rooms"
              onClick={() => setManaging(true)}
            >
              Manage
            </button>
          </Option>
          <Option
            icon="archive"
            label="Archived plants"
            detail={plural(archived, "plant")}
            href="/plants?archived=1"
          >
            <span className="pill">View</span>
          </Option>
          <Option
            icon="list"
            label="Rooms, tags & collections"
            detail={plural(tags, "tag") + " · " + plural(collections, "collection")}
            href="/settings/rooms"
          >
            <span className="pill">Edit</span>
          </Option>
          <Option
            icon="clock"
            label="Notifications"
            detail={`Daily digest ${draft.digestEnabled ? (draft.digestAt ?? "08:00") : "off"} · Weekly summary ${draft.weeklyDigestEnabled ? "on" : "off"}`}
            href="/settings/notifications"
          >
            <span className="pill">Edit</span>
          </Option>
        </section>
        <section aria-labelledby="preferences">
          <h2 id="preferences">Preferences</h2>
          <Option icon="settings" label="Profile & location" detail={summary} href="/settings/profile">
            <span className="pill">Edit</span>
          </Option>
          <Option icon="spark" label="AI providers" detail={provider} href="/settings/providers">
            <span className="pill">Manage</span>
          </Option>
        </section>
        <section aria-labelledby="garden-records">
          <h2 id="garden-records">Data & privacy</h2>
          <Option
            icon="archive"
            label="Data & backup"
            detail="Export your garden or review a restore."
            href="/settings/backup"
          >
            <span className="pill">Open</span>
          </Option>
          <Option
            icon="note"
            label="AI activity"
            detail="Your recent AI requests and outcomes."
            href="/settings/audit"
          >
            <span className="pill">View</span>
          </Option>
        </section>
      </div>
      {status}
      <Dialog
        open={managing}
        busy={busy}
        onOpenChange={setManaging}
        title="Rooms"
        focusSelector="#room-name"
        restoreFocus={() => manage.current?.focus()}
      >
        <Names items={rooms} kind="room" sheet={{ onCancel: () => setManaging(false), onBusy: setBusy }} />
      </Dialog>
    </>
  );
}
