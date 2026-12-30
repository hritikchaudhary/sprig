"use client";
import { useState, useTransition } from "react";
import { Card, CardBody, CardHeader, CardTitle } from "@/components/ui/Card";
import { Switch } from "@/components/ui/Select";
import { updateSettings } from "@/lib/actions/settings";
import { useToast } from "@/components/ui/Toaster";
import type { Settings } from "@/db/schema";

/**
 * Master switch for the AI assistant tools — chat, schedule tune-up, health
 * diagnosis, and the light meter. When off, those surfaces are hidden across
 * the app and Sprig behaves as a fully manual tracker.
 */
export function AiFeaturesCard({ settings }: { settings: Settings | null }) {
  const toast = useToast();
  const [pending, start] = useTransition();
  const [enabled, setEnabled] = useState(settings?.aiEnabled ?? true);

  return (
    <Card>
      <CardHeader>
        <CardTitle>AI assistant tools</CardTitle>
        <p className="mt-1 text-[13px] text-(--color-ink-muted) leading-snug">
          AI tools can share plant details and selected photos with your configured providers. Turn them off
          to use Sprig manually and stop scheduled AI work.
        </p>
      </CardHeader>
      <CardBody>
        <div className="flex items-center justify-between gap-3">
          <span className="text-[15px] font-medium">Enable AI tools</span>
          <Switch
            aria-label="Enable AI tools"
            disabled={pending}
            checked={enabled}
            onCheckedChange={(v) => {
              setEnabled(v);
              start(async () => {
                const result = await updateSettings({ aiEnabled: v }).catch(() => null);
                if (!result?.ok) {
                  setEnabled(!v);
                  return toast.error(result?.error ?? "Could not save the AI preference.");
                }
                toast.success(v ? "AI tools on" : "AI tools off");
              });
            }}
          />
        </div>
      </CardBody>
    </Card>
  );
}
