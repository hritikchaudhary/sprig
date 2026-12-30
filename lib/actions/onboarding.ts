"use server";
import { ok, err } from "@/lib/result";
import { revalidatePath } from "next/cache";
import { requireUserId } from "@/lib/tenant";
import { z } from "zod";
import { validLocation } from "@/lib/location";
import { and, eq } from "drizzle-orm";
import { getOrCreateUserSettings } from "@/lib/queries";
import { unscopedDb as db } from "@/lib/db";
import { rooms, settings, providerCredentials, providerRouting, callSites } from "@/db/schema";
import { prepareProvider, type ProviderInput } from "@/lib/provider-input";

const onboard = z.object({
  aiEnabled: z.boolean(),
  homeCity: z.string().trim().min(1).max(300).nullable(),
  homeLat: z.number().min(-90).max(90).nullable(),
  homeLon: z.number().min(-180).max(180).nullable(),
  experienceLevel: z.enum(["beginner", "intermediate", "advanced"]),
  rooms: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(200),
        emoji: z.string().max(32).optional(),
        lightLevel: z.enum(["low", "medium", "bright_indirect", "direct"]).optional(),
      }),
    )
    .max(100),
});

export async function completeOnboarding(input: z.input<typeof onboard> & { provider?: ProviderInput }) {
  const userId = await requireUserId();
  const parsed = onboard.safeParse(input);
  if (!parsed.success) return err("Check your city, experience and room names.");
  const { rooms: chosen, ...fields } = parsed.data;
  if (!validLocation(fields)) return err("Find a city again or skip location.");
  const names = chosen.map((r) => r.name.toLowerCase());
  if (new Set(names).size !== names.length) return err("Choose unique room names.");
  const existing = await getOrCreateUserSettings(userId);
  if (existing.onboardedAt) return ok(null);
  const provider = fields.aiEnabled && input.provider ? await prepareProvider(input.provider) : null;
  if (provider && !provider.ok) return provider;
  const result = await db.transaction(async (tx) => {
    const target = eq(settings.userId, userId);
    const [row] = await tx.select().from(settings).where(target).for("update");
    if (row.onboardedAt) return ok(null);
    if (provider) {
      const [saved] = await tx
        .insert(providerCredentials)
        .values({ ...provider.data, userId })
        .onConflictDoNothing()
        .returning({ id: providerCredentials.id });
      if (!saved)
        return err(
          "This provider already exists. Go back and use the saved provider or continue without AI.",
        );
      const routes = await tx
        .select({ site: providerRouting.callSite })
        .from(providerRouting)
        .where(eq(providerRouting.userId, userId));
      const missing = callSites.filter((name) => !routes.some((r) => r.site === name));
      if (missing.length)
        await tx.insert(providerRouting).values(
          missing.map((callSite) => ({
            userId,
            callSite,
            position: 0,
            credentialId: saved.id,
            model: null,
            streaming: true,
          })),
        );
    }
    if (chosen.length)
      await tx
        .insert(rooms)
        .values(chosen.map((room, position) => ({ ...room, position, userId })))
        .onConflictDoNothing();
    const now = Date.now();
    await tx
      .update(settings)
      .set({ ...fields, onboardedAt: now, updatedAt: now })
      .where(and(target, eq(settings.id, row.id)));
    return ok(null);
  });
  if (result.ok) revalidatePath("/", "layout");
  return result;
}
