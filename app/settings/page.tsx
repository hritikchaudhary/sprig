import { ensureSettings } from "@/lib/actions/settings";
import { aiAvailability } from "@/lib/ai/availability";
import { requireUserId, getCurrentUser } from "@/lib/tenant";
import { AppShell } from "@/components/AppShell";
import { SettingsDirectory } from "@/components/settings/SettingsDirectory";
import { organization } from "@/lib/organization";
import { countPlants } from "@/lib/queries";
import { isSingleUser } from "@/lib/mode";

// Forks can override this link at build time.
const SOURCE_URL = process.env.NEXT_PUBLIC_SOURCE_URL?.trim() || "https://github.com/hritikchaudhary/sprig";

export const metadata = { title: "Settings" };

export default async function SettingsPage() {
  const owner = await requireUserId();
  const [settings, availability, profile, { rooms, tags, collections }, { archived }] = await Promise.all([
    ensureSettings(),
    aiAvailability(owner),
    getCurrentUser(),
    organization(owner),
    countPlants(),
  ]);
  const name = isSingleUser() && profile?.name === "Owner" ? "" : (profile?.name ?? "");
  const provider =
    availability === "ready"
      ? "AI on · Provider configured"
      : availability === "disabled"
        ? "AI tools off"
        : "AI on · No provider configured";
  return (
    <AppShell activeTab="settings" title="Settings" accountAtTop>
      <SettingsDirectory
        settings={settings}
        name={name}
        provider={provider}
        rooms={rooms}
        archived={archived}
        tags={tags.length}
        collections={collections.length}
      />
      <p className="mt-10 text-center text-sm text-(--color-ink-muted)">
        Sprig · open source (MIT) ·{" "}
        <a
          href={SOURCE_URL}
          target="_blank"
          rel="noreferrer"
          className="underline underline-offset-2 hover:text-(--color-ink-muted)"
        >
          Source code
        </a>
      </p>
      <p className="mb-2 mt-1 text-center text-xs leading-6 text-(--color-ink-muted)">
        App icon adapted from{" "}
        <a
          className="underline"
          href="https://github.com/twitter/twemoji/blob/v14.0.2/assets/svg/1fab4.svg"
          target="_blank"
          rel="noreferrer"
        >
          Twemoji
        </a>{" "}
        by Twitter and contributors ·{" "}
        <a
          className="underline"
          href="https://creativecommons.org/licenses/by/4.0/"
          target="_blank"
          rel="noreferrer"
        >
          CC BY 4.0
        </a>
      </p>
    </AppShell>
  );
}
