import type { ReactNode } from "react";
import Link from "next/link";
import { AppShell } from "@/components/AppShell";
import { Glyph } from "@/components/ui/Glyph";

export function SettingsShell({ title, children }: { title: string; children: ReactNode }) {
  return (
    <AppShell activeTab="settings">
      <div className="settings-page">
        <div className="crumb">
          <Link className="link" href="/settings" aria-label="Back to Settings">
            <Glyph name="left" size={17} />
            Settings
          </Link>
        </div>
        <h1>{title}</h1>
        {children}
      </div>
    </AppShell>
  );
}
