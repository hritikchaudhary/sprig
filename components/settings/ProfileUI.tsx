"use client";
import { useRef, useState } from "react";
import { Card, CardBody, CardHeader, CardTitle } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Switch } from "@/components/ui/Select";
import { Check } from "lucide-react";
import { useSettings, useTheme } from "./useSettings";
import { CityPicker } from "@/components/CityPicker";
import type { CityChoice } from "@/lib/location";
import type { Settings } from "@/db/schema";
import { cn } from "@/lib/utils";

const EXPERIENCE = [
  { value: "beginner", label: "Beginner", emoji: "🌱" },
  { value: "intermediate", label: "Intermediate", emoji: "🌿" },
  { value: "advanced", label: "Advanced", emoji: "🌳" },
] as const;

const UNITS = [
  { value: "ml", label: "Milliliters (ml)" },
  { value: "oz", label: "US fl oz" },
] as const;

const WEEK_STARTS = [
  { value: 1, label: "Monday" },
  { value: 0, label: "Sunday" },
] as const;

const THEMES = [
  { value: "system", label: "System", emoji: "🌗" },
  { value: "light", label: "Light", emoji: "☀️" },
  { value: "dark", label: "Dark", emoji: "🌙" },
] as const;

export function ProfileUI({ settings }: { settings: Settings }) {
  const [cityQuery, setCityQuery] = useState("");
  const [pendingCity, setPendingCity] = useState<CityChoice | null>(null);
  const submitted = useRef(false);
  const { draft, save, status, pending } = useSettings(settings, (patch) => {
    // A retry may also acknowledge the location. Keep any newer search intact.
    if (patch.homeCity === undefined || !submitted.current) return;
    submitted.current = false;
    setPendingCity(null);
    setCityQuery("");
  });

  useTheme(draft.themeMode, settings.themeMode);

  function commitCity(city: CityChoice | null) {
    submitted.current = true;
    void save({
      homeCity: city?.name ?? null,
      homeLat: city?.lat ?? null,
      homeLon: city?.lon ?? null,
    });
    requestAnimationFrame(() => document.getElementById("profile-city")?.focus({ preventScroll: true }));
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>Home location</CardTitle>
          <p className="mt-1 text-[13px] text-(--color-ink-muted)">
            Open-Meteo suggests cities as you type. Confirm a match for local weather, or keep just the name.
          </p>
        </CardHeader>
        <CardBody className="space-y-3">
          {draft.homeCity && (
            <div className="rounded-(--radius-md) bg-(--color-surface-2) p-3 text-[14px] wrap-anywhere">
              <p className="font-medium">{draft.homeCity}</p>
              <p className="text-[13px] text-(--color-ink-muted)">
                {draft.homeLat != null && draft.homeLon != null
                  ? "Weather location · " + draft.homeLat.toFixed(3) + ", " + draft.homeLon.toFixed(3)
                  : "Weather off"}
              </p>
            </div>
          )}
          <CityPicker
            key={draft.homeCity}
            id="profile-city"
            label="Change city"
            query={cityQuery}
            choice={pendingCity}
            onEdit={setCityQuery}
            onChoose={(choice) => {
              submitted.current = false;
              setPendingCity(choice);
            }}
          />
          {pendingCity && (
            <Button onClick={() => commitCity(pendingCity)} disabled={pending}>
              <Check className="size-4" /> Use this location
            </Button>
          )}
          {draft.homeCity && (
            <Button variant="secondary" disabled={pending} onClick={() => commitCity(null)}>
              Clear location
            </Button>
          )}
        </CardBody>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Experience level</CardTitle>
          <p className="mt-1 text-[13px] text-(--color-ink-muted)">
            Sets the detail level requested in AI chat. Your schedules stay unchanged.
          </p>
        </CardHeader>
        <CardBody className="grid grid-cols-1 min-[470px]:grid-cols-3 gap-2">
          {EXPERIENCE.map((opt) => (
            <button
              key={opt.value}
              aria-pressed={draft.experienceLevel === opt.value}
              onClick={() => save({ experienceLevel: opt.value })}
              className={cn(
                "flex min-[470px]:flex-col items-center gap-3 min-[470px]:gap-1 rounded-(--radius-lg) p-3 transition",
                draft.experienceLevel === opt.value
                  ? "bg-(--tint) ring-2 ring-(--pine)"
                  : "bg-(--color-surface) hairline",
              )}
            >
              <span aria-hidden className="text-2xl">
                {opt.emoji}
              </span>
              <span className="text-sm font-bold">{opt.label}</span>
            </button>
          ))}
        </CardBody>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Preferences</CardTitle>
        </CardHeader>
        <CardBody className="space-y-4">
          <fieldset>
            <legend className="mb-2 text-sm font-bold">Volume units for chat</legend>
            <div className="flex gap-2">
              {UNITS.map((opt) => (
                <button
                  key={opt.value}
                  aria-pressed={draft.units === opt.value}
                  onClick={() => save({ units: opt.value })}
                  className={cn(
                    "flex-1 min-h-11 rounded-(--radius-pill) px-4 py-2 text-sm font-bold transition",
                    draft.units === opt.value
                      ? "bg-(--pine) text-(--paper)"
                      : "bg-(--color-surface) hairline",
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend className="mb-2 text-sm font-bold">Week starts on</legend>
            <div className="flex gap-2">
              {WEEK_STARTS.map((opt) => (
                <button
                  key={opt.value}
                  aria-pressed={draft.weekStart === opt.value}
                  onClick={() => save({ weekStart: opt.value })}
                  className={cn(
                    "flex-1 min-h-11 rounded-(--radius-pill) px-4 py-2 text-sm font-bold transition",
                    draft.weekStart === opt.value
                      ? "bg-(--pine) text-(--paper)"
                      : "bg-(--color-surface) hairline",
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend className="mb-2 text-sm font-bold">Theme</legend>
            <div className="flex gap-2">
              {THEMES.map((opt) => (
                <button
                  key={opt.value}
                  aria-pressed={draft.themeMode === opt.value}
                  onClick={() => save({ themeMode: opt.value })}
                  className={cn(
                    "flex-1 min-h-11 flex items-center justify-center gap-1.5 rounded-(--radius-pill) px-2 py-2 text-sm font-bold transition",
                    draft.themeMode === opt.value
                      ? "bg-(--pine) text-(--paper)"
                      : "bg-(--color-surface) hairline",
                  )}
                >
                  <span aria-hidden>{opt.emoji}</span>
                  {opt.label}
                </button>
              ))}
            </div>
          </fieldset>
          <div className="flex items-center justify-between gap-3 border-t border-(--color-border) pt-3">
            <div>
              <p className="text-[14px] font-medium">Pet safety</p>
              <p className="text-[12px] text-(--color-ink-muted)">
                Toxicity flags on cards, the Safety badge, and the garden filter.
              </p>
            </div>
            <Switch
              checked={draft.petSafety ?? true}
              aria-label="Pet safety"
              onCheckedChange={(v) => save({ petSafety: v })}
            />
          </div>
        </CardBody>
      </Card>

      {status}
    </div>
  );
}
