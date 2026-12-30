import { aiAvailability } from "@/lib/ai/availability";
import { requireUserId } from "@/lib/tenant";
import { redirect } from "next/navigation";
import { ensureSettings } from "@/lib/actions/settings";
import { OnboardingWizard } from "@/components/onboarding/OnboardingWizard";

export const metadata = { title: "Set up your garden" };

export default async function OnboardingPage() {
  const s = await ensureSettings();
  if (s.onboardedAt) redirect("/");
  return (
    <main id="main" tabIndex={-1}>
      <OnboardingWizard scope={s.id} configured={(await aiAvailability(await requireUserId())) === "ready"} />
    </main>
  );
}
