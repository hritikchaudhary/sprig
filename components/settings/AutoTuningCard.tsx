"use client";

import { Card, CardBody, CardHeader, CardTitle } from "@/components/ui/Card";
import { Input, Label, NativeSelect } from "@/components/ui/Field";
import { Switch } from "@/components/ui/Select";
import { useSettings } from "./useSettings";
import type { Settings } from "@/db/schema";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export function AutoTuningCard({ settings, zone }: { settings: Settings; zone: string }) {
  const { draft, save, status } = useSettings(settings);
  return (
    <Card>
      <CardHeader>
        <CardTitle>AI auto-tuning</CardTitle>
        <p className="mt-1 text-[13px] text-(--color-ink-muted) leading-snug">
          Automatically sends plant context to your provider and applies proposed care changes. Changes appear
          on each plant’s Timeline. Checks run every 15 minutes in garden time ({zone}).
        </p>
      </CardHeader>
      <CardBody className="space-y-4">
        {/* Title + switch row */}
        <div className="flex items-center justify-between gap-3">
          <span className="text-[15px] font-medium">Weekly auto-optimize</span>
          <Switch
            aria-label="Weekly auto-optimize"
            checked={!!draft.autoOptimizeEnabled}
            onCheckedChange={(v) => save({ autoOptimizeEnabled: v })}
          />
        </div>

        {/* When-to-run row, only when enabled */}
        {draft.autoOptimizeEnabled && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 pt-2 border-t border-(--color-border)">
            <div>
              <Label htmlFor="auto-day">Day</Label>
              <NativeSelect
                id="auto-day"
                value={draft.autoOptimizeDay ?? 0}
                onChange={(e) => save({ autoOptimizeDay: Number(e.target.value) })}
              >
                {DAYS.map((label, i) => (
                  <option key={label} value={i}>
                    {label}
                  </option>
                ))}
              </NativeSelect>
            </div>
            <div>
              <Label htmlFor="auto-time">Time</Label>
              <Input
                id="auto-time"
                type="time"
                value={draft.autoOptimizeAt ?? "09:00"}
                onChange={(e) => save({ autoOptimizeAt: e.target.value })}
                className="h-12 px-3"
              />
            </div>
          </div>
        )}
        {status}
      </CardBody>
    </Card>
  );
}
