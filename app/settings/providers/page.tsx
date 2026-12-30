import { SettingsShell } from "@/components/settings/SettingsShell";
import { listProviders, listRouting } from "@/lib/actions/providers";
import { ProvidersUI } from "@/components/settings/ProvidersUI";
import { AiFeaturesCard } from "@/components/settings/AiFeaturesCard";
import { ensureSettings } from "@/lib/actions/settings";

export const metadata = { title: "AI providers" };

export default async function ProvidersPage() {
  const settings = await ensureSettings();
  const aiEnabled = settings.aiEnabled !== false;
  const [providers, routing] = aiEnabled ? await Promise.all([listProviders(), listRouting()]) : [[], []];
  return (
    <SettingsShell title="AI providers">
      <div className="mb-5">
        <AiFeaturesCard settings={settings} />
      </div>
      {!aiEnabled ? (
        <p className="text-sm text-(--color-ink-muted)">
          AI is off. Existing provider settings are kept. Turn AI on to manage providers, routing and weekly
          tuning.
        </p>
      ) : (
        <ProvidersUI
          providers={providers.map((p) => ({
            id: p.id,
            shared: p.userId === null,
            provider: p.provider,
            label: p.label,
            baseUrl: p.baseUrl,
            apiKeyTail: p.apiKeyTail,
            defaultModel: p.defaultModel,
            visionModel: p.visionModel,
            enabled: Boolean(p.enabled),
            lastUsedAt: p.lastUsedAt,
          }))}
          routing={routing}
          settings={settings}
          zone={Intl.DateTimeFormat().resolvedOptions().timeZone}
        />
      )}
    </SettingsShell>
  );
}
