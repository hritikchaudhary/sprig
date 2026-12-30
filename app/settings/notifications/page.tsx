import { vapidPublicKey } from "@/lib/push";
import { SettingsShell } from "@/components/settings/SettingsShell";
import { ensureSettings } from "@/lib/actions/settings";
import { NotificationsUI } from "@/components/settings/NotificationsUI";
import { PushToggle } from "@/components/settings/PushToggle";

export const metadata = { title: "Reminders" };

export default async function NotificationsPage() {
  const s = await ensureSettings();
  // The public VAPID key is safe to expose to the client; the private key never
  // leaves the server. Null when push isn't configured → the toggle explains.

  return (
    <SettingsShell title="Notifications">
      <div className="space-y-4">
        <PushToggle vapidPublicKey={vapidPublicKey()} />
        <NotificationsUI settings={s} zone={Intl.DateTimeFormat().resolvedOptions().timeZone} />
      </div>
    </SettingsShell>
  );
}
