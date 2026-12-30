import { SettingsShell } from "@/components/settings/SettingsShell";
import { ensureSettings } from "@/lib/actions/settings";
import { ProfileUI } from "@/components/settings/ProfileUI";

export const metadata = { title: "Profile and location" };

export default async function ProfilePage() {
  const s = await ensureSettings();
  return (
    <SettingsShell title="Profile & location">
      <ProfileUI settings={s} />
    </SettingsShell>
  );
}
