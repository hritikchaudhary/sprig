"use client";

import { Card, CardBody, CardHeader, CardTitle } from "@/components/ui/Card";
import { Input, Label } from "@/components/ui/Field";
import { Switch, ToggleRow } from "@/components/ui/Select";
import { useSettings } from "./useSettings";
import type { Settings } from "@/db/schema";

const TASK_TOGGLES = [
  { key: "notifyWater", label: "Water" },
  { key: "notifyFertilize", label: "Fertilize" },
  { key: "notifyRepot", label: "Repot" },
  { key: "notifyPrune", label: "Prune" },
  { key: "notifyMist", label: "Mist" },
  { key: "notifyRotate", label: "Rotate" },
  { key: "notifyDust", label: "Dust" },
  { key: "notifyPhoto", label: "Photo" },
  { key: "notifyCustom", label: "Custom tasks" },
] as const;

export function NotificationsUI({ settings, zone }: { settings: Settings; zone: string }) {
  const { draft, save, status } = useSettings(settings);
  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>Quiet hours</CardTitle>
          <p className="text-sm text-(--color-ink-muted)">
            Garden time ({zone}). Equal times turn quiet hours off. Reminders run every 15 minutes and respect
            quiet hours.
          </p>
        </CardHeader>
        <CardBody className="flex flex-col gap-3 sm:flex-row sm:gap-4">
          <div className="flex-1">
            <Label htmlFor="quietHoursStart">From</Label>
            <Input
              type="time"
              id="quietHoursStart"
              value={draft.quietHoursStart ?? "22:00"}
              onChange={(e) => save({ quietHoursStart: e.target.value })}
              className="max-w-[180px] px-3"
            />
          </div>
          <div className="flex-1">
            <Label htmlFor="quietHoursEnd">Until</Label>
            <Input
              type="time"
              id="quietHoursEnd"
              value={draft.quietHoursEnd ?? "08:00"}
              onChange={(e) => save({ quietHoursEnd: e.target.value })}
              className="max-w-[180px] px-3"
            />
          </div>
        </CardBody>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Daily & weekly digest</CardTitle>
        </CardHeader>
        <CardBody>
          <ToggleRow label="Daily morning digest" description="One push with everything due today.">
            <Switch
              checked={Boolean(draft.digestEnabled)}
              onCheckedChange={(v) => save({ digestEnabled: v })}
            />
          </ToggleRow>
          <div>
            <Label htmlFor="digestAt">Send at</Label>
            <Input
              type="time"
              id="digestAt"
              value={draft.digestAt ?? "08:00"}
              onChange={(e) => save({ digestAt: e.target.value })}
              className="max-w-[180px] px-3"
            />
          </div>
          <ToggleRow label="Weekly summary" description="Review the next seven days on Sunday at 18:00.">
            <Switch
              checked={Boolean(draft.weeklyDigestEnabled)}
              onCheckedChange={(v) => save({ weeklyDigestEnabled: v })}
            />
          </ToggleRow>
        </CardBody>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Push per task</CardTitle>
        </CardHeader>
        <CardBody>
          {TASK_TOGGLES.map(({ key, label }) => (
            <ToggleRow key={key} label={label}>
              <Switch checked={Boolean(draft[key])} onCheckedChange={(v) => save({ [key]: v })} />
            </ToggleRow>
          ))}
        </CardBody>
      </Card>

      {status}
    </div>
  );
}
